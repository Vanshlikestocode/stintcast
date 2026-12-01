# Stintcast design

Process: `~/.claude/design-ops/DESIGN_RULEBOOK.md` (Gates 1–4); skill `product-art-direction`.
Assumptions are marked (A).

## Brief: the 10 questions

1. **What is it?** A race strategy engine. It simulates thousands of ways the rest of a race can go,
   shows how likely each outcome is, and explains which events would change it.
2. **Who uses it?** Fans following a race on a second screen, often on a phone at night. F1 writers
   and creators working at a desk who need numbers they can defend. Sim-racing league strategists.
   Junior and club racing teams on a pit wall, outdoors in daylight, on a laptop (A).
3. **Industry?** Motorsport analytics. That world trusts timing screens, lap charts, tyre-compound
   colour codes and flag signals. It distrusts flashy broadcast graphics that turn out wrong.
4. **Personality?** Precise, calm under pressure, honest about uncertainty. It must **not** feel like
   a TV broadcast package, a betting app, or a crypto dashboard.
5. **Colour system?** "Pit board" (1 Dec 2026, chosen by the user from three motorsport directions,
   replacing the earlier paper and "Floodlit" versions, which read as generic).
   - Taken from motorsport's own signage: hi-vis yellow pit boards and marshal panels, black timing
     screens, and the warm paper of race-control documents.
   - Three scopes share one set of tokens: the page is paper and ink, `.panel` is a black timing
     screen with hi-vis marking what to look at, and `.pitboard` is a solid hi-vis block.
   - Yellow on a timing screen also means what a yellow flag means: the safety-car hatch is yellow.
     Persimmon is the alert colour. Tyre compound colours only ever mean tyres.
6. **Typography?** Archivo, a grotesque with a width axis. Wide and bold for titles, normal for
   UI, condensed for dense timing tables, tabular figures everywhere numbers sit in columns.
   One family, three widths: the motorsport timing-sheet register without a second font.
7. **References?**
   - Hand-kept paper lap charts by club lap scorers: positions per lap, pencil lines, annotations.
     We take the core chart and the "annotated by hand" event marks.
   - FIA timing sheets and classification PDFs: density, ruled tables, tabular numbers.
   - Engineering graph paper and Rotring technical drawing: grid, line weights, restraint.
   - Weather radar stipple: how rain risk can be drawn as texture, not colour.
   - FiveThirtyEight-style probability fan charts: how to show a future with honest uncertainty.
8. **Components?**
   - The core views: the fan lap chart (signature), running order with probabilities, and a lap
     scrubber with an event track.
   - Explanation views: "what would change this race" swings, storylines, and pit-option small
     multiples.
   - Trust and supporting pieces: a scorecard with calibration charts, tyre chips, flag and event
     badges, and a race picker.
   - States: empty, loading, error, live, and replay.
9. **How is information organised?**
   - Race explorer: time runs left to right (laps). The present is a vertical cursor, the past is
     solid ink, the future is probability.
   - The running order is the index; selecting a driver focuses every panel on them.
   - The scorecard is a separate reading page.
10. **What makes it different?** It shows the future of a race as a printed lap chart that fans out
    into probability, annotated with the events that cause the fans. Every number links to how well
    it has done before.

## Mode per surface

| Surface | Mode | Why |
|---|---|---|
| Landing | Persuade | The product working is the argument: a real race replays in the first viewport |
| Race explorer | Operate (with an Experience moment: scrubbing time) | Scan, compare, decide, during a live race |
| Scorecard | Read | Trust is earned by reading the evidence |

## Directions considered

| | Direction | Verdict |
|---|---|---|
| A | **Lap chart on engineering paper.** Graphite on cool paper, tyre colours as the only saturated data, pattern-coded events. Signature: the fan lap chart. | **Chosen.** It comes from the sport's own artifacts, reads in sunlight on a pit wall, and is unlike every dark F1 dashboard. |
| B | Pit-wall night mode: carbon black, timing-screen yellow and purple, glowing traces. | Rejected as the default. It is the reflex look of fan F1 tools and close to "neon on near-black". It may come back later as a night variant built from the same tokens. |
| C | Broadcast package: condensed italic caps, angled panels, team colours everywhere. | Rejected. It imitates TV graphics (trademark and look-alike risk), shouts, and turns 20 team colours into spaghetti. |

## Signature

**The fan lap chart.** Positions (y, 1 at top) by lap (x).
- Past laps are solid graphite lines, thin for the field and heavier for the selected drivers.
- At the current lap, each selected driver's line opens into a fan: 50% and 90% bands of their
  simulated position for every future lap.
- Safety-car hatching and pit-stop ticks are drawn on the chart where they happen, the way a scorer
  annotates paper.
- Scrubbing the lap cursor replays the race: the fan collapses into the real line as the future
  becomes the past.

This is the only bold element. Everything else is quiet tables and rules.

## Screens

**Landing (Persuade)**
```
[wordmark]                                   Explorer  Scorecard  How it works
------------------------------------------------------------------------------
Every way this race                    | FAN LAP CHART: a real race replaying,
could still go.                        | the cursor moving, fans collapsing
                                       |
One line on what it does.              | lap 34/58  SC 18% next 10 laps
[Open the explorer]  [See the scorecard]
------------------------------------------------------------------------------
Proof: calibration chart + 3 numbers from the backtest (n races, Brier vs baselines)
How it works: mechanism strip (data -> models -> 10,000 futures -> explanations), drawn as a diagram
What it answers: three real examples from past races (swing, storyline, pit call)
```
First the replaying chart, then the claim, then the proof. No feature cards.

**Race explorer (Operate)**
```
[race picker]  [live/replay]          lap scrubber with event track  ▮▮▮░░ SC ░ rain
---------------------------------------------------------------------------------
Running order (index)    | FAN LAP CHART                       | Selected driver
pos drv tyre win pod pts |                                     | what would change it
 1  NOR  M●  41  78  99  |                                     |  - SC next 10 laps
 2  VER  H○  33  71  98  |                                     |  - rain
 ...                     |                                     | storylines (top 4)
                         |                                     | pit options: now / +2 / +5
```
Seen first: the order and probabilities. Second: the chart. Third: explanations for the selected
driver. Dense, left-aligned, tabular figures. On mobile the order comes first, the chart full width
below it, and explanations in a bottom sheet.

**Scorecard (Read):** the claim, calibration curves (engine vs history baseline), a
Brier/log-loss table by checkpoint, the biggest misses with an honest commentary on each, and the
method and data credits.

## Tokens

Source: motorsport signage (pit boards, timing screens, race-control paper). A 2026 trend check
(warm off-whites, acid yellow-green accents, high-contrast blocks) agreed with it. All pairs were
checked with `intelligent-design-system/scripts/contrast.py`; tokens live in `web/src/app/globals.css`.

| Role | Page (paper) | `.panel` (timing screen) | `.pitboard` (hi-vis) |
|---|---|---|---|
| ink (background) | #F2EFE6 | #0B0B0B | #E9F056 |
| surface / raised | #E9E5DA / #DFDACD | #141414 / #1E1E1E | #DDE44C / #D2D943 |
| line (decorative) | #CFC9B8 | #2A2A2A | #C9CF48 |
| edge (controls, 3:1) | #8C877A (3.1) | #6E6C66 (3.5) | #0B0B0B (11.7) |
| fg | #0B0B0B (17.1) | #F2EFE6 (16.0) | #0B0B0B (16.0) |
| muted | #4A4944 (7.9) | #B5B2A8 (8.7) | #3A3C10 (9.3) |
| faint | #66645D (5.2) | #8D8A80 (5.3) | #4F5216 (6.7) |
| flood (look here, CTA) | #0B0B0B | #E9F056 (15.0) | #0B0B0B |
| alert | #C2410C (4.5) | #FF5C34 (6.0) | #0B0B0B |

Tyres: soft #EE5468, medium #F2C94C, hard #E9E6F2, intermediate #3DBE6E, wet #4C9BF0, always on a
timing screen. Events are patterns (hatch, dash). No gradients except the probability fan, whose
opacity encodes probability. No glows, spotlights or glass.

## Motion

Filled by `advanced-motion-design`. One signature moment: the fan collapsing as the cursor moves.
