# Stintcast

**[Try it live](https://stintcast.vercel.app)**: no sign-up needed.

[![Stintcast home page](docs/images/home.jpg)](https://stintcast.vercel.app)

![Stintcast in use](docs/images/in-use.jpg)

**Every way a Formula 1 race could still go: and how much to trust each number.**

Live: https://stintcast.vercel.app. Next race: https://stintcast.vercel.app/next. Accuracy: https://stintcast.vercel.app/scorecard.
Your own race: https://stintcast.vercel.app/teams.

On any lap, Stintcast plays the rest of the race out thousands of times: pit stops by every car,
safety cars and virtual safety cars, crashes (which can bring out a safety car), mechanical failures,
rain, tyre wear, fuel burn and traffic. From those futures it shows each driver's chance to win, reach the
podium or score points, the events that would swing those chances, the most common storylines, and
what-if answers (a safety car now, rain arriving, pit now or later) computed in your browser.

It also forecasts the next race before it starts: who takes pole, who reaches Q3, who goes out in Q1, and
who wins, from recent form before qualifying, then with the real grid after it. Change any driver's pace and
the qualifying order is re-simulated in the browser. Every round of the 2027 calendar can be looked up the
same way, as a projection from today's form.

**Race night for leagues** (`/league`): import a sim-racing league's results CSV and get a 1920x1080
transparent stream overlay (`/overlay`), a Discord card image (`/api/card`) and the next race's chances, fitted
to that league's own drivers, retirements and cautions, with a check against its own past races. On the demo
league (the 2026 F1 season as a league file, 19 scored races) winner error is 0.0356 against 0.0386 for past
win rates; podium is level (0.0808 vs 0.0804). Columns are matched by name, because no league tool publishes
its export format. The live overlay re-reads a published timing sheet and is a simulation with the league's
rates: in-race chances are only calibrated for the F1 replays.

**Bring your race** (`/teams`): drop in a timing CSV from any series (sim-racing leagues, club and
endurance racing) and get the same chances and what-ifs. The file is read and simulated in your browser;
nothing is uploaded.

## Why this exists

Teams run these simulations privately during every race. Fans, writers and smaller racing teams get a
single opaque number on a broadcast graphic, or hobby simulators that never show whether their
probabilities are right. Stintcast's core rule is that every number is checked: each race is replayed using
only what was known at that moment and only earlier races to learn from, and the results, including the
losses, are published.

## How accurate it is

Brier score (lower is better), 83 races from 2023–2026 after a 10-race warm-up, every forecaster scored on
the same races, learning from every race since 2019. "History" is a strong baseline: how often the car in that position at that stage
historically won / reached the podium / scored.

| Stage | Forecast | Stintcast | Simulation alone | History | Order holds | vs history |
|---|---|---|---|---|---|---|
| Grid | Winner | 0.0278 | 0.0329 | 0.0300 | 0.0411 | 7% better |
| Grid | Podium | 0.0659 | 0.0726 | 0.0682 | 0.1009 | 3% better |
| ¼ distance | Winner | 0.0243 | 0.0296 | 0.0285 | 0.0387 | 15% better |
| ½ distance | Winner | 0.0156 | 0.0242 | 0.0222 | 0.0270 | 30% better |
| ½ distance | Points | 0.0883 | 0.0975 | 0.1041 | 0.1420 | 15% better |
| ¾ distance | Winner | 0.0096 | 0.0156 | 0.0153 | 0.0176 | 37% better |

The published chance is a logistic combination of the simulation and the history baseline, fitted only on
earlier races, plus a 15% share of the simulation's own number. The simulation alone loses to history on the winner; combined, they beat it everywhere.
Full tables, calibration curves and the biggest misses are on the scorecard page.

**Before the race** (71 races, 2024–2026): forecasts from recent form beat a "recent results" rival
(wins/podiums/points in the last five races) on winner (0.0383 vs 0.0436), podium and points; with the
real grid the winner error drops to 0.0340. The pre-qualifying favourite won 39% of those races.

**Qualifying** (71 races, 2024–2026, scored against the starting grid, pit-lane starts left out): lower error
than "the last five grids" on pole (0.0389 vs 0.0423), reaching Q3 (0.1524 vs 0.1558) and going out in Q1
(0.1465 vs 0.1534). The favourite took pole 37% of the time. On 2024–25 alone the Q3 and Q1 margins are
about even; the gain comes mostly from 2026.

Learning from 2019–22 as well (the Abu Dhabi forecast now learns from 174 races instead of 137) barely moved any score: every stage kept its
lead over history within a few points. The engine already had enough history; the extra seasons mostly
sharpen circuit rates (Yas Marina is now learned from 7 races instead of 4).

**Further ahead**: forecasting past races from form 8 or 16 races old showed each driver's pace must be
spread 0.15 s wider per race of distance (tuned on 2023–25; held-out 2026 is flat between 0.10 and 0.15).
The 2027 projections use that.

## Abu Dhabi 2026: the published forecast, scored

Published on 1 December and not touched since (`web/public/forecasts/2026-23.json`; commit 047c591). It missed.
Verstappen won, the fourth pick at 11%; the favourite, Antonelli at 28%, finished third. A rival that just counts each
driver's last five races did better on the win (0.0427 vs 0.0259) and podium (0.0665 vs 0.0430); the forecast did better
on points (0.0886 vs 0.1052), pole (0.0454 vs 0.0517), Q3 (0.0601 vs 0.0703) and Q1 (0.0354 vs 0.0798). It named 9 of the 10 cars in
Q3 and all 6 out in Q1. The planned update after qualifying was not published.

The live engine did worse: with a quarter of the race left it gave Verstappen less than 0.1%. That was a fault, not just
luck. Drivers given under 0.2% should have won about 0.4 times over the 83 scored races and four stages, and won 8.
The simulation itself had said 4%. Combining it with history added their log-odds, and since both mostly see the same
running order, that counted the same evidence twice. Fixed on 7 December by keeping a 15% share of the simulation's own
number (chosen on 2023-24, checked on 2025-26). Drivers under 0.2% now should have won 1.0 times and won 2; under 1%,
4.7 and 8. The Brier scores barely moved. Verstappen's chance at that point is now 0.6%: still a big miss.

## How it works

`engine/stintcast/` (Python, numpy/scipy/pandas):

| Module | What it does |
|---|---|
| `fetch.py` | Polite, resumable download of race history from Jolpica (Ergast successor) and OpenF1 (~70 MB, no telemetry) |
| `data.py` | Lap-by-lap race tables: positions from timing-line timestamps, tyres, pit stops, SC/VSC/red flag windows (race control corroborated by lap times), dirty-air flags |
| `fit.py` | Learns every parameter from earlier races only: pit loss, safety-car/crash/failure rates (shrunk toward global rates), tyre wear (ridge regression with physical constraints), rival pit behaviour (logistic), overtaking difficulty, rain onset, recent form; Bayesian pace estimate per driver from free-air laps measured against the field |
| `sim.py` | Vectorised Monte Carlo: 10,000 complete futures from any lap in ~2 s |
| `explain.py` | Event swings, storylines, pit-call comparisons |
| `backtest.py` / `tune.py` | Time-honest evaluation; hyperparameters tuned on 2023–24 and checked on held-out 2025–26 |
| `forecast.py` | Pre-race forecasts: qualifying knockout and race, before / after qualifying, a whole future season (`season`), and their backtests |
| `sample.py` | The sample timing CSV and circuit-neutral defaults for "Bring your race" |
| `replay.py` | Lap-by-lap forecast frames for the web app |

`web/` (Next.js 16, Tailwind 4, Apache ECharts): the explorer with the fan lap chart, the scorecard and the
next-race page with the qualifying board, the 2027 season, and Bring your race. `web/src/lib/sim.ts` and
`quali.ts` are browser ports of the race and qualifying simulators, checked against the Python engine by
parity tests; `byor.ts` estimates pace, tyre age, gaps and pit loss from an uploaded timing file.

## Run it

```bash
python -m venv .venv && .venv/bin/pip install numpy scipy pandas requests pytest ruff playwright
PYTHONPATH=engine .venv/bin/python -m stintcast.fetch --phase all        # ~70 MB cache, hours (rate-limited)
PYTHONPATH=engine .venv/bin/python -m stintcast.backtest --n 2000         # writes the scorecard
PYTHONPATH=engine .venv/bin/python -m stintcast.replay 2026 22            # one race replay
PYTHONPATH=engine .venv/bin/python -m stintcast.forecast quali-backtest   # qualifying scorecard
PYTHONPATH=engine .venv/bin/python -m stintcast.forecast season --calendar engine/calendars/2027.json --ahead-of-first 1
cd web && npm install && npm run dev
```

Checks: `pytest`, `ruff check engine tests`, `node --experimental-strip-types web/src/lib/{sim,quali,byor,league,card}.test.ts`,
`npm run build`, and `python tests/e2e/journey.py --web http://localhost:3101` against `next start -p 3101`.

## Data and limits

Timing data from [Jolpica](https://github.com/jolpica/jolpica-f1) and [OpenF1](https://openf1.org), used for
non-commercial analysis. Not affiliated with Formula 1, the FIA or any team. Limits: no car telemetry;
live OpenF1 data is a paid tier, so race-day updates come from free recordings or shortly after the session;
the history baseline is hard to beat early in a race and the pre-race forecast is still a coin toss among
the top four or five cars. The 2027 projections use today's line-up and form, so winter driver moves and
car changes are not in them. Bring your race uses Formula 1 averages for safety cars, crashes and rain until a
series has its own history.

## Licence

MIT
