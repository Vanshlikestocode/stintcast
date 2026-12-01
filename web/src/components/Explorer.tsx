"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import clsx from "clsx";
import { FanChart } from "./FanChart";
import { WhatIf } from "./WhatIf";
import { TYRE, frameAt, pct, type Frame, type Replay, type ReplayIndex } from "@/lib/replay";

function useReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(prefers-reduced-motion: reduce)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

export function TyreChip({ t }: { t?: string | null }) {
  if (!t || !TYRE[t]) return <span className="inline-block w-5" />;
  return (
    <span title={TYRE[t].label} className={clsx("w-cond inline-grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold", TYRE[t].className)}>
      {t}
      <span className="sr-only"> {TYRE[t].label} tyres</span>
    </span>
  );
}

function TrackBadge({ s }: { s: Frame["track"] }) {
  if (s === "green") return <span className="text-sm text-graphite">Green flag</span>;
  return (
    <span className="inline-flex items-center gap-2 text-sm font-semibold">
      <span className={clsx("inline-block h-3.5 w-8 rounded-[2px] border border-ink", s === "sc" ? "hatch-sc" : "hatch-vsc")} aria-hidden />
      {s === "sc" ? "Safety car" : "Virtual safety car"}
    </span>
  );
}

function Scrubber({ replay, lap, setLap, focusId }: { replay: Replay; lap: number; setLap: (l: number) => void; focusId: string }) {
  const T = replay.race.totalLaps;
  const pits = new Set(replay.actual.pits[focusId] ?? []);
  return (
    <div className="space-y-1.5">
      <input
        type="range"
        min={0}
        max={T}
        value={lap}
        onChange={(e) => setLap(Number(e.target.value))}
        aria-label="Lap"
        aria-valuetext={lap === 0 ? "On the grid" : `After lap ${lap} of ${T}`}
        className="h-6 w-full accent-ink"
      />
      <div className="flex h-3 gap-px" aria-hidden>
        {replay.actual.track.map((s, i) => (
          <div
            key={i}
            className={clsx(
              "relative flex-1",
              i + 1 > lap ? "bg-rule/50" : s === "sc" || s === "red" ? "hatch-sc bg-sheet" : s === "vsc" ? "hatch-vsc bg-sheet" : "bg-graphite/25",
            )}
          >
            {pits.has(i + 1) && i + 1 <= lap && <span className="absolute inset-x-0 -bottom-1 mx-auto h-1.5 w-px bg-ink" />}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap justify-between gap-x-4 text-xs text-pencil">
        <span>Start</span>
        <span>Hatched: safety car · dashed: virtual safety car · ticks: followed driver&apos;s pit stops</span>
        <span>Lap {T}</span>
      </div>
    </div>
  );
}

function RunningOrder({ replay, frame, focus, setFocus, finished }: { replay: Replay; frame: Frame; focus: number; setFocus: (i: number) => void; finished: boolean }) {
  const rows = replay.drivers.map((d, i) => ({ d, i })).sort((a, b) => frame.order[a.i] - frame.order[b.i]);
  return (
    <div className="sheet overflow-x-auto">
      <table className="timing w-full text-sm">
        <caption className="sr-only">Running order with each driver&apos;s chances</caption>
        <thead>
          <tr>
            <th scope="col">Pos</th>
            <th scope="col" className="!text-left">Driver</th>
            <th scope="col" className="!text-center">Tyre</th>
            <th scope="col">Win</th>
            <th scope="col">Podium</th>
            <th scope="col">Points</th>
            {finished && <th scope="col">Result</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ d, i }) => {
            const out = frame.dnf[i] > 0.999;
            return (
              <tr key={d.id} className={clsx(i === focus && "bg-highlighter", out && "text-pencil")}>
                <td className="w-cond font-semibold">{out ? "—" : frame.order[i]}</td>
                <td className="!text-left">
                  <button
                    onClick={() => setFocus(i)}
                    aria-pressed={i === focus}
                    className="w-cond -mx-1 inline-flex min-h-6 items-center rounded-[2px] px-1 text-left font-semibold tracking-wide hover:underline"
                  >
                    {d.code}
                  </button>
                </td>
                <td className="!text-center">
                  <TyreChip t={frame.tyres[i]} />
                </td>
                <td className={clsx(frame.win[i] >= 0.1 && "font-semibold")}>{pct(frame.win[i])}</td>
                <td>{pct(frame.podium[i])}</td>
                <td>{pct(frame.points[i])}</td>
                {finished && <td className="w-cond">{d.finish ? `P${d.finish}` : "DNF"}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function DriverPanel({ replay, frame, focus }: { replay: Replay; frame: Frame; focus: number }) {
  const d = replay.drivers[focus];
  const swings = frame.swings[d.id] ?? [];
  return (
    <div className="space-y-4">
      <section className="sheet" aria-labelledby="focus-title">
        <div className="sheet-head">
          <h2 id="focus-title" className="w-wide text-base font-bold">{d.code}</h2>
          <span className="font-normal text-pencil">{d.team.replaceAll("_", " ")}</span>
        </div>
        <dl className="grid grid-cols-3 divide-x divide-rule">
          {(["win", "podium", "points"] as const).map((k) => (
            <div key={k} className="px-4 py-3">
              <dt className="text-xs capitalize text-pencil">{k}</dt>
              <dd className="w-wide mt-0.5 text-2xl font-bold">{pct(frame[k][focus])}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="sheet" aria-labelledby="swing-title">
        <h2 id="swing-title" className="sheet-head">What would change {d.code}&apos;s race</h2>
        {swings.length === 0 ? (
          <p className="px-4 py-3 text-sm text-pencil">No single event moves this driver&apos;s chances much from here.</p>
        ) : (
          <ul className="divide-y divide-rule">
            {swings.map((s) => (
              <li key={s.event} className="px-4 py-3 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="first-letter:uppercase">{s.event}</span>
                  <span className="shrink-0 text-pencil">{pct(s.p)} likely</span>
                </div>
                <div className="mt-2 grid grid-cols-[4.5rem_1fr_3rem] items-center gap-2 text-xs">
                  <span className="text-pencil">if it does</span>
                  <Bar value={s.if} strong />
                  <span className="text-right font-semibold">{pct(s.if)}</span>
                  <span className="text-pencil">if not</span>
                  <Bar value={s.ifNot} />
                  <span className="text-right">{pct(s.ifNot)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-rule px-4 py-2 text-xs text-pencil">Chance to win in the futures where the event happens, and where it doesn&apos;t.</p>
      </section>

      <section className="sheet" aria-labelledby="story-title">
        <h2 id="story-title" className="sheet-head">How the simulated races play out</h2>
        <ol className="divide-y divide-rule">
          {frame.storylines.map((s) => (
            <li key={s.text} className="flex gap-3 px-4 py-2.5 text-sm">
              <span className="w-cond w-10 shrink-0 font-semibold">{pct(s.p)}</span>
              <span className="first-letter:uppercase">{s.text.replace(/\b([a-z_]+) wins/, (_, id) => `${replay.drivers.find((x) => x.id === id)?.code ?? id} wins`)}</span>
            </li>
          ))}
        </ol>
        <p className="border-t border-rule px-4 py-2 text-xs text-pencil">
          Shares of the raw simulation. The chances in the table also weigh how often cars in these positions have held on in past races,
          so the two can differ.
        </p>
      </section>
    </div>
  );
}

function Bar({ value, strong }: { value: number; strong?: boolean }) {
  return (
    <span className="relative h-2 rounded-[1px] bg-rule/60">
      <span className={clsx("absolute inset-y-0 left-0 rounded-[1px]", strong ? "bg-ink" : "bg-graphite/60")} style={{ width: `${Math.max(1, value * 100)}%` }} />
    </span>
  );
}

function RacePicker({ current }: { current: string }) {
  const router = useRouter();
  const [races, setRaces] = useState<ReplayIndex>({});
  useEffect(() => {
    fetch("/replays/index.json").then((r) => (r.ok ? r.json() : {})).then(setRaces).catch(() => setRaces({}));
  }, []);
  const keys = Object.keys(races).sort().reverse();
  if (keys.length < 2) return null;
  return (
    <label className="flex items-center gap-2 text-pencil">
      <span className="sr-only">Race</span>
      <select
        value={current}
        onChange={(e) => router.push(`/race/${e.target.value}`)}
        className="rounded-[4px] border border-edge bg-sheet px-2 py-1 text-ink"
      >
        {keys.map((k) => (
          <option key={k} value={k}>
            {k.slice(0, 4)} {races[k].name.replace(" Grand Prix", " GP")}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Explorer({ replay }: { replay: Replay }) {
  const T = replay.race.totalLaps;
  const [lap, setLapRaw] = useState(Math.round(T * 0.5));
  const [playing, setPlaying] = useState(false);
  const reduced = useReducedMotion();
  const frame = frameAt(replay, lap);
  const favourite = useMemo(() => frame.win.indexOf(Math.max(...frame.win)), [frame]);
  const [chosen, setChosen] = useState<number | null>(null);
  const focus = chosen ?? favourite;
  const contenders = useMemo(() => frame.podium.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]).slice(0, 4).map(([, i]) => i), [frame]);
  const setLap = useCallback((l: number) => setLapRaw(Math.max(0, Math.min(T, l))), [T]);
  const finished = lap >= T;

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setLapRaw((l) => (l >= T ? l : l + 1)), reduced ? 1400 : 700);
    return () => clearInterval(id);
  }, [playing, T, reduced]);
  useEffect(() => {
    if (finished) setPlaying(false); // eslint-disable-line react-hooks/set-state-in-effect -- stop at the flag
  }, [finished]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,button,select,textarea")) return;
      if (e.key === "ArrowRight") setLap(lap + 1);
      else if (e.key === "ArrowLeft") setLap(lap - 1);
      else if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lap, setLap]);

  return (
    <main className="mx-auto max-w-[1440px] px-4 py-5 md:px-8">
      <header className="flex flex-wrap items-end gap-x-8 gap-y-3 border-b border-ink pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-4 text-sm">
            <Link href="/" className="w-wide inline-flex min-h-6 items-center font-bold tracking-tight">Stintcast</Link>
            <RacePicker current={replay.race.key} />
          </div>
          <h1 className="w-wide mt-1 text-2xl font-bold tracking-tight md:text-3xl">{replay.race.name} {replay.race.year}</h1>
        </div>
        <div className="flex items-baseline gap-6 text-sm">
          <span>
            <span className="w-wide text-2xl font-bold">{lap === 0 ? "Grid" : `Lap ${lap}`}</span>
            <span className="text-pencil"> / {T}</span>
          </span>
          <TrackBadge s={lap === 0 ? "green" : frame.track} />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => setLap(lap - 1)} className="rounded-[4px] border border-edge bg-sheet px-3 py-1.5 text-sm" aria-label="Previous lap">←</button>
          <button
            onClick={() => (finished ? (setLap(0), setPlaying(true)) : setPlaying((p) => !p))}
            className="min-w-24 rounded-[4px] bg-ink px-4 py-1.5 text-sm font-semibold text-sheet"
          >
            {playing ? "Pause" : finished ? "Replay" : "Play"}
          </button>
          <button onClick={() => setLap(lap + 1)} className="rounded-[4px] border border-edge bg-sheet px-3 py-1.5 text-sm" aria-label="Next lap">→</button>
        </div>
      </header>

      <div className="mt-4">
        <Scrubber replay={replay} lap={lap} setLap={setLap} focusId={replay.drivers[focus].id} />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[340px_minmax(0,1fr)_340px]">
        <div className="order-2 self-start xl:sticky xl:top-4 xl:order-1">
          <RunningOrder replay={replay} frame={frame} focus={focus} setFocus={setChosen} finished={finished} />
        </div>
        <section className="sheet order-1 min-w-0 self-start xl:sticky xl:top-4 xl:order-2" aria-labelledby="chart-title">
          <div className="sheet-head">
            <h2 id="chart-title">Lap chart</h2>
            <span className="ml-auto font-normal text-pencil">following {replay.drivers[focus].code}</span>
          </div>
          <div className="px-2">
            <FanChart replay={replay} frame={frame} focus={focus} contenders={contenders} reduced={reduced} />
          </div>
          <p className="border-t border-rule px-4 py-2 text-xs text-pencil">
            Left of the cursor: what happened. Right of it: where {replay.drivers[focus].code} runs across {replay.model.futures.toLocaleString()} simulated
            futures. Darker yellow is the middle half of outcomes, lighter is 80%; the dashed line is the median.
          </p>
        </section>
        <div className="order-3 space-y-4">
          <DriverPanel replay={replay} frame={frame} focus={focus} />
          <WhatIf replay={replay} frame={frame} focus={focus} />
        </div>
      </div>

      <footer className="mt-8 border-t border-rule pt-3 text-xs text-pencil">
        Forecasts at each lap use only what was known then, with parameters learned from {replay.model.historyRaces} earlier races. Timing data:
        Jolpica and OpenF1 (unofficial, for analysis). Not affiliated with Formula 1.
      </footer>
    </main>
  );
}
