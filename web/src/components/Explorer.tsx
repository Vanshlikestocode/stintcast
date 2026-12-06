"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { FanChart } from "./FanChart";
import { WhatIf } from "./WhatIf";
import { Icon, type IconName } from "./icons";
import { Glide, TimingTower, type TowerRow } from "./TimingTower";
import { FluidTabs } from "./watermelon/fluid-tabs";
import { frameAt, pct, teamName, type Frame, type Replay, type ReplayIndex } from "@/lib/replay";

type Metric = "win" | "podium" | "points";
const METRIC_LABEL: Record<Metric, string> = { win: "win", podium: "finish on the podium", points: "score points" };

/** Full-width banner that sweeps in while a safety car or VSC is out. */
function NeutralBanner({ track }: { track: Frame["track"] }) {
  return (
    <AnimatePresence>
      {track !== "green" && (
        <motion.div
          key={track}
          initial={{ clipPath: "inset(0 100% 0 0)" }}
          animate={{ clipPath: "inset(0 0% 0 0)" }}
          exit={{ clipPath: "inset(0 0 0 100%)" }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          role="status"
          className="pitboard relative mt-4 flex items-center gap-3 overflow-hidden rounded-[10px] border-2 border-fg px-4 py-2.5"
        >
          <span className={cn("absolute inset-0 opacity-25", track === "sc" ? "hatch-sc" : "hatch-vsc")} aria-hidden />
          <Icon name="safetyCar" className="relative h-7 w-7 text-flood" />
          <span className="w-wide relative text-sm font-black tracking-wide text-flood">{track === "sc" ? "SAFETY CAR" : "VIRTUAL SAFETY CAR"}</span>
          <span className="relative text-sm text-muted">The field is neutralised: gaps shrink and a pit stop costs less.</span>
        </motion.div>
      )}
    </AnimatePresence>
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
        className="h-6 w-full accent-[var(--color-flood)]"
      />
      <div className="flex h-3 gap-px" aria-hidden>
        {replay.actual.track.map((s, i) => (
          <div
            key={i}
            className={cn(
              "relative flex-1 rounded-[1px]",
              i + 1 > lap ? "bg-line/50" : s === "sc" || s === "red" ? "hatch-sc bg-raised" : s === "vsc" ? "hatch-vsc bg-raised" : "bg-edge/50",
            )}
          >
            {pits.has(i + 1) && i + 1 <= lap && <span className="absolute inset-x-0 -bottom-1.5 mx-auto h-2 w-[2px] bg-flood" />}
          </div>
        ))}
      </div>
      <div className="flex justify-between text-xs text-faint">
        <span>Start</span>
        <span>Lap {T}</span>
      </div>
      <div className="text-xs text-faint">
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5"><span className="hatch-sc inline-block h-2.5 w-4 rounded-[1px] bg-raised" aria-hidden /> Safety car</span>
          <span className="inline-flex items-center gap-1.5"><span className="hatch-vsc inline-block h-2.5 w-4 rounded-[1px] bg-raised" aria-hidden /> Virtual safety car</span>
          <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-[2px] bg-flood" aria-hidden /> Pit stop of the driver you follow</span>
        </span>
      </div>
    </div>
  );
}

const SWING_ICON = (event: string): IconName =>
  /safety car|VSC/i.test(event) ? "safetyCar" : /rain/i.test(event) ? "rain" : /retires/i.test(event) ? "failure" : "futures";

function DriverPanel({ replay, frame, focus }: { replay: Replay; frame: Frame; focus: number }) {
  const d = replay.drivers[focus];
  const swings = frame.swings[d.id] ?? [];
  return (
    <div className="space-y-4">
      <section className="panel overflow-hidden" aria-labelledby="focus-title">
        <div className="panel-head">
          <h2 id="focus-title" className="w-wide text-lg font-black text-flood">{d.code}</h2>
          <span className="font-normal text-faint">{teamName(d.team)}</span>
        </div>
        <dl className="grid grid-cols-3 divide-x divide-line">
          {(["win", "podium", "points"] as const).map((k) => (
            <div key={k} className="px-4 py-3">
              <dt className="text-xs capitalize text-faint">{k}</dt>
              <dd className="w-wide mt-0.5 text-2xl font-black">
                <Glide value={frame[k][focus]} format={pct} />
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="panel" aria-labelledby="swing-title">
        <h2 id="swing-title" className="panel-head">
          <Icon name="futures" className="h-5 w-5 text-flood" /> What would change {d.code}&apos;s race
        </h2>
        {swings.length === 0 ? (
          <p className="px-4 py-3 text-sm text-faint">No single event moves this driver&apos;s chances much from here.</p>
        ) : (
          <ul className="divide-y divide-line">
            {swings.map((s) => (
              <li key={s.event.replaceAll("_", " ")} className="px-4 py-3 text-sm">
                <div className="flex items-center gap-2.5">
                  <Icon name={SWING_ICON(s.event)} className="h-5 w-5 text-muted" />
                  <span className="flex-1 first-letter:uppercase">{s.event.replaceAll("_", " ")}</span>
                  <span className="shrink-0 text-faint">{pct(s.p)} likely</span>
                </div>
                <div className="mt-2 grid grid-cols-[4.5rem_1fr_3rem] items-center gap-2 text-xs">
                  <span className="text-faint">if it does</span>
                  <Bar value={s.if} strong />
                  <span className="text-right font-bold">{pct(s.if)}</span>
                  <span className="text-faint">if not</span>
                  <Bar value={s.ifNot} />
                  <span className="text-right">{pct(s.ifNot)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-line px-4 py-2 text-xs text-faint">Chance to win in the simulated futures where the event happens, and where it doesn&apos;t.</p>
      </section>

      <section className="panel" aria-labelledby="story-title">
        <h2 id="story-title" className="panel-head">
          <Icon name="flag" className="h-5 w-5 text-flood" /> How the simulated races play out
        </h2>
        <ol className="divide-y divide-line">
          {frame.storylines.map((s) => (
            <li key={s.text} className="flex gap-3 px-4 py-2.5 text-sm">
              <span className="w-cond w-10 shrink-0 font-bold text-flood">{pct(s.p)}</span>
              <span className="first-letter:uppercase">{s.text.replace(/\b([a-z_]+) wins/, (_, id) => `${replay.drivers.find((x) => x.id === id)?.code ?? id} wins`)}</span>
            </li>
          ))}
        </ol>
        <p className="border-t border-line px-4 py-2 text-xs text-faint">
          Shares of the raw simulation. The chances in the tower also weigh how often cars in these positions have held on in past races.
        </p>
      </section>
    </div>
  );
}

function Bar({ value, strong }: { value: number; strong?: boolean }) {
  return (
    <span className="relative h-2 overflow-hidden rounded-full bg-line">
      <motion.span
        className={cn("absolute inset-y-0 left-0 rounded-full", strong ? "bg-flood" : "bg-muted/60")}
        initial={false}
        animate={{ width: `${Math.max(1, value * 100)}%` }}
        transition={{ type: "spring", stiffness: 140, damping: 22 }}
      />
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
    <label className="flex items-center gap-2 text-faint">
      <span className="sr-only">Race</span>
      <select
        value={current}
        onChange={(e) => router.push(`/race/${e.target.value}`)}
        className="min-h-9 rounded-md border border-edge bg-surface px-2 text-fg"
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
  const [metric, setMetric] = useState<Metric>("win");
  const reduced = useReducedMotion() ?? false;
  const frame = frameAt(replay, lap);
  const prev = frameAt(replay, Math.max(0, lap - 1));
  const favourite = useMemo(() => frame.win.indexOf(Math.max(...frame.win)), [frame]);
  const [chosen, setChosen] = useState<number | null>(null);
  const focus = chosen ?? favourite;
  const contenders = useMemo(() => frame.podium.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]).slice(0, 4).map(([, i]) => i), [frame]);
  const setLap = useCallback((l: number) => setLapRaw(Math.max(0, Math.min(T, l))), [T]);
  const finished = lap >= T;

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setLapRaw((l) => (l >= T ? l : l + 1)), reduced ? 1400 : 750);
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
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lap, setLap]);

  const gaps = frame.sim?.state.gap;
  const rows: TowerRow[] = replay.drivers.map((d, i) => ({
    i,
    code: d.code,
    team: d.team,
    pos: frame.order[i],
    prevPos: lap > 0 ? prev.order[i] : undefined,
    tyre: frame.tyres[i],
    gap: gaps ? gaps[i] : null,
    value: frame[metric][i],
    out: frame.dnf[i] > 0.999,
  }));
  const maxValue = Math.max(...rows.map((r) => r.value), 0.01);
  const track = lap === 0 ? "green" : frame.track;

  return (
    <main className="min-h-screen">
      <div className="mx-auto max-w-[1480px] px-4 py-5 md:px-8">
        <header className="flex flex-wrap items-end gap-x-8 gap-y-3 border-b border-line pb-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <Link href="/" className="w-wide inline-flex min-h-9 items-center gap-2 font-black tracking-tight">
                <Icon name="futures" className="h-5 w-5 text-flood" /> Stintcast
              </Link>
              <RacePicker current={replay.race.key} />
            </div>
            <h1 className="w-wide mt-2 text-2xl font-black tracking-tight md:text-4xl">
              {replay.race.name} <span className="text-faint">{replay.race.year}</span>
            </h1>
          </div>
          <div className="flex items-baseline gap-2">
            <Icon name="timer" className="h-6 w-6 self-center text-flood" />
            <span className="w-wide text-3xl font-black tabular-nums">{lap === 0 ? "Grid" : `Lap ${lap}`}</span>
            <span className="text-faint">/ {T}</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button onClick={() => setLap(lap - 1)} className="grid h-10 w-10 place-items-center rounded-md border border-edge bg-surface hover:border-flood" aria-label="Previous lap">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              onClick={() => (finished ? (setLap(0), setPlaying(true)) : setPlaying((p) => !p))}
              className="inline-flex h-10 min-w-28 items-center justify-center gap-2 rounded-md bg-flood px-4 font-bold text-ink hover:brightness-110"
            >
              {playing ? <Pause className="h-4 w-4" /> : finished ? <RotateCcw className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {playing ? "Pause" : finished ? "Replay" : "Play"}
            </button>
            <button onClick={() => setLap(lap + 1)} className="grid h-10 w-10 place-items-center rounded-md border border-edge bg-surface hover:border-flood" aria-label="Next lap">
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </header>

        <div className="mt-4">
          <Scrubber replay={replay} lap={lap} setLap={setLap} focusId={replay.drivers[focus].id} />
        </div>
        <NeutralBanner track={track} />

        <div className="mt-5 grid gap-5 xl:grid-cols-[380px_minmax(0,1fr)_340px]">
          <section className="panel order-2 self-start overflow-hidden xl:sticky xl:top-4 xl:order-1" aria-labelledby="tower-title">
            <div className="panel-head justify-between">
              <h2 id="tower-title" className="flex items-center gap-2">
                <Icon name="podium" className="h-5 w-5 text-flood" /> Timing tower
              </h2>
              <FluidTabs
                label="Chance shown"
                value={metric}
                onChange={(v) => setMetric(v as Metric)}
                tabs={(["win", "podium", "points"] as const).map((m) => ({ id: m, label: m }))}
              />
            </div>
            <TimingTower rows={rows} focus={focus} onFocus={setChosen} metricLabel={METRIC_LABEL[metric]} max={maxValue} />
          </section>
          <section className="panel order-1 min-w-0 self-start overflow-hidden xl:sticky xl:top-4 xl:order-2" aria-labelledby="chart-title">
            <div className="panel-head">
              <h2 id="chart-title" className="flex items-center gap-2">
                <Icon name="futures" className="h-5 w-5 text-flood" /> Lap chart
              </h2>
              <span className="ml-auto font-normal text-faint">following {replay.drivers[focus].code}</span>
            </div>
            <div className="px-2">
              <FanChart replay={replay} frame={frame} focus={focus} contenders={contenders} reduced={reduced} height={480} />
            </div>
            <p className="border-t border-line px-4 py-2 text-xs text-faint">
              Left of the yellow line: what happened. Right of it: where {replay.drivers[focus].code} runs across {replay.model.futures.toLocaleString()} simulated
              futures (bright: the middle half, faint: 80% of them, dashed: the median).
            </p>
          </section>
          <div className="order-3 space-y-4">
            <DriverPanel replay={replay} frame={frame} focus={focus} />
            <WhatIf replay={replay} frame={frame} focus={focus} />
          </div>
        </div>

        <footer className="mt-10 border-t border-line pt-3 text-xs text-faint">
          Forecasts at each lap use only what was known then, learned from {replay.model.historyRaces} earlier races. Timing data: Jolpica and OpenF1
          (unofficial, for analysis). Not affiliated with Formula 1.
        </footer>
      </div>
    </main>
  );
}
