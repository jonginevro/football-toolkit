"""Confidence, the weekly draft game: this week's player pool with a rating out
of 100 for each player, the stats his card shows, and the slate's kickoffs.

The browser builds the draft from this file and scores it live from Sleeper's
stats (which allow cross-origin requests), so the site's rebuild schedule
doesn't hold up the scoreboard; each player carries his Sleeper id for that.

Ratings: this week's projection (ours for QB/RB/WR/TE, Sleeper's for kickers),
put on one scale across positions so a 90 RB and a 90 WR are equally good
picks for their spot: half where he ranks at his position (1st = 99, the last
weekly starter, DEPTH, = 64), half how many points that is (the top three
average 98, the last starter 64), clipped to 40..99. The card never shows the projection, so the rating stays a
reveal.

Reads trade.json (written just before this by the trade tool) for our
projections and vegas.json for the slate.
"""
from __future__ import annotations

import json
import re

import pandas as pd

from .. import config
from ..data import sleeper

STATS_URL = "https://api.sleeper.app/v1/stats/nfl/regular/{season}/{week}"
SEASON_URL = "https://api.sleeper.app/v1/stats/nfl/regular/{season}"
K_PROJ_URL = "https://api.sleeper.app/projections/nfl/{season}/{week}"
SLEEPER_HEAD = "https://sleepercdn.com/content/nfl/players/{sid}.jpg"

POSITIONS = ["QB", "RB", "WR", "TE", "K"]
DEPTH = {"QB": 24, "RB": 40, "WR": 56, "TE": 20, "K": 20}  # a weekly starter, roughly, in a 12-team league
SLEEPER_TEAM = {"LAR": "LA", "JAC": "JAX", "WSH": "WAS", "LVR": "LV"}  # Sleeper's codes -> nflverse's
SLEEPER_STATUS = {"Questionable": "Questionable", "Doubtful": "Doubtful", "Out": "Out", "IR": "IR",
                  "PUP": "PUP", "Sus": "Sus", "NA": "Out", "DNR": "Out", "COV": "Out"}


def _name_key(s: str) -> str:
    s = re.sub(r"[^a-z ]", "", str(s).lower())
    return re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", "", s).strip().replace(" ", "")


def rate(proj: pd.Series, pos: pd.Series) -> pd.Series:
    """Projection -> rating out of 100, on one scale across positions (see module doc)."""
    out = pd.Series(50.0, index=proj.index)
    for p, depth in DEPTH.items():
        m = pos.eq(p) & proj.notna()
        if not m.any():
            continue
        s = proj[m].sort_values(ascending=False)
        top = s.head(3).mean()
        floor = s.iloc[min(depth, len(s)) - 1]
        by_points = 64 + 34 * (proj[m] - floor) / max(top - floor, 1.0)
        by_rank = 99 - 35 * (proj[m].rank(ascending=False, method="min") - 1) / (depth - 1)
        out[m] = (by_points + by_rank) / 2
    return out.clip(40, 99).round().astype(int)


def _week_stats(season: int, week: int) -> dict:
    """sleeper_id -> that week's stat line ({} for weeks not played yet)."""
    return sleeper._get_json(STATS_URL.format(season=season, week=week),
                             f"sleeper_stats_{season}_{week}.json", 3) or {}


def _kickers(season: int, week: int) -> pd.DataFrame:
    raw = sleeper._get_json(K_PROJ_URL.format(season=season, week=week),
                            f"sleeper_proj_k_{season}_{week}.json", 3,
                            params={"season_type": "regular", "position[]": "K"}) or []
    rows = []
    for r in raw:
        p, st = r.get("player") or {}, r.get("stats") or {}
        if not r.get("team") or st.get("pts_half_ppr") is None:
            continue
        rows.append({"id": f"sl:{r['player_id']}", "sid": str(r["player_id"]), "pos": "K",
                     "name": f"{p.get('first_name', '')} {p.get('last_name', '')}".strip(),
                     "team": SLEEPER_TEAM.get(r["team"], r["team"]), "proj": float(st["pts_half_ppr"]),
                     "injury": SLEEPER_STATUS.get(p.get("injury_status")), "matchup": None, "head": None})
    return pd.DataFrame(rows)


def build(season: int, week: int) -> dict:
    trade = json.loads((config.SITE_DATA_DIR / "trade.json").read_text())
    vegas = json.loads((config.SITE_DATA_DIR / "vegas.json").read_text())
    if trade["current"] != week or vegas["week"] != week:
        raise RuntimeError(f"trade.json / vegas.json aren't for week {week}")

    # the slate: who plays whom, when, and Vegas' implied totals
    games, side = [], {}
    for g in vegas["games"]:
        games.append({k: g.get(k) for k in ("id", "kickoff", "away", "home", "away_imp", "home_imp", "spread", "total",
                                             "final", "away_score", "home_score")})
        side[g["away"]] = (g["home"], False, g.get("away_imp"), g["kickoff"])
        side[g["home"]] = (g["away"], True, g.get("home_imp"), g["kickoff"])

    cur = next(w for w in trade["weeks"] if w["week"] == week)
    sk = pd.DataFrame(cur["rows"] + (trade.get("extra") or []), columns=trade["cols"])
    sk = sk[sk["next_week"].eq(week) & sk["proj"].gt(0)].drop_duplicates("id")
    heads = trade.get("headshots") or {}
    sk = pd.DataFrame({"id": sk["id"], "pos": sk["pos"], "name": sk["name"], "team": sk["team"],
                       "proj": sk["proj"].astype(float), "injury": sk["injury"], "matchup": sk["matchup"],
                       "head": sk["id"].map(heads)})

    # Sleeper ids: by gsis id, then by name + position for the few without one
    sl = sleeper.players()
    by_gsis = sl.dropna(subset=["gsis_id"]).drop_duplicates("gsis_id").set_index("gsis_id")["sleeper_id"]
    sl["key"] = sl["sleeper_name"].map(_name_key) + "|" + sl["sleeper_pos"].fillna("")
    by_name = sl.drop_duplicates("key", keep=False).set_index("key")["sleeper_id"]
    sk["sid"] = sk["id"].map(by_gsis)
    miss = sk["sid"].isna()
    sk.loc[miss, "sid"] = (sk.loc[miss, "name"].map(_name_key) + "|" + sk.loc[miss, "pos"]).map(by_name)

    ks = _kickers(season, week)
    df = pd.concat([sk, ks], ignore_index=True) if len(ks) else sk
    df = df[df["team"].isin(side.keys())].copy()
    df["rating"] = rate(df["proj"], df["pos"])

    # what the card shows, in the game's own scoring (Sleeper's half PPR)
    season_stats = sleeper._get_json(SEASON_URL.format(season=season), f"sleeper_stats_{season}.json", 3) or {}
    recent = [_week_stats(season, w) for w in range(max(1, week - 3), week)]
    rows = []
    for r in df.itertuples():
        sid = r.sid if isinstance(r.sid, str) else None
        tot = season_stats.get(sid, {}) if sid else {}
        gp = int(tot.get("gp") or 0)
        ppg = round(tot.get("pts_half_ppr", 0) / gp, 1) if gp else None
        l3 = []
        for st in recent:
            line = st.get(sid) if sid else None
            l3.append(round(line["pts_half_ppr"], 1) if line and line.get("gp") and "pts_half_ppr" in line else None)
        opp, home, implied, kick = side[r.team]
        head = r.head if isinstance(r.head, str) else (SLEEPER_HEAD.format(sid=sid) if sid else None)
        rows.append([r.id, sid, r.name, r.pos, r.team, opp, home, int(r.rating), ppg, gp, l3,
                     r.injury if isinstance(r.injury, str) else None,
                     None if pd.isna(r.matchup) else round(float(r.matchup), 2), implied, kick, head])
    rows.sort(key=lambda x: (POSITIONS.index(x[3]), -x[7]))
    return {"season": season, "week": week, "recent_weeks": list(range(max(1, week - 3), week)),
            "games": games, "depth": DEPTH,
            "cols": ["id", "sid", "name", "pos", "team", "opp", "home", "rating", "ppg", "gp", "l3",
                     "injury", "matchup", "implied", "kickoff", "head"],
            "rows": rows}
