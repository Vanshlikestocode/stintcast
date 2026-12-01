"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { cn } from "@/lib/utils";
import { estimate, parseCsv, type Estimate, type LapRow } from "@/lib/byor";
import type { SimParams, SimResult } from "@/lib/sim";
import type { Job } from "@/lib/sim.worker";
import { Icon } from "./icons";
import AITextLoading from "./kokonutui/ai-text-loading";
import { TimingTower, type TowerRow } from "./TimingTower";
import { FluidTabs } from "./watermelon/fluid-tabs";
import { WhatIf } from "./WhatIf";

const N = 4000;
const TYRE = ["S", "M", "H", "I", "W"];
type Metric = "win" | "podium" | "points";

/** Upload a timing CSV; the race is estimated and simulated on this device. Nothing is sent anywhere. */
export function BringYourRace() {
  const [defaults, setDefaults] = useState<SimParams | null>(null);
  const [rows, setRows] = useState<LapRow[] | null>(null);
  const [source, setSource] = useState("");
  const [total, setTotal] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [est, setEst] = useState<Estimate | null>(null);
  const [result, setResult] = useState<SimResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [metric, setMetric] = useState<Metric>("win");
  const [focus, setFocus] = useState(0);
  const worker = useRef<Worker | null>(null);
  const job = useRef(0);

  useEffect(() => {
    fetch("/byor/defaults.json")
      .then((r) => r.json())
      .then(setDefaults)
      .catch(() => setError("Couldn't load the simulator's default settings. Reload the page to try again."));
    worker.current = new Worker(new URL("../lib/sim.worker.ts", import.meta.url));
    worker.current.onmessage = (e: MessageEvent<{ id: number; results: { key: string; result: SimResult }[] }>) => {
      if (e.data.id !== job.current) return;
      const r = e.data.results[0].result;
      setResult(r);
      setFocus(r.win.indexOf(Math.max(...r.win)));
      setBusy(false);
    };
    return () => worker.current?.terminate();
  }, []);

  const lastLap = rows ? Math.max(...rows.map((r) => r.lap)) : 0;

  function load(text: string, name: string, laps?: number) {
    setError(null);
    setEst(null);
    setResult(null);
    try {
      const parsed = parseCsv(text);
      setRows(parsed);
      setSource(name);
      const L = Math.max(...parsed.map((r) => r.lap));
      setTotal(String(laps ?? L + 20));
      if (laps) run(parsed, laps);
    } catch (err) {
      setRows(null);
      setError((err as Error).message);
    }
  }

  function run(data = rows, laps = Number(total)) {
    if (!data || !defaults || !worker.current) return;
    setError(null);
    try {
      const e = estimate(data, laps, defaults);
      setEst(e);
      setResult(null);
      setBusy(true);
      job.current += 1;
      const msg: Job = { id: job.current, state: e.state, params: e.params, n: N, scenarios: [{ key: "now", force: {} }] };
      worker.current.postMessage(msg);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    if (file.size > 5_000_000) return setError("That file is over 5 MB. A race timing export is usually well under 1 MB.");
    load(await file.text(), file.name);
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    pick(e.dataTransfer.files[0]);
  };

  const order = est ? est.state.drivers.map((_, i) => i).sort((a, b) => est.state.gap[a] - est.state.gap[b]) : [];
  const tower: TowerRow[] =
    est && result
      ? est.drivers.map((d, i) => ({
          i,
          code: d.code,
          team: d.team,
          pos: order.indexOf(i) + 1,
          tyre: TYRE[est.state.compound[i]],
          gap: est.state.alive[i] ? est.state.gap[i] : null,
          value: result[metric][i],
          out: !est.state.alive[i],
        }))
      : [];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="panel h-fit p-5 lg:sticky lg:top-6">
        <h3 className="w-wide text-xl font-black">1. Your timing file</h3>
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          className={cn(
            "relative mt-4 flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 text-center transition-colors focus-within:border-flood",
            drag ? "border-flood bg-flood/10" : "border-edge hover:border-flood",
          )}
        >
          <Icon name="upload" draw className="h-9 w-9 text-flood" />
          <span className="font-bold">Drop a CSV here, or choose a file</span>
          <span className="text-sm text-muted">Read on this device only. Nothing is uploaded.</span>
          <input type="file" accept=".csv,text/csv" aria-label="Choose a timing CSV" className="absolute inset-0 cursor-pointer opacity-0" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        <div className="mt-3 flex flex-wrap gap-x-5">
          <button
            onClick={() =>
              fetch("/byor/sample.csv")
                .then((r) => r.text())
                .then((t) => load(t, "British Grand Prix 2026, first 30 laps", 52))
            }
            disabled={!defaults}
            className="inline-flex min-h-11 items-center gap-2 font-bold text-flood hover:underline disabled:opacity-50"
          >
            <Icon name="flag" className="h-4 w-4" /> Try a real race
          </button>
          <a href="/byor/sample.csv" download="stintcast-template.csv" className="inline-flex min-h-11 items-center gap-2 text-muted hover:text-fg hover:underline">
            Download the template
          </a>
        </div>

        <AnimatePresence initial={false}>
          {rows && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
              onSubmit={(e) => {
                e.preventDefault();
                run();
              }}
            >
              <h3 className="w-wide mt-6 border-t border-line pt-5 text-xl font-black">2. The race</h3>
              <p className="mt-1 text-sm text-muted">
                {source}: {new Set(rows.map((r) => r.driver)).size} drivers, {lastLap} laps so far.
              </p>
              <label htmlFor="total-laps" className="mt-4 block font-semibold">
                Race length in laps
              </label>
              <div className="mt-2 flex gap-3">
                <input
                  id="total-laps"
                  type="number"
                  inputMode="numeric"
                  min={lastLap + 1}
                  max={500}
                  required
                  value={total}
                  onChange={(e) => setTotal(e.target.value)}
                  className="min-h-11 w-28 rounded-lg border border-line bg-ink px-3 text-fg"
                />
                <button type="submit" disabled={busy || !defaults} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-flood px-4 font-bold text-ink hover:brightness-110 disabled:opacity-60 sm:flex-none">
                  <Icon name="futures" className="h-5 w-5" /> Play out the rest
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        <p role="alert" className={cn("text-sm", error && "mt-4 rounded-lg border border-flood/50 bg-flood/10 p-3 text-fg")}>
          {error}
        </p>

        {est && (
          <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line text-sm">
            {[
              { k: "Laps used for pace", v: `${est.notes.paceLaps} of ${est.notes.laps}` },
              { k: `Pit loss, ${est.notes.pitLossFrom}`, v: `${est.notes.pitLoss.toFixed(1)} s` },
              { k: "Retired", v: est.notes.retired.length ? est.notes.retired.join(", ") : "none" },
              { k: "Safety cars, crashes, rain", v: "league averages" },
            ].map((x) => (
              <div key={x.k} className="flex flex-col-reverse bg-surface px-3 py-2.5">
                <dt className="text-muted">{x.k}</dt>
                <dd className="w-cond text-lg font-bold">{x.v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <div className="min-w-0 space-y-6" aria-live="polite">
        {!est && !busy && (
          <div className="panel grid min-h-80 place-items-center p-8 text-center text-muted">
            <p className="max-w-sm">
              Load a file or try the real race to see who is likely to win from here, and test pit calls, safety cars and rain.
            </p>
          </div>
        )}
        {busy && (
          <div className="panel grid min-h-80 place-items-center">
            <AITextLoading texts={["Reading your laps", "Measuring pace", "Playing out the rest", `${N.toLocaleString()} futures`]} />
          </div>
        )}
        {est && result && !busy && (
          <>
            <div className="panel overflow-hidden">
              <div className="panel-head flex-wrap gap-y-2">
                <span>
                  After lap {est.lap} of {est.state.totalLaps}
                </span>
                <FluidTabs
                  label="Chance to"
                  value={metric}
                  onChange={(v) => setMetric(v as Metric)}
                  className="ml-auto"
                  tabs={[
                    { id: "win", label: "Win" },
                    { id: "podium", label: "Podium" },
                    { id: "points", label: "Top 10" },
                  ]}
                />
              </div>
              <TimingTower rows={tower} focus={focus} onFocus={setFocus} metricLabel={metric === "points" ? "finish in the top 10" : metric} max={Math.max(...result[metric], 0.01)} />
            </div>
            <WhatIf
              replay={{ drivers: est.drivers, race: { totalLaps: est.state.totalLaps } }}
              frame={{ lap: est.lap, sim: { state: est.state, params: est.params } }}
              focus={focus}
            />
          </>
        )}
      </div>
    </div>
  );
}
