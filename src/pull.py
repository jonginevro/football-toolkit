"""Download the data the live site is serving into docs/data.

    python -m src.pull

The data isn't kept in git. CI runs this before every build so a tool whose
source is down keeps its last good file, and it's the quick way to get data
for working on the pages locally without running the full export.
"""
from __future__ import annotations

import json
import sys

import requests

from . import config

SITE = "https://footballtoolkit.com/data/"
FILES = ["meta.json", "board.json", "vegas.json", "weather.json", "trade.json",
         "upsets.json", "survivor.json", "confidence.json"]


def _reject(c):
    raise ValueError(f"{c} isn't valid JSON")


def fetch(name: str) -> bytes | None:
    try:
        r = requests.get(SITE + name, timeout=30, headers={"Cache-Control": "no-cache"})
        r.raise_for_status()
        json.loads(r.content, parse_constant=_reject)  # only keep files a browser can parse
        return r.content
    except Exception as e:  # one missing file shouldn't stop the rest
        print(f"{name}: skipped ({e})")
        return None


def main() -> int:
    got = 0
    names = list(FILES)
    meta = fetch("meta.json")
    if meta:
        names += [f"history/{s}.json" for s in json.loads(meta).get("history_seasons", [])]
    for name in names:
        body = meta if name == "meta.json" else fetch(name)
        if body is None:
            continue
        path = config.SITE_DATA_DIR / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        got += 1
    print(f"pulled {got}/{len(names)} files into {config.SITE_DATA_DIR}")
    return 0 if got else 1


if __name__ == "__main__":
    sys.exit(main())
