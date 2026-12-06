"use client";

import { motion, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useEffect } from "react";
import { cn } from "@/lib/utils";
import { pct, teamName } from "@/lib/replay";

const TYRE: Record<string, string> = {
  S: "bg-soft text-ink",
  M: "bg-medium text-ink",
  H: "bg-hard text-ink",
  I: "bg-inter text-ink",
  W: "bg-wet text-ink",
};
const TYRE_NAME: Record<string, string> = { S: "Soft", M: "Medium", H: "Hard", I: "Intermediate", W: "Wet" };

export function TyreChip({ t }: { t?: string | null }) {
  if (!t || !TYRE[t]) return <span className="inline-block w-[22px]" />;
  return (
    <span title={TYRE_NAME[t]} className={cn("w-cond inline-grid h-[22px] w-[22px] place-items-center rounded-full text-xs font-black", TYRE[t])}>
      {t}
      <span className="sr-only"> {TYRE_NAME[t]} tyres</span>
    </span>
  );
}

/** A number that glides to its new value instead of jumping (still for reduced motion). */
export function Glide({ value, format }: { value: number; format: (v: number) => string }) {
  const reduced = useReducedMotion();
  const spring = useSpring(value, { stiffness: 140, damping: 22 });
  useEffect(() => {
    if (reduced) spring.jump(value);
    else spring.set(value);
  }, [value, reduced, spring]);
  const text = useTransform(spring, format);
  return <motion.span>{text}</motion.span>;
}

export type TowerRow = {
  i: number;
  code: string;
  team: string;
  pos: number;
  prevPos?: number;
  tyre?: string;
  gap?: number | null;
  value: number;
  out?: boolean;
};

/**
 * Live timing tower: rows slide to their new places as positions change; a gain flashes hi-vis yellow,
 * a loss dims briefly. The bar and percentage are the chosen chance (win, podium or points).
 */
export function TimingTower({ rows, focus, onFocus, metricLabel, max = 1, limit }: {
  rows: TowerRow[];
  focus: number;
  onFocus?: (i: number) => void;
  metricLabel: string;
  max?: number;
  limit?: number;
}) {
  const sorted = [...rows].sort((a, b) => (a.out ? 1 : 0) - (b.out ? 1 : 0) || a.pos - b.pos).slice(0, limit);
  return (
    <ol className="@container relative" aria-label={`Running order with chance to ${metricLabel}`}>
      {sorted.map((r) => {
        const gain = r.prevPos !== undefined && r.pos < r.prevPos && !r.out;
        const loss = r.prevPos !== undefined && r.pos > r.prevPos && !r.out;
        const isFocus = r.i === focus;
        const body = (
          <>
            <span className={cn("w-cond w-7 text-right text-base font-black", r.pos === 1 && !r.out ? "text-flood" : "text-muted")}>{r.out ? "—" : r.pos}</span>
            <span className={cn("h-6 w-[3px] rounded-full", isFocus ? "bg-flood" : "bg-line")} aria-hidden />
            <span className="w-cond min-w-[2.9rem] flex-1 truncate text-left text-[15px] font-bold tracking-wide">
              {r.code}
              <span className="ml-2 hidden text-xs font-normal text-faint @[460px]:inline">{teamName(r.team)}</span>
            </span>
            <TyreChip t={r.tyre} />
            <span className="w-cond hidden w-14 text-right text-sm text-muted @[300px]:inline">
              {r.out ? "out" : r.gap == null || r.pos === 1 ? "leader" : r.gap > 500 ? "lapped" : <Glide value={r.gap} format={(v) => `+${v.toFixed(1)}`} />}
            </span>
            <span className="relative hidden h-1.5 w-16 overflow-hidden rounded-full bg-line @[380px]:block" aria-hidden>
              <motion.span
                className={cn("absolute inset-y-0 left-0 rounded-full", isFocus || r.pos === 1 ? "bg-flood" : "bg-muted")}
                animate={{ width: `${Math.min(100, (r.value / max) * 100)}%` }}
                transition={{ type: "spring", stiffness: 120, damping: 20 }}
              />
            </span>
            <span className={cn("w-cond w-12 text-right text-[15px] font-bold", isFocus ? "text-flood" : "text-fg")}>
              {r.out ? "0%" : <Glide value={r.value} format={pct} />}
            </span>
          </>
        );
        return (
          <motion.li
            key={r.code}
            layout="position"
            transition={{ type: "spring", stiffness: 260, damping: 30 }}
            className={cn(
              "border-b border-line/60 last:border-0",
              isFocus && "bg-flood/[0.08]",
              r.out && "opacity-50",
            )}
            style={gain ? { animation: "flash-gain 1.1s ease-out" } : loss ? { animation: "flash-loss 1.1s ease-out" } : undefined}
          >
            {onFocus ? (
              <button
                onClick={() => onFocus(r.i)}
                aria-pressed={isFocus}
                aria-label={`${r.code}, position ${r.out ? "retired" : r.pos}, ${pct(r.value)} to ${metricLabel}. Follow this driver`}
                className="flex min-h-11 w-full items-center gap-3 px-3 text-left transition-colors hover:bg-raised/60"
              >
                {body}
              </button>
            ) : (
              <div className="flex min-h-10 items-center gap-3 px-3">{body}</div>
            )}
          </motion.li>
        );
      })}
    </ol>
  );
}
