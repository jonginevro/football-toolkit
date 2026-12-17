"""News: how likely each player is to play each of his remaining games, and the
speculative buzz around him, as known going into a week.

Availability comes from two sources:

* the league's official injury report (nflverse): game status set on Friday
  (Questionable / Doubtful / Out) and, earlier in the week, practice
  participation. It has history, so past weeks are rebuilt from what was
  reported then.
* Sleeper's live injury tag (Questionable, Out, IR, ...), which picks up news
  between reports. Live week only: Sleeper keeps no history.

A status becomes a chance of playing for the next game and the games after it,
so the size of the drop matches how serious the news is: a questionable tag
shaves a little, out costs a game, IR or a season-ending injury costs the rest
of the season. Players on reserve lists (roster status RES) are treated as IR.

Buzz is the speculative part: how many Sleeper managers added or dropped a
player in the last day. A backup added in thousands of leagues is being bought
on news (or rumor) before any official report; that moves him toward the lead
role and takes the same work from the starter ahead of him, capped, and only
in the live week (Sleeper keeps no history)."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..data import nflverse

# Chance of playing the next game, then each game after it (the last entry
# repeats). Season-ending injuries use SEASON_OVER.
CURVES = {
    "Questionable": [0.78, 0.97, 1.0],
    "Doubtful": [0.2, 0.85, 0.95, 1.0],
    "Out": [0.0, 0.65, 0.9, 1.0],
    "IR": [0.0, 0.0, 0.0, 0.0, 0.35, 0.6],
    "PUP": [0.0, 0.0, 0.0, 0.0, 0.35, 0.6],
    "Sus": [0.0, 1.0],
    "DNP": [0.7, 0.95, 1.0],       # practice only, no game status yet
    "Limited": [0.9, 1.0],
}
SEASON_OVER = [0.0]
# Injuries that turn an Out/IR into a multi-week or season-long absence.
LONG = ("achilles", "acl", "lisfranc", "fracture", "broken", "fibula", "tibia", "pectoral", "torn")
LONG_CURVE = [0.0, 0.0, 0.0, 0.15, 0.3]
SLEEPER_STATUS = {"Questionable": "Questionable", "Doubtful": "Doubtful", "Out": "Out", "IR": "IR",
                  "PUP": "PUP", "Sus": "Sus", "NA": "Out", "DNR": "Out", "COV": "Out"}
SEVERITY = {s: i for i, s in enumerate(["Limited", "Questionable", "DNP", "Doubtful", "Out", "Sus", "PUP", "IR"])}

BUZZ_MAX = 0.35   # the most-added player moves this share of the way to his team's lead role
BUZZ_DROP = 0.1   # the most-dropped player loses this share of his rate
BUZZ_LEAD_MAX = 0.25 # the most a starter can lose to his backups' buzz


def _practice(v) -> str | None:
    v = str(v or "")
    if v.startswith("Did Not"):
        return "DNP"
    if v.startswith("Limited"):
        return "Limited"
    return None


def report(season: int, week: int) -> pd.DataFrame:
    """gsis_id -> official status and injury for `week` (game status if set,
    else practice participation)."""
    inj = nflverse.injuries(season)
    inj = inj[inj["week"] == week].copy()
    if inj.empty:
        return pd.DataFrame(columns=["status", "injury"])
    inj["status"] = inj["report_status"].where(inj["report_status"].isin(CURVES),
                                               inj["practice_status"].map(_practice))
    inj["injury"] = inj["report_primary_injury"].fillna(inj["practice_primary_injury"])
    # a veteran's rest day isn't news
    rest = inj["report_status"].isna() & inj["injury"].fillna("").str.contains("Not injury related", case=False)
    inj.loc[rest, "status"] = None
    inj = inj.dropna(subset=["status", "gsis_id"]).drop_duplicates("gsis_id", keep="last")
    return inj.set_index("gsis_id")[["status", "injury"]]


def statuses(prod: pd.DataFrame, season: int, week: int, live: bool,
             sleeper: pd.DataFrame | None = None) -> pd.DataFrame:
    """One row per player in `prod`: status, injury, and where it came from.
    Takes the more serious of the official report and (live) Sleeper's tag."""
    rep = report(season, week)
    out = pd.DataFrame(index=prod.index)
    out["status"] = prod["gsis_id"].map(rep["status"]) if len(rep) else None
    out["injury"] = prod["gsis_id"].map(rep["injury"]) if len(rep) else None
    out.loc[prod["status"].eq("RES") & out["status"].isna(), "status"] = "IR"
    if live and sleeper is not None and len(sleeper):
        s = sleeper.drop_duplicates("sleeper_id").set_index("sleeper_id")
        tag = prod["sleeper_id"].map(s["injury_status"].map(SLEEPER_STATUS))
        part = prod["sleeper_id"].map(s["injury_body_part"]) if "injury_body_part" in s else None
        sev = lambda v: SEVERITY.get(v, -1) if isinstance(v, str) else -1
        worse = tag.map(sev) > out["status"].map(sev)
        out.loc[worse, "status"] = tag[worse]
        if part is not None:
            out.loc[worse & part.notna(), "injury"] = part[worse & part.notna()]
    return out


def curve(status, injury, n: int, missed: int = 0) -> np.ndarray:
    """Chance of playing each of the next `n` games. `missed`: his team's games
    since he last played; a player already weeks into an IR stint is that much
    closer to coming back."""
    if not isinstance(status, str) or status not in CURVES:
        return np.ones(n)
    c = CURVES[status]
    if status in ("Out", "Doubtful", "IR", "PUP") and isinstance(injury, str) \
            and any(k in injury.lower() for k in LONG):
        c = LONG_CURVE if status != "IR" else SEASON_OVER
    if status in ("IR", "PUP") and c is not SEASON_OVER:
        c = c[min(max(int(missed), 0), len(c) - 1):]
    c = np.asarray(c, dtype=float)
    return np.concatenate([c, np.repeat(c[-1], max(n - len(c), 0))])[:n]


def buzz(prod: pd.DataFrame, adds: pd.Series, drops: pd.Series) -> pd.Series:
    """A player's per-game rate after the last day's Sleeper adds and drops.

    Heavy adds on a player mean the crowd is betting on a bigger role, usually
    because of news about the player ahead of him. So adds move his rate part of
    the way toward the best rate at his position on his team: up to BUZZ_MAX of
    the gap for the most-added player, square-rooted so the top few don't take
    it all. That work comes from somewhere: the team's lead player at the
    position gives up what his backups gain (negative buzz), up to
    BUZZ_LEAD_MAX of his rate. Drops shave up to BUZZ_DROP off. None of it is an
    official report; that's the point, markets move on rumors."""
    a = prod["sleeper_id"].map(adds).fillna(0).astype(float)
    d = prod["sleeper_id"].map(drops).fillna(0).astype(float)
    top = max(a.max(), d.max(), 1.0)
    key = [prod["team"], prod["position"]]
    lead = prod.groupby(key)["rate"].transform("max")
    is_lead = prod["rate"] >= lead
    up = (BUZZ_MAX * np.sqrt(a / top) * (lead - prod["rate"]).clip(lower=0)).where(~is_lead, 0.0)
    lost = up.groupby(key).transform("sum")
    down = np.minimum(lost, BUZZ_LEAD_MAX * prod["rate"]).where(is_lead, 0.0)
    return (prod["rate"] + up - down) * (1 - BUZZ_DROP * np.sqrt(d / top))
