"""Us vs the experts: our projections and values against FantasyPros' expert
consensus (100+ sports writers' rankings averaged), graded on what happened.

Weekly: for each played week, the experts' PPR position rankings published
that week (Friday) against our next-game projection, as rebuilt from what was
known going into the week. Every pair of players the two rankings order
differently is a disagreement; whoever had the one who scored more was right.
We also compare the points scored by each side's top K at each position.

Rest of season: our trade value ranks against the experts' rest-of-season
position ranks at the start of each week, graded on points per game played
from then through the last completed week.

The weekly projections are a backtest of the current method, not picks we
published at the time; the page says so."""
from __future__ import annotations

import functools
import itertools

import numpy as np
import pandas as pd

from ..data import depth, market, nflverse
from ..model import snapshot as snap
from . import value as val

POOL = {"QB": 24, "RB": 48, "WR": 60, "TE": 24}   # the experts' top N at each position are graded
TOP_K = {"QB": 12, "RB": 24, "WR": 36, "TE": 12}  # starters in a 12-team league
ROS_MIN_WEEKS = 3                                 # grade rest-of-season ranks after at least this many games
WEEKLY_PAGES = {"weekly-qb": "QB", "weekly-rb": "RB", "weekly-wr": "WR", "weekly-te": "TE"}


@functools.lru_cache(maxsize=None)
def _pages() -> pd.DataFrame:
    cols = ["page_type", "id", "ecr", "best", "worst", "scrape_date"]
    e = nflverse._load("db_fpecr", f"{market.DP}/db_fpecr.parquet", 24 * 3, columns=cols)
    e = e[e["page_type"].isin([*WEEKLY_PAGES, *market.POS_PAGES])].copy()
    e["scrape_date"] = pd.to_datetime(e["scrape_date"])
    e["gsis_id"] = e["id"].astype(str).map(market._fp_to_gsis())
    return e.dropna(subset=["gsis_id"])


def expert_ranks(season: int, week: int, kind: str = "weekly") -> pd.DataFrame:
    """gsis_id -> position, expert rank (1..N within position), best and worst
    single-expert rank, from the snapshot published for `week`."""
    e = _pages()
    lo = depth.week_start(season, week).tz_localize(None)
    hi = depth.week_start(season, week + 1).tz_localize(None)
    pages = WEEKLY_PAGES if kind == "weekly" else market.POS_PAGES
    out = []
    for page, pos in pages.items():
        p = e[e["page_type"] == page]
        # weekly: the ranks published during that week; rest of season: the
        # last ones before it started
        p = p[(p["scrape_date"] >= lo) & (p["scrape_date"] < hi)] if kind == "weekly" else p[p["scrape_date"] < lo]
        if p.empty:
            continue
        p = p[p["scrape_date"] == p["scrape_date"].max()].sort_values("ecr").drop_duplicates("gsis_id")
        out.append(pd.DataFrame({"gsis_id": p["gsis_id"].to_numpy(), "position": pos,
                                 "xrank": np.arange(1, len(p) + 1), "best": p["best"].to_numpy(),
                                 "worst": p["worst"].to_numpy()}))
    return pd.concat(out, ignore_index=True) if out else pd.DataFrame(
        columns=["gsis_id", "position", "xrank", "best", "worst"])


def _pairs(ours: np.ndarray, theirs: np.ndarray, actual: np.ndarray) -> tuple[int, int]:
    """Disagreements (pairs the two orders flip) and how many we got right."""
    n, right = 0, 0
    for i, j in itertools.combinations(range(len(ours)), 2):
        if np.sign(ours[i] - ours[j]) == np.sign(theirs[i] - theirs[j]) or actual[i] == actual[j]:
            continue
        n += 1
        right += np.sign(ours[i] - ours[j]) != np.sign(actual[i] - actual[j])  # rank: lower is better
    return n, int(right)


def _grade(df: pd.DataFrame, pos: str) -> dict:
    """df: one position's pool with our_rank, xrank, actual."""
    n, right = _pairs(df["our_rank"].to_numpy(), df["xrank"].to_numpy(), df["actual"].to_numpy())
    k = min(TOP_K[pos], len(df))
    return {"pos": pos, "n": int(len(df)), "pairs": n, "right": right,
            "ours_top": round(float(df.nsmallest(k, "our_rank")["actual"].mean()), 2),
            "theirs_top": round(float(df.nsmallest(k, "xrank")["actual"].mean()), 2), "k": k}


def weekly(season: int, week: int, breakout=None) -> tuple[list[dict], pd.DataFrame]:
    """Grades for one played week, and the pool with both ranks and results."""
    x = expert_ranks(season, week)
    if x.empty:
        return [], pd.DataFrame()
    prod, _ = val.project(season, week, False, breakout=breakout)
    prod = prod[prod["next_week"] == week]
    s = snap.season_stats(season)
    pts = s[s["week"] == week].groupby("player_id")["ppr"].sum()
    rows, pools = [], []
    for pos, n in POOL.items():
        pool = x[(x["position"] == pos) & (x["xrank"] <= n)].merge(
            prod[["gsis_id", "name", "team", "next_proj", "next_opp"]], on="gsis_id")
        if len(pool) < 5:
            continue
        pool["our_rank"] = pool["next_proj"].rank(ascending=False, method="first")
        pool["xrank"] = pool["xrank"].rank(method="first")  # re-rank within the graded pool
        pool["actual"] = pool["gsis_id"].map(pts).fillna(0.0)
        rows.append({"week": week, **_grade(pool, pos)})
        pools.append(pool.assign(week=week))
    return rows, pd.concat(pools, ignore_index=True) if pools else pd.DataFrame()


def ros(season: int, week: int, last_played: int, breakout=None) -> list[dict]:
    """Our values vs the experts' rest-of-season ranks going into `week`,
    graded on PPR per game from `week` through `last_played`."""
    if last_played - week + 1 < ROS_MIN_WEEKS:
        return []
    x = expert_ranks(season, week, kind="ros")
    if x.empty:
        return []
    v, _, _ = val.values(season, week, False, breakout=breakout)
    s = snap.season_stats(season)
    s = s[(s["week"] >= week) & (s["week"] <= last_played)]
    ppg = s.groupby("player_id")["ppr"].sum() / (last_played - week + 1)  # missed games count as 0
    rows = []
    for pos, n in POOL.items():
        pool = x[(x["position"] == pos) & (x["xrank"] <= n)].merge(v[["gsis_id", "value"]], on="gsis_id")
        if len(pool) < 5:
            continue
        pool["our_rank"] = pool["value"].rank(ascending=False, method="first")
        pool["xrank"] = pool["xrank"].rank(method="first")
        pool["actual"] = pool["gsis_id"].map(ppg).fillna(0.0)
        rows.append({"week": week, "through": last_played, **_grade(pool, pos)})
    return rows


def _calls(pool: pd.DataFrame, n: int = 8) -> list[dict]:
    """The week's biggest disagreements: players we ranked far above or below
    the experts at their position, with how they did."""
    if pool.empty:
        return []
    pool = pool.assign(gap=pool["xrank"] - pool["our_rank"],
                       actual_rank=pool.groupby("position")["actual"].rank(ascending=False, method="min"))
    pool = pool[pool["gap"].abs() >= 3]
    pick = pd.concat([pool.nlargest(n // 2, "gap"), pool.nsmallest(n // 2, "gap")])
    return [{"id": r.gsis_id, "name": r.name, "pos": r.position, "team": r.team, "opp": r.next_opp,
             "ours": int(r.our_rank), "experts": int(r.xrank), "best": _i(r.best), "worst": _i(r.worst),
             "proj": round(float(r.next_proj), 1),
             "actual": None if pd.isna(r.actual) else round(float(r.actual), 1),
             "actual_rank": None if pd.isna(r.actual) else int(r.actual_rank)} for r in pick.itertuples()]


def _i(v):
    return None if pd.isna(v) else int(v)


HISTORY = range(2022, 2026)   # past seasons graded the same way (the weekly model was tuned on these)


def past(season: int) -> list[dict]:
    """A completed season's weekly grades, projected with a model trained only
    on earlier seasons. Completed seasons never change: cached on disk."""
    import json
    from .. import config
    path = config.CACHE_DIR / f"experts_{season}.json"
    if path.exists():
        return json.loads(path.read_text())
    rows = []
    for wk in range(1, 18):
        r, _ = weekly(season, wk)
        rows += [{**x, "season": season} for x in r]
    path.write_text(json.dumps(rows))
    return rows


def build(season: int, current: int, model=None) -> dict:
    from . import trade  # breakout odds, shared with the market
    played = snap.last_stats_week(season)
    played = min(played, current - 1)
    weeks, last_pool, ros_rows = [], pd.DataFrame(), []
    for wk in range(1, played + 1):
        odds = trade.odds(model, season, wk)
        rows, pool = weekly(season, wk, odds)
        weeks += rows
        if len(pool):
            last_pool = pool
        ros_rows += ros(season, wk, played, odds)

    # this week, before kickoff: where we break from the experts (if they've published)
    upcoming = []
    x = expert_ranks(season, current)
    if len(x):
        prod, _ = val.project(season, current, True, breakout=trade.odds(model, season, current))
        prod = prod[prod["next_week"] == current]
        for pos, n in POOL.items():
            pool = x[(x["position"] == pos) & (x["xrank"] <= n)].merge(
                prod[["gsis_id", "name", "team", "next_proj", "next_opp"]], on="gsis_id")
            if len(pool) < 5:
                continue
            pool["our_rank"] = pool["next_proj"].rank(ascending=False, method="first")
            pool["xrank"] = pool["xrank"].rank(method="first")
            pool["actual"] = np.nan
            upcoming += _calls(pool, 4)

    return {
        "season": season, "current": current, "played": played,
        "pool": POOL, "top_k": TOP_K,
        "weekly": weeks, "ros": ros_rows,
        "past": [x for s in HISTORY if s < season for x in past(s)],
        "last_week": int(last_pool["week"].iloc[0]) if len(last_pool) else None,
        "last_calls": _calls(last_pool, 12),
        "upcoming": upcoming,
    }
