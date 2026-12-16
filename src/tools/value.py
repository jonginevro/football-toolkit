"""Our redraft value: the number every other tool is built on.

    value = how many PPR points a week a player is projected to add over a
    replacement-level starter at his position, for the rest of the fantasy
    season (12-team, 1QB, PPR, through week 17), on a 0-100 scale.

Experts don't go into it. Their consensus rankings (FantasyPros ECR) are kept
next to it as the "market price": what the Nth-ranked player by the experts
would be worth on our scale. Our value minus that price is the edge (buy low /
sell high), and how our ranks did against theirs is the expert scorecard.

How a player's rest of season is projected, game by game:

1. Per game rate: this season's PPR/g blended with last season's (worth
   PRIOR_GAMES games, see players.production), with his last RECENT_GAMES
   games counted twice, so role changes show up within a couple of weeks.
2. Matchup: how many PPR points the opponent has allowed to his position per
   game (shrunk toward average) and, when there's a line, the team's Vegas
   implied total against what it usually scores.
3. Availability (news.py): chance he plays each remaining game, from the
   injury report and live injury tags. Serious news costs more games.
4. Next man up: the points an injured player is expected to miss are passed
   to healthy teammates at his position, mostly to the backup on the depth
   chart (TRANSFER of them: replacements are rarely as good).
5. Buzz (live week only): the day's Sleeper adds and drops nudge the rate.
6. Breakout odds (the Breakout Board's model): a candidate's rate moves
   toward what a breakout would mean for him, by his chance of breaking out.
   That's the predictive part: the value prices in the jump before it shows
   up in the box score. `upside` is how much value he'd gain if he hits.

Each game's projection minus the replacement-level player's at the position
(REPLACEMENT_RANK, about the best player on waivers) is what he adds that
week; a game he's likely to miss adds little (you'd start someone else), not
less than nothing. A softplus keeps fringe players just above zero. The sum
over the games left, per week left, is points above replacement per week, and
SCALE x that is the value, so the best players land near 100.

Everything uses only what was known going into the week, so past weeks can be
rebuilt and graded."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..data import depth, market
from ..model import snapshot as snap
from ..model import weekly
from . import news, players, schedule

FANTASY_END = 17          # fantasy playoffs end here; week 18 doesn't count
RECENT_GAMES = 4
DEF_GAMES = 4             # opponent's points allowed is shrunk toward average like this many games
DEF_WEIGHT = 0.6          # how much of the opponent's difference carries through
VEGAS_WEIGHT = 0.7
MATCHUP_RANGE = (0.75, 1.3)
TRANSFER = 0.65
TIER_SHARE = {1: 0.35, 2: 1.0, 3: 0.4}   # who soaks up an injured player's workload
SCALE = 7.5
SOFT = 1.0
# Replacement level = roughly the best player on waivers in a 12-team league
# (about 15 rostered per team): a trade value is what a player adds over the
# guy you could pick up for free, so bench depth is worth something.
REPLACEMENT_RANK = {"QB": 16, "RB": 40, "WR": 52, "TE": 16}


def horizon(week: int) -> int:
    return max(FANTASY_END, week)


def _rate(season: int, before_week: int, prod: pd.DataFrame) -> pd.Series:
    """Per-game PPR rate in an average game: the learned weekly model
    (model/weekly.py: usage, snap share, recent form, last season), falling back
    to the blended points per game for anyone it has no row for."""
    try:
        learned = weekly.rates(season, before_week)
    except Exception:
        learned = pd.Series(dtype=float)
    simple = _simple_rate(season, before_week, prod)
    return prod["gsis_id"].map(learned).fillna(simple)


def _simple_rate(season: int, before_week: int, prod: pd.DataFrame) -> pd.Series:
    """Per-game PPR rate with the last few games counted twice."""
    s = snap.season_stats(season)
    s = s[s["week"] < before_week].sort_values("week")
    rec = s.groupby("player_id").tail(RECENT_GAMES).groupby("player_id")["ppr"].agg(["sum", "count"])
    pts = prod["est_ppg"] * (prod["games"] + players.PRIOR_GAMES)
    rs = prod["gsis_id"].map(rec["sum"]).fillna(0)
    rc = prod["gsis_id"].map(rec["count"]).fillna(0)
    return (pts + rs) / (prod["games"] + players.PRIOR_GAMES + rc)


SD_CV = 0.55       # a typical game-to-game spread, as a share of the per-game rate
SD_GAMES = 4


def _spread(season: int, before_week: int, prod: pd.DataFrame) -> pd.Series:
    """Game-to-game standard deviation of his PPR, shrunk toward SD_CV x rate
    (as if SD_GAMES typical games were added), for sit/start ranges."""
    s = snap.season_stats(season)
    s = s[s["week"] < before_week]
    g = s.groupby("player_id")["ppr"].agg(["var", "count"])
    n = prod["gsis_id"].map(g["count"]).fillna(0)
    var = prod["gsis_id"].map(g["var"]).fillna(0)
    prior = (SD_CV * prod["rate"].clip(lower=1)) ** 2
    return np.sqrt(((n - 1).clip(lower=0) * var + SD_GAMES * prior) / ((n - 1).clip(lower=0) + SD_GAMES))


def _opponents(season: int) -> pd.DataFrame:
    g = schedule.season_games(season)
    home = g[["week", "home_team", "away_team"]].set_axis(["week", "team", "opp"], axis=1)
    away = g[["week", "away_team", "home_team"]].set_axis(["week", "team", "opp"], axis=1)
    return pd.concat([home, away], ignore_index=True)


def _defense(season: int, before_week: int) -> pd.Series:
    """(defense team, position) -> multiplier on PPR allowed vs league average."""
    s = snap.season_stats(season)
    s = s[s["week"] < before_week]
    if s.empty:
        return pd.Series(dtype=float)
    opp = _opponents(season).set_index(["week", "team"])["opp"]
    s = s.assign(defense=pd.MultiIndex.from_frame(s[["week", "team"]]).map(opp))
    per = s.groupby(["defense", "position", "week"])["ppr"].sum().groupby(["defense", "position"]).agg(["sum", "count"])
    avg = per["sum"].groupby("position").sum() / per["count"].groupby("position").sum()
    lg = per.index.get_level_values("position").map(avg).to_numpy()
    shrunk = (per["sum"] + DEF_GAMES * lg) / (per["count"] + DEF_GAMES)
    return 1 + DEF_WEIGHT * (shrunk / lg - 1)


def _vegas(season: int, before_week: int) -> pd.Series:
    """(week, team) -> implied total / team's usual points, for games with a line."""
    g = schedule.season_games(season)
    pts = schedule.team_points(season)
    pts = pts[pts["week"] < before_week]
    league = float(pts["pts"].mean()) if len(pts) else 22.0
    by = pts.groupby("team")["pts"].agg(["sum", "count"])
    usual = lambda t: (by["sum"].get(t, 0) + 3 * league) / (by["count"].get(t, 0) + 3)
    g = g[(g["week"] >= before_week) & g["spread_line"].notna() & g["total_line"].notna()]
    out = {}
    for r in g.itertuples():
        out[(r.week, r.home_team)] = (r.total_line + r.spread_line) / 2 / usual(r.home_team)
        out[(r.week, r.away_team)] = (r.total_line - r.spread_line) / 2 / usual(r.away_team)
    return pd.Series(out, dtype=float)


def project(season: int, week: int, live: bool, sleeper=None, adds=None, drops=None,
            breakout: pd.DataFrame | None = None) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Every rostered skill player's projected PPR for each game left, as known
    going into `week` (live: also counting games already played this week).
    Returns (players, games): `games` has one row per player per remaining game."""
    before = week + 1 if live else week
    prod = players.production(season, before)
    prod["rate"] = _rate(season, before, prod)
    prod["sd"] = _spread(season, before, prod)
    if live and adds is not None:
        prod["rate"] = news.buzz(prod, adds, drops if drops is not None else pd.Series(dtype=float))
    prod["bo_p"], prod["bo_target"] = 0.0, np.nan
    if breakout is not None and len(breakout):
        prod["bo_p"] = prod["gsis_id"].map(breakout["p"]).fillna(0.0)
        prod["bo_target"] = prod["gsis_id"].map(breakout["target"])
        jump = (prod["bo_target"] - prod["rate"]).clip(lower=0).fillna(0.0)
        prod["rate"] = prod["rate"] + prod["bo_p"] * jump
    st = news.statuses(prod, season, week, live, sleeper)
    prod["news"], prod["injury"] = st["status"], st["injury"]
    d = depth.depth_asof(season, week + 1 if live else week)
    prod["depth_tier"] = prod["gsis_id"].map(d.set_index("gsis_id")["depth_tier"]) if len(d) else np.nan

    # the games left for each team
    sched = schedule.season_games(season)
    sched = sched[(sched["week"] >= week) & (sched["week"] <= horizon(week))]
    if live:
        sched = sched[~sched["final"]]
    else:
        sched = sched[sched["week"] >= week]
    opp = pd.concat([sched[["week", "home_team", "away_team"]].set_axis(["week", "team", "opp"], axis=1),
                     sched[["week", "away_team", "home_team"]].set_axis(["week", "team", "opp"], axis=1)])
    games = prod[["gsis_id", "team", "position", "rate", "bo_target", "news", "injury", "depth_tier"]].merge(opp, on="team")
    games = games.sort_values(["gsis_id", "week"]).reset_index(drop=True)
    games["n"] = games.groupby("gsis_id").cumcount()

    dfn = _defense(season, before)
    key = pd.MultiIndex.from_frame(games[["opp", "position"]])
    games["def"] = key.map(dfn).fillna(1.0) if len(dfn) else 1.0
    veg = _vegas(season, week)
    games["vegas"] = pd.MultiIndex.from_frame(games[["week", "team"]]).map(veg).fillna(1.0) if len(veg) else 1.0
    games["matchup"] = (games["def"] * games["vegas"] ** VEGAS_WEIGHT).clip(*MATCHUP_RANGE)

    # availability, game by game
    n_left = int(games["n"].max()) + 1 if len(games) else 0
    stats = snap.season_stats(season)
    stats = stats[stats["week"] < before]
    last = stats.groupby("player_id")["week"].max()
    played = _opponents(season)
    played = played[played["week"] < before].groupby("team")["week"].apply(list)
    def missed(i, team):
        lw = last.get(i)
        return sum(1 for w in played.get(team, []) if lw is None or w > lw) if lw is not None else 0
    curves = {i: news.curve(s, inj, n_left, missed(i, t)) for i, t, s, inj in
              prod[["gsis_id", "team", "news", "injury"]].itertuples(index=False)}
    games["avail"] = [curves[i][n] for i, n in zip(games["gsis_id"], games["n"])]
    games["base"] = games["rate"] * games["matchup"]
    # the learned model, game by game, where it has the player: his rate in an
    # average game is scaled by what the model expects from this game's
    # opponent, line and injured teammates (and by buzz/breakout adjustments)
    try:
        gm = weekly.game_rates(season, before, games)
    except Exception:
        gm = pd.DataFrame({"model": np.nan, "neutral": np.nan, "novac": np.nan, "vac": 0.0}, index=games.index)
    ok = gm["model"].notna() & (gm["neutral"] > 0.5)
    games.loc[ok, "matchup"] = (gm.loc[ok, "model"] / gm.loc[ok, "neutral"]).clip(0.5, 2.0)
    games.loc[ok, "base"] = games.loc[ok, "rate"] * games.loc[ok, "matchup"]
    games["vac_in_model"] = gm["vac"].fillna(0.0) > 0
    # points the model adds for injured teammates' work (scaled like the game)
    vg = (gm["model"] - gm["novac"]).clip(lower=0) * games["rate"] / gm["neutral"].where(gm["neutral"] > 0.5)
    games["vac_gain"] = vg.where(ok, 0.0).fillna(0.0)
    games["proj"] = games["base"] * games["avail"]

    # next man up: missed points flow to healthy teammates at the position
    # Only fresh news moves workload: a player who hasn't played lately is
    # already out of his backups' recent numbers.
    s = snap.season_stats(season)
    recent = set(s.loc[(s["week"] < before) & (s["week"] >= before - 3), "player_id"])
    games["missed"] = games["base"] * (1 - games["avail"]) * games["gsis_id"].isin(recent)
    games["tier"] = games["depth_tier"].fillna(3).clip(1, 3)
    grp = games.groupby(["team", "position", "week"])
    vac = grp["missed"].transform("sum")
    healthy = games["avail"] >= 0.5
    w = np.where(healthy, games["tier"].map(TIER_SHARE), 0.0) * (games["missed"] == 0)
    games["w"] = w
    wsum = games.groupby(["team", "position", "week"])["w"].transform("sum").replace(0, np.nan)
    # an injured star's workload can't make his backup better than the star
    star = grp["base"].transform(lambda b: b.max())
    games["boost"] = (TRANSFER * (vac - games["missed"]) * games["w"] / wsum).fillna(0.0)
    # the model already counts teammates on that week's injury report
    games.loc[games["vac_in_model"], "boost"] = 0.0
    games["boost"] = np.minimum(games["boost"], (star - games["base"]).clip(lower=0) * games["avail"])
    games["proj"] += games["boost"]

    # points above replacement, game by game: when he's out you'd start the
    # replacement, so a missed game costs his edge for that game and no more
    playing = games[games["avail"] >= 0.5]
    repl = (playing.groupby(["position", "gsis_id"])["rate"].first().groupby("position")
            .apply(lambda s: s.sort_values(ascending=False).iloc[min(REPLACEMENT_RANK[s.name], len(s)) - 1]))
    games["repl"] = games["position"].map(repl) * games["matchup"]
    edge = games["base"] + games["boost"] / games["avail"].where(games["avail"] > 0, 1) - games["repl"]
    games["gain"] = games["avail"] * SOFT * np.log1p(np.exp(edge.clip(upper=60) / SOFT))

    # what he'd add if he breaks out: the same, at the breakout rate
    bo_base = games["matchup"] * np.fmax(games["bo_target"].fillna(0.0), games["rate"])
    bo_edge = bo_base + games["boost"] / games["avail"].where(games["avail"] > 0, 1) - games["repl"]
    games["bo_gain"] = games["avail"] * SOFT * np.log1p(np.exp(bo_edge.clip(upper=60) / SOFT)) - games["gain"]

    games["boost"] = games["boost"] + games["vac_gain"] * games["avail"]
    ros = games.groupby("gsis_id").agg(ros=("proj", "sum"), gain=("gain", "sum"), boost=("boost", "sum"),
                                       bo_gain=("bo_gain", "sum"), left=("proj", "size"))
    nxt = games[games["n"] == 0].set_index("gsis_id")
    prod = prod.join(ros, on="gsis_id")
    prod["ros"] = prod["ros"].fillna(0.0)
    prod["boost"] = prod["boost"].fillna(0.0)
    prod["gain"] = prod["gain"].fillna(0.0)
    prod["bo_gain"] = prod["bo_gain"].fillna(0.0)
    prod["left"] = prod["left"].fillna(0).astype(int)
    for c, src in (("next_proj", "proj"), ("next_opp", "opp"), ("next_week", "week"),
                   ("next_avail", "avail"), ("next_matchup", "matchup")):
        prod[c] = prod["gsis_id"].map(nxt[src])
    return prod, games


def score(prod: pd.DataFrame, week: int) -> pd.DataFrame:
    """Add `vorp` (points above replacement per week left) and `value` (0-100)."""
    weeks = horizon(week) - week + 1
    prod["vorp"] = prod["gain"] / weeks
    prod["value"] = (SCALE * prod["vorp"]).clip(upper=100)
    prod["upside"] = SCALE * prod["bo_gain"] / weeks
    return prod


def market_price(prod: pd.DataFrame, cutoff: pd.Timestamp) -> tuple[pd.Series, str | None]:
    """The experts' price on our scale: the Nth player by ECR gets the value of
    our Nth-ranked player. Players the experts don't rank get no price."""
    ecr, when = market.steady_ecr_asof(cutoff)
    r = prod["gsis_id"].map(ecr)
    rank = r.rank(method="first")
    ladder = np.sort(prod["value"].to_numpy())[::-1]
    price = rank.map(lambda k: ladder[int(k) - 1] if pd.notna(k) and k <= len(ladder) else np.nan)
    prod["ecr"] = r
    return price, when.strftime("%Y-%m-%d") if when is not None else None


def values(season: int, week: int, live: bool, sleeper=None, adds=None, drops=None,
           breakout: pd.DataFrame | None = None) -> tuple[pd.DataFrame, pd.DataFrame, str | None]:
    """Our value and the experts' price for every player, going into `week`."""
    prod, games = project(season, week, live, sleeper, adds, drops, breakout)
    prod = score(prod, week)
    cutoff = pd.Timestamp.now() if live else depth.week_start(season, week).tz_localize(None)
    prod["market"], when = market_price(prod, cutoff)
    prod["edge"] = prod["value"] - prod["market"]
    return prod.sort_values("value", ascending=False).reset_index(drop=True), games, when
