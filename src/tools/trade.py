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


def values(season: int, week: int, live: bool, news: dict | None = None, model=None) -> tuple[pd.DataFrame, str | None]:
    df, _, when = val.values(season, week, live, **((news or {}) if live else {}), breakout=odds(model, season, week))
    df["value"] = (df["value"] * 2).round() / 2
    df["market"] = (df["market"] * 2).round() / 2
    df = df[(df["value"] >= MIN_VALUE) | (df["market"] >= MIN_VALUE)]
    return df.sort_values("value", ascending=False), when


def val_tier(v: float) -> int:
    return next((i + 1 for i, lo in enumerate(TIERS) if v >= lo), len(TIERS))


def _r(v, d=1):
    return None if v is None or pd.isna(v) else round(float(v), d)


def build(season: int, current: int, model=None) -> dict:
    weeks, prev, heads = [], None, {}
    news = live_news()
    model = model if model is not None else train.load()
    for wk in range(1, current + 1):
        live = wk == current
        df, ecr_date = values(season, wk, live, news, model)
        trend = df["gsis_id"].map(prev) if prev is not None else pd.Series(np.nan, index=df.index)
        df["trend"] = df["value"] - trend
        rows = [[r.gsis_id, r.name, r.position, r.team, float(r.value),
                 _r(r.trend), val_tier(r.value),
                 round(float(r.est_ppg), 1), int(r.games), None if pd.isna(r.ecr) else int(r.ecr),
                 r.news if isinstance(r.news, str) else None,
                 _r(r.market), _r(r.edge), _r(r.ros), _r(r.next_proj), r.next_opp if isinstance(r.next_opp, str) else None,
                 _r(r.next_avail, 2), r.injury if isinstance(r.injury, str) else None, _r(r.boost),
                 _r(r.bo_p, 3) if r.bo_p else None, _r(r.upside) if r.upside else None]
                for r in df.itertuples()]
        weeks.append({"week": wk, "ecr_date": ecr_date, "rows": rows})
        prev = df.set_index("gsis_id")["value"]
        heads.update({i: h for i, h in zip(df["gsis_id"], df["headshot"]) if isinstance(h, str) and h})
    return {
        "season": season, "current": current, "tiers": TIERS,
        "settings": {"scale": val.SCALE, "replacement": val.REPLACEMENT_RANK, "end_week": val.FANTASY_END,
                     "transfer": val.TRANSFER},
        # injury: the status (Questionable, Out, IR...), injury_part: what's hurt,
        # boost: rest-of-season points he picks up from injured teammates,
        # breakout: the Breakout Board's chance he breaks out, upside: value he'd gain if he does
        "cols": ["id", "name", "pos", "team", "value", "trend", "tier", "ppg", "games", "ecr", "injury",
                 "market", "edge", "ros", "proj", "opp", "avail", "injury_part", "boost", "breakout", "upside"],
        "weeks": weeks,
        # player id -> headshot URL, once per player rather than in every week's rows
        "headshots": {i: heads[i] for i in sorted(heads)},
    }
