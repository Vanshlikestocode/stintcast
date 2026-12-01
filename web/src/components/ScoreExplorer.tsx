"use client";

import { motion } from "motion/react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { FluidTabs } from "./watermelon/fluid-tabs";

export type ScoreRow = { checkpoint: number; event: string; blend_brier: number; engine_brier: number; history_brier: number; order_brier: number };

const STAGE: Record<string, string> = { "0": "On the grid", "0.25": "Quarter distance", "0.5": "Half distance", "0.75": "Three quarters" };
const METHODS = [
  { k: "blend_brier", label: "Stintcast", bar: "bg-flood" },
  { k: "history_brier", label: "History baseline", bar: "bg-muted" },
  { k: "engine_brier", label: "Simulation alone", bar: "bg-edge" },
  { k: "order_brier", label: "Order holds", bar: "bg-edge/60" },
] as const;

/** Error at each stage of the race, Stintcast against its rivals, for the chosen question. Shorter is better. */
export function ScoreExplorer({ rows }: { rows: ScoreRow[] }) {
  const [event, setEvent] = useState("win");
  const these = rows.filter((r) => r.event === event).sort((a, b) => a.checkpoint - b.checkpoint);
  const max = Math.max(...these.flatMap((r) => METHODS.map((m) => r[m.k])));
  return (
    <div className="panel p-5">
      <div className="flex flex-wrap items-center gap-4">
        <FluidTabs
          label="Forecast"
          value={event}
          onChange={setEvent}
          tabs={[
            { id: "win", label: "Winner" },
            { id: "podium", label: "Podium" },
            { id: "points", label: "Points" },
          ]}
        />
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted" aria-hidden>
          {METHODS.map((m) => (
            <li key={m.k} className="inline-flex items-center gap-2">
              <span className={cn("h-2.5 w-5 rounded-sm", m.bar)} /> {m.label}
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-6 grid gap-6 sm:grid-cols-2">
        {these.map((r) => {
          const gain = Math.round((1 - r.blend_brier / r.history_brier) * 100);
          return (
            <figure key={r.checkpoint} aria-label={`${STAGE[String(r.checkpoint)]}: Stintcast error ${r.blend_brier.toFixed(4)}, history ${r.history_brier.toFixed(4)}`}>
              <figcaption className="flex items-baseline justify-between">
                <span className="font-bold">{STAGE[String(r.checkpoint)]}</span>
                <span className={cn("w-cond text-lg font-black", gain > 0 ? "text-flood" : "text-muted")}>
                  {gain > 0 ? `${gain}% less error` : `${-gain}% more error`}
                </span>
              </figcaption>
              <div className="mt-2 space-y-1.5" aria-hidden>
                {METHODS.map((m) => (
                  <div key={m.k} className="flex items-center gap-2">
                    <span className="h-3 flex-1 overflow-hidden rounded-full bg-line/50">
                      <motion.span
                        className={cn("block h-full rounded-full", m.bar)}
                        initial={{ width: 0 }}
                        animate={{ width: `${(r[m.k] / max) * 100}%` }}
                        transition={{ type: "spring", stiffness: 160, damping: 26 }}
                      />
                    </span>
                    <span className="w-cond w-14 text-right text-sm text-muted">{r[m.k].toFixed(3)}</span>
                  </div>
                ))}
              </div>
            </figure>
          );
        })}
      </div>
      <p className="mt-5 text-sm text-faint">Bars are the Brier score, the average squared gap between forecast and outcome. Shorter is better.</p>
    </div>
  );
}
