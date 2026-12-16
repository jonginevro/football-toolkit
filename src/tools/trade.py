"""Week-to-week redraft trade values (12-team, 1QB, PPR).

The value is ours (see value.py): projected points a week above a waiver-level
player for the rest of the fantasy season, with injury news, workload passed to
backups, matchups and Vegas built in. FantasyPros expert consensus is kept next
to it as the market price, on the same scale, and the gap is the edge.

Every past week is rebuilt from what was known then, so a week's trend
(value minus the week before) is reproducible and needs no saved state. The
current week also counts games already played this week and live news, so it
moves after every game and every injury report."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..data import sleeper
from ..model import train
from . import value as val

# Lower bound of each tier. Below the last one a player isn't relevant in
# redraft, so he's left off the chart.
TIERS = [60, 40, 25, 15, 10, 6, 3.5, 1.5]
MIN_VALUE = TIERS[-1]


def ownership(season: int, df: pd.DataFrame, news: dict) -> pd.DataFrame:
    """ESPN roster % (and its 7-day change) and the day's Sleeper adds, for the
    waiver wire. Unknown stays unknown: no ESPN data means no roster %."""
    from ..data import espn
    df = df.copy()
    try:
        own = espn.ownership(season).drop_duplicates("espn_id").set_index("espn_id")
    except Exception:
        own = pd.DataFrame()
    eid = df["espn_id"].astype("string").str.replace(r"\.0$", "", regex=True)
    if len(own):
        # off ESPN's list entirely = effectively unrostered
        df["own"] = eid.map(own["rostered_pct"]).fillna(0.0)
        df["own_chg"] = eid.map(own["rostered_chg"]).fillna(0.0)
    else:
        df["own"], df["own_chg"] = np.nan, np.nan
    adds = news.get("adds")
    df["adds"] = df["sleeper_id"].map(adds) if adds is not None and len(adds) else np.nan
    return df


def live_news() -> dict:
    """Sleeper's live injury tags and the last day's adds and drops."""
    try:
        sl = sleeper.players()
        adds = sleeper.trending(24).set_index("sleeper_id")["adds"]
        drops = sleeper.trending(24, kind="drop").set_index("sleeper_id")["drops"]
    except Exception:
        return {}
    return {"sleeper": sl, "adds": adds, "drops": drops}


def odds(model, season: int, week: int) -> pd.DataFrame | None:
    if model is None:
        return None
    try:
        return train.odds(model, season, week)
    except Exception:
        return None


EXTRA_PROJ = 5.0  # below the market but projected this many points: kept for sit/start


def values(season: int, week: int, live: bool, news: dict | None = None, model=None) -> tuple[pd.DataFrame, str | None]:
    """Every player's value and price going into `week`, best first. `on` marks
    the market; the rest are kept only if they still project for EXTRA_PROJ+
    points next game (sit/start)."""
    df, _, when = val.values(season, week, live, **((news or {}) if live else {}), breakout=odds(model, season, week))
    df["value"] = (df["value"] * 2).round() / 2
    df["market"] = (df["market"] * 2).round() / 2
    df["on"] = (df["value"] >= MIN_VALUE) | (df["market"] >= MIN_VALUE)
    df = df[df["on"] | (df["next_proj"] >= EXTRA_PROJ)]
    return df.sort_values("value", ascending=False), when


def val_tier(v: float) -> int:
    return next((i + 1 for i, lo in enumerate(TIERS) if v >= lo), len(TIERS))


def _r(v, d=1):
    return None if v is None or pd.isna(v) else round(float(v), d)


def build(season: int, current: int, model=None) -> dict:
    weeks, prev, heads, extra = [], None, {}, []
    news = live_news()
    model = model if model is not None else train.load()
    for wk in range(1, current + 1):
        live = wk == current
        df, ecr_date = values(season, wk, live, news, model)
        more, df = df[~df["on"]].copy(), df[df["on"]].copy()
        trend = df["gsis_id"].map(prev) if prev is not None else pd.Series(np.nan, index=df.index)
        df["trend"] = df["value"] - trend
        if live:
            df = ownership(season, df, news)
            more = ownership(season, more, news)
        rows = _rows(df)
        weeks.append({"week": wk, "ecr_date": ecr_date, "rows": rows})
        if live:
            more["trend"] = np.nan
            extra = _rows(more)
            heads.update({i: h for i, h in zip(more["gsis_id"], more["headshot"]) if isinstance(h, str) and h})
        prev = df.set_index("gsis_id")["value"]
        heads.update({i: h for i, h in zip(df["gsis_id"], df["headshot"]) if isinstance(h, str) and h})
    return _out(season, current, weeks, heads, extra)


def _rows(df: pd.DataFrame) -> list:
    return [[r.gsis_id, r.name, r.position, r.team, float(r.value),
                 _r(r.trend), val_tier(r.value),
                 round(float(r.est_ppg), 1), int(r.games), None if pd.isna(r.ecr) else int(r.ecr),
                 r.news if isinstance(r.news, str) else None,
                 _r(r.market), _r(r.edge), _r(r.ros), _r(r.next_proj), r.next_opp if isinstance(r.next_opp, str) else None,
                 _r(r.next_avail, 2), r.injury if isinstance(r.injury, str) else None, _r(r.boost),
                 _r(r.bo_p, 3) if r.bo_p else None, _r(r.upside) if r.upside else None,
                 _r(r.next_matchup, 2), _r(r.sd), None if pd.isna(r.next_week) else int(r.next_week),
                 _r(getattr(r, "own", None)), _r(getattr(r, "own_chg", None)),
                 None if pd.isna(getattr(r, "adds", np.nan)) else int(r.adds)]
            for r in df.itertuples()]


def _out(season, current, weeks, heads, extra) -> dict:
    return {
        "season": season, "current": current, "tiers": TIERS,
        "settings": {"scale": val.SCALE, "replacement": val.REPLACEMENT_RANK, "end_week": val.FANTASY_END,
                     "transfer": val.TRANSFER},
        # injury: the status (Questionable, Out, IR...), injury_part: what's hurt,
        # boost: rest-of-season points he picks up from injured teammates,
        # breakout: the Breakout Board's chance he breaks out, upside: value he'd gain if he does,
        # proj/opp/avail/matchup/next_week: his next game (expected PPR incl. the chance he sits,
        # opponent, chance he plays, matchup multiplier, week), sd: game-to-game spread of his PPR,
        # own/own_chg: ESPN roster % and its 7-day change, adds: Sleeper adds in the last day (live week only)
        "cols": ["id", "name", "pos", "team", "value", "trend", "tier", "ppg", "games", "ecr", "injury",
                 "market", "edge", "ros", "proj", "opp", "avail", "injury_part", "boost", "breakout", "upside",
                 "matchup", "sd", "next_week", "own", "own_chg", "adds"],
        "weeks": weeks,
        # this week's players below the market who still project to matter (sit/start)
        "extra": extra,
        # player id -> headshot URL, once per player rather than in every week's rows
        "headshots": {i: heads[i] for i in sorted(heads)},
    }
