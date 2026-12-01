"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import type { Force, SimResult } from "@/lib/sim";
import type { Job } from "@/lib/sim.worker";
import { pct, type Frame, type Replay } from "@/lib/replay";

const N = 3000;

type Scenario = { key: string; label: string; force: Force };

/** Re-simulates the race from this lap in the browser with one event forced, against the same futures without it. */
export function WhatIf({ replay, frame, focus }: { replay: Replay; frame: Frame; focus: number }) {
  const worker = useRef<Worker | null>(null);
  const job = useRef(0);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<{ key: string; label: string; result: SimResult }[] | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const d = replay.drivers[focus];
  const L = frame.lap;
  const T = replay.race.totalLaps;

  useEffect(() => {
    worker.current = new Worker(new URL("../lib/sim.worker.ts", import.meta.url));
    worker.current.onmessage = (e: MessageEvent<{ id: number; results: { key: string; result: SimResult }[] }>) => {
      if (e.data.id !== job.current) return; // a newer question superseded this one
      setRows((prev) => (prev ? prev.map((r) => ({ ...r, result: e.data.results.find((x) => x.key === r.key)!.result })) : null));
      setBusy(false);
    };
    return () => worker.current?.terminate();
  }, []);

  useEffect(() => {
    // the answer belongs to one lap and one driver; clear it when either changes
    setRows(null); // eslint-disable-line react-hooks/set-state-in-effect -- reset on context change
    setAsked(null);
  }, [L, focus]);

  if (!frame.sim || L >= T - 1) return null;

  function run(kind: string, scenarios: Scenario[]) {
    if (!frame.sim || !worker.current) return;
    job.current += 1;
    setBusy(true);
    setAsked(kind);
    setRows(scenarios.map((s) => ({ key: s.key, label: s.label, result: { n: 0, win: [], podium: [], points: [], dnf: [], expectedPosition: [], positionCounts: [] } })));
    const msg: Job = { id: job.current, state: frame.sim.state, params: frame.sim.params, n: N, scenarios: scenarios.map(({ key, force }) => ({ key, force })) };
    worker.current.postMessage(msg);
  }

  const pitCalls = () =>
    run("pit", [
      { key: "usual", label: "Team's usual call", force: {} },
      ...[1, 2, 5].filter((o) => L + o < T).map((o) => ({ key: `pit${o}`, label: `Pit on lap ${L + o}`, force: { pit: { [focus]: L + o } } })),
    ]);
  const event = (kind: "sc" | "rain") =>
    run(kind, [
      { key: "base", label: "As things stand", force: {} },
      kind === "sc"
        ? { key: "sc", label: `Safety car on lap ${L + 1}`, force: { scLap: L + 1 } }
        : { key: "rain", label: `Rain from lap ${Math.min(T - 1, L + 3)}`, force: { rainLap: Math.min(T - 1, L + 3) } },
    ]);

  const ready = rows && !busy && rows[0].result.n > 0;
  const leaders = ready ? replay.drivers.map((_, i) => i).sort((a, b) => rows![0].result.win[b] - rows![0].result.win[a]).slice(0, 5) : [];

  return (
    <section className="sheet" aria-labelledby="whatif-title">
      <h2 id="whatif-title" className="sheet-head">What if…</h2>
      <div className="flex flex-wrap gap-2 px-4 pt-3">
        <button onClick={pitCalls} disabled={busy} className={clsx("rounded-[4px] border px-3 py-1.5 text-sm", asked === "pit" ? "border-ink bg-ink text-sheet" : "border-edge bg-sheet hover:border-ink")}>
          {d.code} pits now or later
        </button>
        <button onClick={() => event("sc")} disabled={busy} className={clsx("rounded-[4px] border px-3 py-1.5 text-sm", asked === "sc" ? "border-ink bg-ink text-sheet" : "border-edge bg-sheet hover:border-ink")}>
          Safety car now
        </button>
        <button onClick={() => event("rain")} disabled={busy} className={clsx("rounded-[4px] border px-3 py-1.5 text-sm", asked === "rain" ? "border-ink bg-ink text-sheet" : "border-edge bg-sheet hover:border-ink")}>
          Rain arrives
        </button>
      </div>
      <div className="px-4 py-3 text-sm" aria-live="polite">
        {!rows && <p className="text-pencil">Pick a question. {N.toLocaleString()} fresh simulated futures are run in your browser for each answer; both columns come from the raw simulation, so compare them with each other.</p>}
        {busy && <p className="text-pencil">Running {N.toLocaleString()} futures per option…</p>}
        {ready && asked === "pit" && (
          <table className="timing w-full">
            <caption className="sr-only">{d.code}&apos;s chances for each pit call</caption>
            <thead>
              <tr><th scope="col">Call</th><th scope="col">Win</th><th scope="col">Podium</th><th scope="col">Avg finish</th></tr>
            </thead>
            <tbody>
              {rows!.map((r) => (
                <tr key={r.key}>
                  <td>{r.label}</td>
                  <td>{pct(r.result.win[focus])}</td>
                  <td>{pct(r.result.podium[focus])}</td>
                  <td>P{r.result.expectedPosition[focus].toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {ready && asked !== "pit" && (
          <table className="timing w-full">
            <caption className="sr-only">Chances to win with and without the event</caption>
            <thead>
              <tr><th scope="col">Driver</th><th scope="col">Now</th><th scope="col">{rows![1].label}</th></tr>
            </thead>
            <tbody>
              {leaders.map((i) => {
                const a = rows![0].result.win[i];
                const b = rows![1].result.win[i];
                return (
                  <tr key={i} className={clsx(i === focus && "bg-highlighter")}>
                    <td className="w-cond font-semibold">{replay.drivers[i].code}</td>
                    <td>{pct(a)}</td>
                    <td>
                      {pct(b)} <span className={clsx("text-xs", b - a > 0.005 ? "font-bold text-ink" : "text-pencil")}>{b - a >= 0 ? "+" : "−"}{Math.abs(Math.round((b - a) * 100))}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
