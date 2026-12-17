"""Learned weekly projection: a player's PPR next game, if he plays.

A ridge regression per position on features known before the game: his
per-game production (season, last three games, last season), his usage
(targets, carries, pass attempts, target and air-yards share), the yards and
touchdowns behind his points (yards are steadier than touchdowns), the game
(Vegas implied team total, opponent's points allowed to his position, home)
and his experience. Trained on every regular-season game a player played in
past seasons; past seasons are graded walk-forward (trained only on earlier
seasons), and the live model uses them all.

`features(season)` builds one row per (player, week) for every week of the
season from that player's games before it, so the same rows feed training,
grading and the live projection."""
from __future__ import annotations

import functools

import numpy as np
import pandas as pd

from .. import config
from ..data import nflverse

POSITIONS = ["QB", "RB", "WR", "TE"]
USAGE_COLS = ["player_id", "position", "season", "week", "season_type", "team", "opponent_team",
              "attempts", "completions", "passing_yards", "passing_tds", "passing_interceptions",
              "carries", "rushing_yards", "rushing_tds", "receptions", "targets", "receiving_yards",
              "receiving_tds", "receiving_air_yards", "target_share", "air_yards_share", "wopr",
              "fantasy_points_ppr"]
PRIOR_GAMES = 4
L2 = 30.0
FIRST_TRAIN = 2016


@functools.lru_cache(maxsize=None)
def usage(season: int) -> pd.DataFrame:
    """Regular-season weekly box scores with usage columns, skill positions."""
    try:
        df = nflverse._load(f"usage_{season}", config.stats_url(season), nflverse._ttl(season),
                            columns=USAGE_COLS)
    except Exception:
        return pd.DataFrame(columns=USAGE_COLS)
    df = df[(df["season_type"] == "REG") & df["position"].isin(POSITIONS)].copy()
    for c in USAGE_COLS[7:]:
        if c not in df:
            df[c] = np.nan
        df[c] = pd.to_numeric(df[c], errors="coerce").fillna(0.0)
    df["ppr"] = df["fantasy_points_ppr"]
    sn = nflverse.snap_counts(season)
    if len(sn):
        sn = sn.assign(gsis_id=sn["pfr_player_id"].map(nflverse.pfr_ids())).dropna(subset=["gsis_id"])
        snap = sn.groupby(["gsis_id", "week"])["offense_pct"].max()
        df["snap"] = pd.MultiIndex.from_frame(df[["player_id", "week"]]).map(snap).astype(float)
    else:
        df["snap"] = np.nan
    df["yds"] = df["rushing_yards"] + df["receiving_yards"]
    df["tds"] = df["rushing_tds"] + df["receiving_tds"]
    return df


# per-game box score stats that get averaged (season to date and last 3)
AVG = ["ppr", "snap", "targets", "carries", "attempts", "receptions", "yds", "tds", "passing_yards", "passing_tds",
       "receiving_air_yards", "target_share", "air_yards_share", "wopr"]


def _states(season: int) -> pd.DataFrame:
    """Per player, his averages after each game he played (season to date and
    last 3), keyed by the week of that game."""
    s = usage(season).sort_values(["player_id", "week"])
    g = s.groupby("player_id")
    out = s[["player_id", "week", "team"]].copy()
    out["n"] = g.cumcount() + 1
    s["snap_known"] = s["snap"].notna().astype(float)
    s["snap"] = s["snap"].fillna(s.groupby("player_id")["snap"].transform("mean")).fillna(0.0)
    g = s.groupby("player_id")
    for c in AVG:
        out[f"{c}_ytd"] = g[c].cumsum() / out["n"]
        out[f"{c}_l3"] = g[c].transform(lambda x: x.rolling(3, min_periods=1).mean())
    out["snap_l1"] = s["snap"]
    out["share_l1"] = s["target_share"]
    out["opp_l1"] = s["targets"] + np.where(s["position"] == "RB", s["carries"], 0) \
        + np.where(s["position"] == "QB", s["attempts"] + s["carries"], 0)
    return out


def _prior(season: int) -> pd.DataFrame:
    p = usage(season - 1)
    if p.empty:
        return pd.DataFrame(columns=["prior_ppg", "prior_g", "prior_tgt", "prior_car"])
    g = p.groupby("player_id")
    return pd.DataFrame({"prior_ppg": g["ppr"].mean(), "prior_g": g["ppr"].size(),
                         "prior_tgt": g["targets"].mean(), "prior_car": g["carries"].mean()})


def _games(season: int) -> pd.DataFrame:
    """(team, week) -> opponent, home, Vegas implied total."""
    from ..tools import schedule
    g = schedule.season_games(season)
    has = g["spread_line"].notna() & g["total_line"].notna()
    home = pd.DataFrame({"team": g["home_team"], "week": g["week"], "opp": g["away_team"], "home": 1.0,
                         "implied": np.where(has, (g["total_line"] + g["spread_line"]) / 2, np.nan)})
    away = pd.DataFrame({"team": g["away_team"], "week": g["week"], "opp": g["home_team"], "home": 0.0,
                         "implied": np.where(has, (g["total_line"] - g["spread_line"]) / 2, np.nan)})
    return pd.concat([home, away], ignore_index=True)


OUT = {"Out", "Doubtful", "IR", "PUP"}


def _vacated(season: int, st: pd.DataFrame) -> pd.DataFrame:
    """(team, week) -> targets and carries a game that injured teammates (Out
    or Doubtful on that week's report, or newly on IR) were getting over their
    last three games: work that has to go to someone."""
    inj = nflverse.injuries(season)
    if inj.empty:
        return pd.DataFrame(columns=["team", "week", "vac_tgt", "vac_car", "pos"])
    inj = inj[inj["report_status"].isin(OUT)][["gsis_id", "team", "week", "position"]].drop_duplicates()
    inj["week"] = inj["week"].astype("int64")
    st = st.assign(week=st["week"].astype("int64"))
    st = st.sort_values("week")
    inj = inj.sort_values("week")
    j = pd.merge_asof(inj, st[["player_id", "week", "targets_l3", "carries_l3"]].rename(
        columns={"player_id": "gsis_id", "week": "lw"}), left_on="week", right_on="lw", by="gsis_id",
        allow_exact_matches=False)
    j = j[(j["week"] - j["lw"]) <= 3]   # he was playing lately: fresh news
    j["grp"] = np.where(j["position"] == "RB", "RB", np.where(j["position"].isin(["WR", "TE"]), "REC", "QB"))
    return j.groupby(["team", "week", "grp"])[["targets_l3", "carries_l3"]].sum() \
        .rename(columns={"targets_l3": "vac_tgt", "carries_l3": "vac_car"}).reset_index()


def _defense(season: int) -> pd.DataFrame:
    """(opp team, position, week) -> PPR that defense allowed to the position per
    game before that week, relative to league average (shrunk 4 games)."""
    s = usage(season)
    per = s.groupby(["opponent_team", "position", "week"])["ppr"].sum().reset_index()
    per = per.sort_values("week")
    g = per.groupby(["opponent_team", "position"])
    per["cum"] = g["ppr"].cumsum() - per["ppr"]
    per["cnt"] = g.cumcount()
    lg = per.groupby("position")["ppr"].mean()
    l = per["position"].map(lg)
    per["def"] = ((per["cum"] + 4 * l) / (per["cnt"] + 4)) / l
    # carry to every week: the value going into week w is from games before w
    return per.rename(columns={"opponent_team": "opp"})[["opp", "position", "week", "def"]]


@functools.lru_cache(maxsize=None)
def features(season: int) -> pd.DataFrame:
    """One row per (player, week 1..18) for players rostered that week, with
    features from before the week and, where he played, `actual` PPR."""
    r = nflverse.weekly_roster(season)
    r = r[r["position"].isin(POSITIONS) & r["gsis_id"].notna()][["gsis_id", "week", "team", "position"]] \
        .drop_duplicates(["gsis_id", "week"])
    if r.empty:
        return pd.DataFrame()
    raw = _states(season)
    st = raw.rename(columns={"player_id": "gsis_id", "team": "last_team"})
    r = r.sort_values("week")
    st = st.sort_values("week")
    df = pd.merge_asof(r, st.rename(columns={"week": "last_week"}), left_on="week", right_on="last_week",
                       by="gsis_id", allow_exact_matches=False)
    df["n"] = df["n"].fillna(0)
    df = df.join(_prior(season), on="gsis_id")
    df = df.merge(_games(season), on=["team", "week"], how="left")
    opp_imp = _games(season).set_index(["team", "week"])["implied"]
    df["opp_implied"] = pd.MultiIndex.from_frame(df[["opp", "week"]]).map(opp_imp)
    vac = _vacated(season, raw.assign(player_id=raw["player_id"]))
    for grp in ("RB", "REC", "QB"):
        v = vac[vac["grp"] == grp].set_index(["team", "week"])
        key = pd.MultiIndex.from_frame(df[["team", "week"]])
        df[f"vac_tgt_{grp}"] = key.map(v["vac_tgt"]).fillna(0.0) if len(v) else 0.0
        df[f"vac_car_{grp}"] = key.map(v["vac_car"]).fillna(0.0) if len(v) else 0.0
    d = _defense(season).sort_values("week")
    df = df.sort_values("week")
    df = pd.merge_asof(df, d.rename(columns={"week": "dweek"}), left_on="week", right_on="dweek",
                       left_by=["opp", "position"], right_by=["opp", "position"], allow_exact_matches=True)
    df["def"] = df["def"].fillna(1.0)
    act = usage(season).groupby(["player_id", "week"])["ppr"].sum()
    df["actual"] = pd.MultiIndex.from_frame(df[["gsis_id", "week"]]).map(act)
    df["season"] = season
    bio = nflverse.players().drop_duplicates("gsis_id").set_index("gsis_id")
    df["rookie"] = (df["gsis_id"].map(bio["rookie_season"]) == season).astype(float)
    df["pick"] = df["gsis_id"].map(bio["draft_pick"])
    return df.reset_index(drop=True)


def design(df: pd.DataFrame) -> pd.DataFrame:
    """Model inputs. Missing season stats fall back to last season, then to a
    rookie/draft-capital default, so every rostered player gets a projection."""
    X = pd.DataFrame(index=df.index)
    n = df["n"].fillna(0)
    imp = df["implied"].fillna(22.0)
    prior = df["prior_ppg"]
    has_prior = prior.notna().astype(float)
    prior = prior.fillna(0.0)
    est = (df["ppr_ytd"].fillna(0) * n + PRIOR_GAMES * prior) / (n + PRIOR_GAMES)
    X["est"] = est
    X["prior"] = prior
    X["has_prior"] = has_prior
    X["n_ytd"] = np.minimum(n, 8) / 8
    for c in AVG:
        ytd, l3 = df[f"{c}_ytd"].fillna(0.0), df[f"{c}_l3"].fillna(0.0)
        X[f"{c}_ytd"] = ytd * (n > 0)
        X[f"{c}_l3"] = l3 * (n > 0)
    X["opp_l1"] = df["opp_l1"].fillna(0.0) * (n > 0)
    X["snap_l1"] = df["snap_l1"].fillna(0.0) * (n > 0)
    X["share_l1"] = df["share_l1"].fillna(0.0) * (n > 0)
    X["snap_x_imp"] = X["snap_l3"] * (imp / 22.0 - 1)
    X["tgt_x_imp"] = X["targets_l3"] * (imp / 22.0 - 1)
    X["car_x_spread"] = X["carries_l3"] * (imp - df["opp_implied"].fillna(22.0)).clip(-17, 17) / 7
    X["prior_tgt"] = df["prior_tgt"].fillna(0.0)
    X["prior_car"] = df["prior_car"].fillna(0.0)
    X["imp"] = imp - 22.0
    X["est_x_imp"] = est * (imp / 22.0 - 1)
    X["def"] = df["def"] - 1
    X["est_x_def"] = est * (df["def"] - 1)
    X["home"] = df["home"].fillna(0.5) - 0.5
    X["spread"] = (imp - df["opp_implied"].fillna(22.0)).clip(-17, 17)
    # work opening up from injured teammates: his own group, and the other
    mine = np.where(df["position"] == "RB", "RB", np.where(df["position"] == "QB", "QB", "REC"))
    X["vac_tgt"] = np.select([mine == g for g in ("RB", "REC", "QB")], [df[f"vac_tgt_{g}"] for g in ("RB", "REC", "QB")])
    X["vac_car"] = np.select([mine == g for g in ("RB", "REC", "QB")], [df[f"vac_car_{g}"] for g in ("RB", "REC", "QB")])
    X["vac_x_share"] = X["vac_tgt"] * X["target_share_ytd"] + X["vac_car"] * (X["carries_ytd"] / 20)
    X["vac_other_tgt"] = np.where(mine == "RB", df["vac_tgt_REC"], np.where(mine == "REC", df["vac_tgt_RB"], 0.0))
    X["vac_qb"] = (df["vac_car_QB"] + df["vac_tgt_QB"] > 0).astype(float) if "vac_car_QB" in df else 0.0
    X["rookie"] = df["rookie"]
    X["log_pick"] = -np.log(df["pick"].fillna(260).clip(1, 260)) * df["rookie"]
    X["new_team"] = ((df["last_team"].notna()) & (df["last_team"] != df["team"])).astype(float)
    return X


class Ridge:
    def fit(self, X: pd.DataFrame, y: np.ndarray, l2: float = L2, weight=None) -> "Ridge":
        self.cols = list(X.columns)
        self.mu, self.sd = X.mean().to_numpy(), X.std().replace(0, 1).to_numpy()
        Z = (X.to_numpy() - self.mu) / self.sd
        Z = np.column_stack([np.ones(len(Z)), Z])
        w = np.ones(len(Z)) if weight is None else np.asarray(weight, dtype=float)
        reg = np.full(Z.shape[1], l2)
        reg[0] = 0
        self.w = np.linalg.solve((Z * w[:, None]).T @ Z + np.diag(reg), (Z * w[:, None]).T @ y)
        return self

    def predict(self, X: pd.DataFrame) -> np.ndarray:
        Z = (X[self.cols].to_numpy() - self.mu) / self.sd
        return np.clip(self.w[0] + Z @ self.w[1:], 0, None)


def training(seasons) -> pd.DataFrame:
    frames = [features(s) for s in seasons]
    df = pd.concat([f for f in frames if len(f)], ignore_index=True)
    return df[df["actual"].notna()]


def fit(seasons) -> dict:
    df = training(seasons)
    return {pos: Ridge().fit(design(g), g["actual"].to_numpy()) for pos, g in df.groupby("position")}


def predict(models: dict, df: pd.DataFrame) -> pd.Series:
    out = pd.Series(np.nan, index=df.index)
    X = design(df)
    for pos, m in models.items():
        idx = df.index[df["position"] == pos]
        if len(idx):
            out.loc[idx] = m.predict(X.loc[idx])
    return out


MODEL_PATH = config.CACHE_DIR / "weekly_model.pkl"


@functools.lru_cache(maxsize=None)
def live_models() -> dict:  # noqa: D401
    """Trained on every completed season; cached on disk for a day."""
    import pickle
    import time
    if MODEL_PATH.exists() and time.time() - MODEL_PATH.stat().st_mtime < 24 * 3600:
        try:
            return pickle.loads(MODEL_PATH.read_bytes())
        except Exception:
            pass
    m = fit(range(FIRST_TRAIN, config.CURRENT_SEASON))
    MODEL_PATH.write_bytes(pickle.dumps(m))
    return m


@functools.lru_cache(maxsize=None)
def models_for(season: int) -> dict:
    """The model a season is projected with: trained only on earlier seasons."""
    return live_models() if season >= config.CURRENT_SEASON else fit(range(FIRST_TRAIN, season))


NEUTRAL = {"implied": 22.0, "opp_implied": 22.0, "def": 1.0, "home": 0.5}


def rates(season: int, week: int, neutral: bool = True) -> pd.Series:
    """gsis_id -> projected PPR per game going into `week`, if he plays. With
    neutral=True the game is an average one (no matchup, Vegas or injured
    teammates): the per-game rate the rest-of-season value builds on, which
    adds those game by game. neutral=False is the projection for that week's
    actual game."""
    f = features(season)
    if f.empty:
        return pd.Series(dtype=float)
    f = f[f["week"] == min(week, int(f["week"].max()))].copy()
    if neutral:
        for k, v in NEUTRAL.items():
            f[k] = v
        for c in [c for c in f.columns if c.startswith("vac_")]:
            f[c] = 0.0
    return pd.Series(predict(models_for(season), f).to_numpy(), index=f["gsis_id"].to_numpy()).groupby(level=0).first()


def game_rates(season: int, before: int, games: pd.DataFrame) -> pd.DataFrame:
    """Projections for specific games: each player's state going into week
    `before`, in each game's own context (opponent, home, Vegas line, injured
    teammates that week). `games` has gsis_id, week, team, position.
    Returns `model` (that game) and `neutral` (an average game) per row."""
    f = features(season)
    out = pd.DataFrame({"model": np.nan, "neutral": np.nan, "novac": np.nan, "vac": 0.0}, index=games.index)
    if f.empty or games.empty:
        return out
    state = f[f["week"] == min(before, int(f["week"].max()))].drop_duplicates("gsis_id").set_index("gsis_id")
    ctx_cols = ["opp", "home", "implied", "opp_implied", "def", "dweek",
                *[c for c in f.columns if c.startswith("vac_")]]
    rows = games[["gsis_id", "week"]].join(state.drop(columns=["week", *[c for c in ctx_cols if c in state]]),
                                            on="gsis_id")
    have = rows["position"].notna()
    if not have.any():
        return out
    rows = rows[have].copy()
    # the game's own context from that week's rows (any player on his team that week)
    ctx = f.drop_duplicates(["team", "week"]).set_index(["team", "week"])
    key = pd.MultiIndex.from_frame(games.loc[rows.index, ["team", "week"]])
    for c in ["opp", "home", "implied", "opp_implied"]:
        rows[c] = key.map(ctx[c]) if c in ctx else np.nan
    # opponent defense as of now, not as of that week
    d = _defense(season)
    d = d[d["week"] <= before].sort_values("week").drop_duplicates(["opp", "position"], keep="last") \
        .set_index(["opp", "position"])["def"]
    rows["def"] = pd.MultiIndex.from_frame(rows[["opp", "position"]]).map(d).fillna(1.0) if len(d) else 1.0
    vac_cols = [c for c in f.columns if c.startswith("vac_")]
    for c in vac_cols:
        rows[c] = key.map(ctx[c]).fillna(0.0) if c in ctx else 0.0
    m = models_for(season)
    out.loc[rows.index, "model"] = predict(m, rows).to_numpy()
    neutral = rows.copy()
    for k, v in NEUTRAL.items():
        neutral[k] = v
    for c in vac_cols:
        neutral[c] = 0.0
    out.loc[rows.index, "neutral"] = predict(m, neutral).to_numpy()
    novac = rows.copy()
    for c in vac_cols:
        novac[c] = 0.0
    out.loc[rows.index, "novac"] = predict(m, novac).to_numpy()
    X = design(rows)
    out.loc[rows.index, "vac"] = (X["vac_tgt"] + X["vac_car"]).to_numpy()
    return out
