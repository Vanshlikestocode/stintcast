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
5. **Colour system?**
   - Base: cool engineering paper and graphite ink (a strategist's printed lap chart, not a
     dark "gamer" dashboard).
   - Data colours come from the sport's own code: tyre compounds (soft red, medium yellow, hard
     white, intermediate green, wet blue), used only for tyres.
   - Events are drawn as patterns, not colours: a safety car is a hatched band, a VSC a dashed band,
     rain a stipple, a red flag a solid red rule.
   - One highlighter yellow marks the driver you're following, like a marker on a printed chart.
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

Source: the sport's own artifacts (graph paper, graphite, tyre-compound code), not a UI kit, and
different from every other factory palette. All pairs were checked with
`intelligent-design-system/scripts/contrast.py`.

| Role | Hex | Use | Contrast |
|---|---|---|---|
| paper | #EEF0EB | page background (cool engineering paper) | — |
| sheet | #F8F9F6 | panels, tables | — |
| rule | #C9CEC6 | graph grid and hairlines (decorative only) | exempt |
| edge | #7C857F | control borders, chart axes | 3.32 on paper (UI) |
| ink | #15191C | text, past race lines, primary buttons (ink fill, sheet text) | 15.4 on paper |
| graphite | #4A5359 | secondary text | 6.85 on paper |
| pencil | #5F686E | tertiary text, captions | 4.96 on paper, 5.38 on sheet |
| highlighter | #F2E35E | the followed driver's band and row; ink text on it | 13.4 (ink on it) |
| soft | #B81D33 | soft tyre, red flag rule | 6.09 on sheet |
| medium | #A87E00 (text #7A5B00) | medium tyre | 3.52 as UI, 5.98 as text |
| hard | sheet fill + ink ring | hard tyre (white in the sport) | ring 15.4 |
| inter | #1E7A3C | intermediate tyre | 5.09 |
| wet | #1A5FB4 | wet tyre, rain stipple | 5.95 |
| focus | ink, 2 px | focus ring | 15.4 |

Rules: compound colours only ever mean tyres. Events are patterns (hatch, dash, stipple). No
gradients except the probability fan, whose opacity encodes probability. Radii: 2 px chips,
4 px inputs, 6 px panels; flat, with no shadows. Ruled tables, not cards.

## Motion

Filled by `advanced-motion-design`. One signature moment: the fan collapsing as the cursor moves.
