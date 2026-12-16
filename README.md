# Football Toolkit

A static site with a handful of football tools. In season the data rebuilds every 20 minutes while games are on and every 3 hours otherwise; daily in the offseason.

The Trade Market is the centerpiece: every player priced like a stock. The tools are grouped into three categories.

**Fantasy**
- Trade Market: weekly redraft trade values (12-team, 1QB, PPR) as a sortable market with season charts, highs, lows
  and week-over-week change, a page per player (`trade/?p=<gsis id>`), and the classic tiered chart one click away
- Breakout Board: players most likely to jump to a startable level the rest of the season, weighted toward cheap ones

**Pools**
- Survivor Helper: mark the teams you've used and it plans the next few weeks of picks
- Upset Watch: three long-shot underdogs a week with the most situational factors in their favor

**Research**
- Vegas Rankings: implied team totals from the spread and over/under, and each player's PPR/g scaled by them
- Weather Report: game-time forecasts for outdoor stadiums and what the conditions usually mean

## Running The App

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m src.export               # rebuild everything into docs/data
.venv/bin/python -m src.export --tools-only  # skip the breakout model (faster)
python3 -m http.server -d docs 8000
```

Or, to work on the pages without rebuilding, grab what the live site is serving:

```bash
.venv/bin/python -m src.pull
```

## Deploying

`.github/workflows/site.yml` rebuilds the data and deploys `docs/` to GitHub Pages in one run, on every push to
`main` and on a schedule. The data isn't committed: each run starts from the live site's files, so a tool whose
source is down keeps its last good file.

## Data

- [nflverse](https://github.com/nflverse/nflverse-data)
- [nfldata](https://github.com/nflverse/nfldata)
- [DynastyProcess](https://github.com/dynastyprocess/data)
- [Sleeper](https://docs.sleeper.com)
- [ESPN](https://fantasy.espn.com)
- [Open-Meteo](https://open-meteo.com)
