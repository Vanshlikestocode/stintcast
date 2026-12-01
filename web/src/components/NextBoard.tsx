"use client";

import { AnimatePresence, motion } from "motion/react";
import { useDeferredValue, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { pct, teamName } from "@/lib/replay";
import { aheadOf, simulateQuali, sumTo } from "@/lib/quali";
import { Icon } from "./icons";
import type { Upcoming } from "./Upcoming";
import { FluidTabs } from "./watermelon/fluid-tabs";

const spring = { type: "spring", stiffness: 260, damping: 30 } as const;
const ZONE = { q3: "bg-flood", q2: "bg-muted", q1: "bg-edge" };
const team = teamName;

/** Next-race board: qualifying knockout and race chances, both explorable. */
export function NextBoard({ data }: { data: Upcoming }) {
  const hasQuali = data.drivers.every((d) => d.quali);
  const [view, setView] = useState(hasQuali ? "quali" : "race");
  return (
    <div>
      {hasQuali && (
        <FluidTabs
          label="Session"
          value={view}
          onChange={setView}
          className="w-fit"
          tabs={[
            {
              id: "quali",
              label: "Qualifying",
              icon: <Icon name="timer" className="h-4 w-4" />,
            },
            {
              id: "race",
              label: "Race",
              icon: <Icon name="flag" className="h-4 w-4" />,
            },
          ]}
        />
      )}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={view}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.25 }}
          className="mt-6"
        >
          {view === "quali" ? (
            <QualiBoard data={data} />
          ) : (
            <RaceBoard data={data} />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function QualiBoard({ data }: { data: Upcoming }) {
  const D = data.drivers.length;
  const Q2 = data.q2Size ?? 15;
  const form = data.drivers.map((d) => d.form);
  const formSd = data.drivers.map((d) => d.quali!.formSd);
  const [boost, setBoost] = useState<number[]>(() => new Array(D).fill(0));
  const [focus, setFocus] = useState(0);
  const [rival, setRival] = useState(1);
  const live = useDeferredValue(boost); // the slider stays smooth while the field is re-simulated
  const tweaked = live.some((b) => b !== 0);
  const sim = useMemo(
    () =>
      simulateQuali(
        form.map((f, i) => f - live[i]),
        formSd,
        data.qualiLuck ?? 0.3,
        tweaked ? 8000 : 6000,
        3,
      ),
    [live], // eslint-disable-line react-hooks/exhaustive-deps -- form and spread are fixed for this page
  );
  // published 20k-race numbers until someone changes a driver's pace
  const probs = tweaked ? sim.probs : data.drivers.map((d) => d.quali!.probs);
  const rows = probs
    .map((p, i) => ({
      i,
      p,
      exp: p.reduce((a, x, k) => a + x * (k + 1), 0),
      q3: sumTo(p, 0, 10),
      q2: sumTo(p, 10, Q2),
      q1: sumTo(p, Q2, D),
    }))
    .sort((a, b) => a.exp - b.exp);
  const byIndex = Object.fromEntries(rows.map((r) => [r.i, r]));
  const f = byIndex[focus];
  const pole = rows.reduce((a, b) => (b.p[0] > a.p[0] ? b : a));
  const bubble = rows.reduce((a, b) =>
    Math.abs(b.q3 - 0.5) < Math.abs(a.q3 - 0.5) ? b : a,
  );
  const safe = rows.filter((r) => r.q3 > 0.9).length;
  const code = (i: number) => data.drivers[i].code;
  const vs = rival === focus ? (focus === 0 ? 1 : 0) : rival;
  const h2h = aheadOf(sim, focus, vs);
  const maxP = Math.max(...f.p);
  const likely = f.p.indexOf(maxP) + 1;

  // the driver's detail: a side panel on wide screens, opened under the tapped row on narrower ones
  const panel = (at: string) => (
    <>
      <div className="flex items-baseline gap-3">
        <h3 className="w-wide text-3xl font-black">{code(focus)}</h3>
        <span className="text-sm text-muted">
          {team(data.drivers[focus].team)}
        </span>
      </div>
      <p className="mt-1 text-sm text-muted">
        Most likely P{likely} ({pct(maxP)}). Reaches Q3 {pct(f.q3)}, out in Q1{" "}
        {pct(f.q1)}.
      </p>

      <figure
        className="mt-4"
        aria-label={`Chance of each qualifying position for ${code(focus)}`}
      >
        <div className="flex h-36 items-end gap-[3px]" aria-hidden>
          {f.p.map((x, k) => (
            <motion.span
              key={k}
              className={cn(
                "flex-1 rounded-t-[2px]",
                k < 10 ? ZONE.q3 : k < Q2 ? ZONE.q2 : ZONE.q1,
              )}
              animate={{
                height: `${Math.max(1.5, (x / maxP) * 100)}%`,
                opacity: x < 0.005 ? 0.35 : 1,
              }}
              transition={spring}
            />
          ))}
        </div>
        <div
          className="w-cond mt-1 flex justify-between text-xs text-faint"
          aria-hidden
        >
          <span>P1</span>
          <span>P10</span>
          <span>P{Q2}</span>
          <span>P{D}</span>
        </div>
      </figure>

      <label htmlFor={`pace-${at}`} className="mt-6 block font-semibold">
        What if {code(focus)} finds more pace?
      </label>
      <p className="text-sm text-muted">
        Per lap, against the rest of the field. Everyone else re-sorts around
        it.
      </p>
      <input
        id={`pace-${at}`}
        type="range"
        min={-0.5}
        max={0.5}
        step={0.05}
        value={boost[focus]}
        onChange={(e) => {
          const v = Number(e.target.value);
          setBoost((b) => b.map((x, i) => (i === focus ? v : x)));
        }}
        aria-valuetext={
          boost[focus] === 0
            ? "no change"
            : `${Math.abs(boost[focus]).toFixed(2)} seconds ${boost[focus] > 0 ? "faster" : "slower"}`
        }
        className="mt-2 h-8 w-full cursor-pointer accent-[var(--color-flood)]"
      />
      <div className="flex justify-between text-xs text-faint" aria-hidden>
        <span>0.5 s slower</span>
        <span className="w-cond text-sm font-bold text-flood">
          {boost[focus] === 0
            ? "as forecast"
            : `${boost[focus] > 0 ? "−" : "+"}${Math.abs(boost[focus]).toFixed(2)} s`}
        </span>
        <span>0.5 s faster</span>
      </div>
      {tweaked && (
        <button
          onClick={() => setBoost(new Array(D).fill(0))}
          className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-flood hover:underline"
        >
          Reset every driver
        </button>
      )}

      <div className="mt-6 border-t border-line pt-5">
        <label htmlFor={`rival-${at}`} className="font-semibold">
          Head to head
        </label>
        <select
          id={`rival-${at}`}
          value={vs}
          onChange={(e) => setRival(Number(e.target.value))}
          className="mt-2 block min-h-11 w-full rounded-lg border border-line bg-ink px-3 text-fg"
        >
          {data.drivers.map(
            (d, i) =>
              i !== focus && (
                <option key={d.id} value={i}>
                  {d.code}, {team(d.team)}
                </option>
              ),
          )}
        </select>
        {
          <div className="mt-3">
            <div
              className="flex h-3 overflow-hidden rounded-full bg-line"
              aria-hidden
            >
              <motion.span
                className="bg-flood"
                animate={{ width: `${h2h * 100}%` }}
                transition={spring}
              />
            </div>
            <p className="mt-2 text-sm">
              <strong className="w-cond text-flood">{code(focus)}</strong>{" "}
              out-qualifies <strong className="w-cond">{code(vs)}</strong> in{" "}
              <strong>{pct(h2h)}</strong> of simulated sessions.
            </p>
          </div>
        }
      </div>
    </>
  );

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0">
        <dl className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3">
          {[
            { k: "Pole favourite", v: `${code(pole.i)} ${pct(pole.p[0])}` },
            { k: "On the Q3 bubble", v: `${code(bubble.i)} ${pct(bubble.q3)}` },
            {
              k: "Near-certain for Q3",
              v: `${safe} driver${safe === 1 ? "" : "s"}`,
            },
          ].map((x) => (
            <div
              key={x.k}
              className="flex flex-col-reverse bg-surface px-4 py-3"
            >
              <dt className="text-sm text-muted">{x.k}</dt>
              <dd className="w-cond text-2xl font-black tracking-wide">
                {x.v}
              </dd>
            </div>
          ))}
        </dl>

        <div className="panel mt-5 overflow-hidden">
          <div
            className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-3 py-2.5 text-sm text-muted"
            aria-hidden
          >
            <span className="inline-flex items-center gap-2">
              <span className={cn("h-2.5 w-5 rounded-sm", ZONE.q3)} /> Reaches
              Q3 (top 10)
            </span>
            <span className="inline-flex items-center gap-2">
              <span className={cn("h-2.5 w-5 rounded-sm", ZONE.q2)} /> Out in Q2
              (11 to {Q2})
            </span>
            <span className="inline-flex items-center gap-2">
              <span className={cn("h-2.5 w-5 rounded-sm", ZONE.q1)} /> Out in Q1
              ({Q2 + 1} to {D})
            </span>
          </div>

          <ol
            className="@container"
            aria-label="Qualifying forecast, most likely order. Select a driver to explore"
          >
            {rows.map((r, k) => (
              <motion.li
                key={r.i}
                layout="position"
                transition={spring}
                className={cn(
                  "border-b border-line/60 last:border-0",
                  (k === 10 || k === Q2) && "border-t-2 border-t-flood/70",
                )}
              >
                {(k === 10 || k === Q2) && (
                  <span className="block bg-ink/60 px-3 py-1 text-xs font-semibold text-flood">
                    {k === 10
                      ? "Q3 cut: the top 10 go through"
                      : `Q1 cut: the last ${D - Q2} are out`}
                  </span>
                )}
                <button
                  onClick={() => setFocus(r.i)}
                  aria-pressed={focus === r.i}
                  aria-label={`${code(r.i)}, expected P${r.exp.toFixed(1)}, pole ${pct(r.p[0])}, reaches Q3 ${pct(r.q3)}, out in Q1 ${pct(r.q1)}`}
                  className={cn(
                    "flex min-h-11 w-full items-center gap-3 px-3 text-left transition-colors hover:bg-raised/60",
                    focus === r.i && "bg-flood/[0.08]",
                  )}
                >
                  <span className="w-cond w-10 text-right font-black text-muted">
                    P{r.exp.toFixed(1)}
                  </span>
                  <span
                    className={cn(
                      "h-6 w-[3px] rounded-full",
                      focus === r.i ? "bg-flood" : "bg-line",
                    )}
                    aria-hidden
                  />
                  <span className="w-cond w-[6.25rem] shrink-0 font-bold tracking-wide">
                    {code(r.i)}
                    {live[r.i] !== 0 && (
                      <span className="ml-1.5 rounded bg-flood/15 px-1 text-xs font-semibold text-flood">
                        {live[r.i] > 0 ? "−" : "+"}
                        {Math.abs(live[r.i]).toFixed(2)}s
                      </span>
                    )}
                  </span>
                  <span className="hidden w-32 truncate text-xs text-faint @[620px]:inline">
                    {team(data.drivers[r.i].team)}
                  </span>
                  <span
                    className="flex h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-line"
                    aria-hidden
                  >
                    <motion.span
                      className={ZONE.q3}
                      animate={{ width: `${r.q3 * 100}%` }}
                      transition={spring}
                    />
                    <motion.span
                      className={ZONE.q2}
                      animate={{ width: `${r.q2 * 100}%` }}
                      transition={spring}
                    />
                    <motion.span
                      className={ZONE.q1}
                      animate={{ width: `${r.q1 * 100}%` }}
                      transition={spring}
                    />
                  </span>
                  <span className="w-cond hidden w-14 text-right text-sm text-muted @[420px]:inline">
                    {pct(r.p[0])}
                  </span>
                  <span
                    className={cn(
                      "w-cond w-12 text-right font-bold",
                      r.q3 > 0.5 ? "text-fg" : "text-muted",
                    )}
                  >
                    {pct(r.q3)}
                  </span>
                </button>
                <AnimatePresence initial={false}>
                  {focus === r.i && (
                    <motion.div
                      key="detail"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden xl:hidden"
                    >
                      <div className="border-t border-line bg-ink/40 p-4">
                        {panel(`row${r.i}`)}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.li>
            ))}
          </ol>
        </div>
        <p className="mt-2 text-xs text-faint">
          Columns: expected position, pole chance (wider screens), chance to
          reach Q3.
        </p>
      </div>

      <aside
        className="panel hidden h-fit p-5 xl:sticky xl:top-6 xl:block"
        aria-label={`${code(focus)} in qualifying`}
      >
        {panel("side")}
      </aside>
    </div>
  );
}

type Key = "win" | "podium" | "points" | "grid";

function RaceBoard({ data }: { data: Upcoming }) {
  const [sort, setSort] = useState<Key>("win");
  const after = data.stage === "after qualifying";
  const grid = (d: Upcoming["drivers"][number]) => d.grid ?? d.expectedGrid;
  const rows = [...data.drivers].sort((a, b) =>
    sort === "grid" ? grid(a) - grid(b) : b[sort] - a[sort],
  );
  const maxWin = Math.max(...data.drivers.map((d) => d.win));
  const cols: { k: Key; label: string }[] = [
    { k: "win", label: "Win" },
    { k: "podium", label: "Podium" },
    { k: "points", label: "Points" },
    { k: "grid", label: after ? "Grid" : "Exp. grid" },
  ];
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <caption className="sr-only">
          Chances for the {data.race.name}, {data.stage}. Sorted by{" "}
          {cols.find((c) => c.k === sort)!.label}.
        </caption>
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th scope="col" className="px-3 py-2 font-semibold">
              Driver
            </th>
            {cols.map((c) => (
              <th
                key={c.k}
                scope="col"
                aria-sort={
                  sort === c.k
                    ? c.k === "grid"
                      ? "ascending"
                      : "descending"
                    : undefined
                }
                className={cn(
                  "px-2 py-1 text-right font-semibold",
                  c.k === "win" && "w-[38%]",
                )}
              >
                <button
                  onClick={() => setSort(c.k)}
                  className={cn(
                    "inline-flex min-h-10 items-center gap-1 rounded px-1",
                    sort === c.k ? "text-flood" : "hover:text-fg",
                  )}
                >
                  {c.label}
                  <span
                    aria-hidden
                    className={cn(
                      "text-xs transition-opacity",
                      sort === c.k ? "opacity-100" : "opacity-0",
                    )}
                  >
                    {c.k === "grid" ? "↑" : "↓"}
                  </span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <motion.tr
              key={d.id}
              layout="position"
              transition={spring}
              className="border-b border-line/60 last:border-0"
            >
              <td className="px-3 py-2.5">
                <span className="w-cond font-bold tracking-wide">{d.code}</span>{" "}
                <span className="text-xs text-faint">{team(d.team)}</span>
              </td>
              <td className="px-2">
                <span className="flex items-center justify-end gap-3">
                  <span
                    className="relative h-2 flex-1 overflow-hidden rounded-full bg-line"
                    aria-hidden
                  >
                    <motion.span
                      className="absolute inset-y-0 left-0 rounded-full bg-flood"
                      initial={{ width: 0 }}
                      animate={{ width: `${(d.win / maxWin) * 100}%` }}
                      transition={spring}
                    />
                  </span>
                  <span className="w-cond w-12 text-right text-base font-bold">
                    {pct(d.win)}
                  </span>
                </span>
              </td>
              <td className="w-cond px-2 text-right text-base">
                {pct(d.podium)}
              </td>
              <td className="w-cond px-2 text-right text-base">
                {pct(d.points)}
              </td>
              <td className="w-cond px-3 text-right text-base text-muted">
                {d.grid ?? d.expectedGrid.toFixed(1)}
              </td>
            </motion.tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
