# Abu Dhabi 2026 race weekend runbook (round 23, Yas Marina, 58 laps)

Times: qualifying Sat 5 Dec 14:00 UTC (19:30 IST); race Sun 6 Dec 13:00 UTC (18:30 IST).
All commands run from the project root with `PYTHONPATH=engine`. Every publish goes through the gate:
`pytest`, `ruff`, `npm run build`, e2e on `next start -p 3101`, then push to main (Vercel deploys every push;
no CLI deploys), then e2e once against https://stintcast.vercel.app.

## Already published (1 Dec)
- Pre-qualifying forecast: `/next` (form from earlier rounds, 20,000 simulated races).
  Regenerate if inputs change:
  `.venv/bin/python -m stintcast.forecast upcoming --entry 2026-22 --circuit yas_marina --laps 58 --date 2026-12-06 --name "Abu Dhabi Grand Prix" --n 20000`

## Friday 4 Dec: test the free live feed during a practice session
1. Start 3 minutes before the session:
   `.venv/bin/python -m fastf1.livetiming save ~/Library/Caches/stintcast/live/fp1.txt --no-auth --timeout 120`
2. After the session, check what arrived: lap times (`TimingData`), tyres (`TimingAppData`),
   flags (`TrackStatus`), lap count. FastF1's docs say "Data may be incomplete" without signing in.
3. Decision: if lap times, positions and track status are all present, build a small reader that tails the
   file every 60 s and writes a live frame for the explorer on Sunday. If not, Sunday uses the post-race
   path below. Either way the pre-race and post-qualifying forecasts are the published predictions.

## Saturday 5 Dec, a few hours after qualifying: forecast with the real grid
Jolpica publishes qualifying a few hours after the session (check: `https://api.jolpi.ca/ergast/f1/2026/23/qualifying.json`).
`.venv/bin/python -m stintcast.forecast upcoming --entry 2026-22 --circuit yas_marina --laps 58 --date 2026-12-06 --name "Abu Dhabi Grand Prix" --grid-round 23 --n 20000`
Grid penalties are not applied by `--grid-round`; if the official grid differs, pass `--grid grid.json`
(`{"driver_id": position}`). Commit `web/public/upcoming.json`, run the gate, deploy.

## Sunday 6 Dec, after the race: score the forecast, publish the replay
1. When OpenF1 and Jolpica have the race (usually within a few hours):
   `.venv/bin/python -m stintcast.fetch --phase openf1` and `--phase core`.
2. Replay: `.venv/bin/python -m stintcast.replay 2026 23 --every 1 --n 2000`.
3. Record how the published forecasts did (before and after qualifying): winner's forecast chance,
   rank of the winner in our list, Brier for win/podium/points. Add it to `/next` and the README, whatever
   it shows.
4. Rerun the backtest so the scorecard includes the race: `rm ~/Library/Caches/stintcast/facts.pkl && .venv/bin/python -m stintcast.backtest --n 2000`.
   Then refresh the qualifying scorecard and the 2027 projections with the new form (round 1 is now next):
   `.venv/bin/python -m stintcast.forecast quali-backtest` and
   `.venv/bin/python -m stintcast.forecast season --calendar engine/calendars/2027.json --ahead-of-first 0`.
5. Gate, deploy, e2e against the live site, push to GitHub (no AI co-author lines).
