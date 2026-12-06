"use client";

import { animate, stagger, svg } from "animejs";
import { motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { pct, teamName } from "@/lib/replay";
import { Icon, type IconName } from "../icons";
import CountUp from "../reactbits/CountUp";
import { Glide } from "../TimingTower";
import { FluidTabs } from "../watermelon/fluid-tabs";

/** Fade-and-rise on first view. Used once per section, never on every element. */
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.7, delay, ease: [0.16, 1, 0.3, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** A number that counts up when scrolled into view (React Bits CountUp). */
export function Count({ to, decimals = 0, suffix = "", className }: { to: number; decimals?: number; suffix?: string; className?: string }) {
  return (
    <span className={cn("tabular-nums", className)}>
      <span className="sr-only">
        {to.toFixed(decimals)}
        {suffix}
      </span>
      <span aria-hidden>
        <CountUp to={to} decimals={decimals} suffix={suffix} separator="," duration={1.6} easing="expo" trigger="view" />
      </span>
    </span>
  );
}

// seeded so the drawing is the same on every visit (and on the server)
function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/**
 * "10,000 futures every lap": race paths drawn from one present moment, fanning into every outcome.
 * Illustrative shape of the spread; the real per-driver bands live in the explorer.
 */
export function FuturesBurst() {
  const ref = useRef<SVGSVGElement>(null);
  const reduced = useReducedMotion();
  const paths = useMemo(() => {
    const r = rand(7);
    return Array.from({ length: 72 }, (_, k) => {
      let y = 210;
      let d = "M60 210";
      const drift = (r() - 0.5) * 7;
      for (let x = 60; x <= 940; x += 40) {
        y += drift + (r() - 0.5) * 22;
        y = Math.max(20, Math.min(400, y));
        d += ` L${x} ${y.toFixed(1)}`;
      }
      return { d, hot: k % 17 === 0 };
    });
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced) return;
    const lines = el.querySelectorAll(".fp");
    lines.forEach((l) => ((l as SVGElement).style.opacity = "0"));
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        lines.forEach((l) => ((l as SVGElement).style.opacity = ""));
        animate(svg.createDrawable(lines as unknown as SVGGeometryElement[]), { draw: ["0 0", "0 1"], duration: 1600, delay: stagger(22), ease: "outCubic" });
        animate(el.querySelectorAll(".now"), { scale: [0, 1.4, 1], duration: 700, ease: "outBack" });
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [reduced]);
  return (
    <svg ref={ref} viewBox="0 0 1000 420" className="h-auto w-full" aria-hidden>
      <line x1="60" y1="10" x2="60" y2="410" stroke="#e9f056" strokeWidth="1.5" strokeDasharray="3 5" />
      {paths.map((p, i) => (
        <path
          key={i}
          className="fp"
          d={p.d}
          fill="none"
          stroke={p.hot ? "#f2efe6" : "#e9f056"}
          strokeOpacity={p.hot ? 0.9 : 0.22}
          strokeWidth={p.hot ? 2 : 1.2}
        />
      ))}
      <circle className="now" cx="60" cy="210" r="7" fill="#e9f056" style={{ transformOrigin: "60px 210px", transformBox: "view-box" }} />
    </svg>
  );
}

/** Win chances scrolling like a timing ticker. */
export function OddsTape({ items }: { items: { code: string; win: number }[] }) {
  const row = (hidden: boolean) => (
    <div className="flex shrink-0 items-center gap-10 pr-10" aria-hidden={hidden || undefined}>
      {items.map((d, i) => (
        <span key={d.code} className="flex items-center gap-3 whitespace-nowrap">
          <span className="w-cond text-sm text-faint">P{i + 1}</span>
          <span className="w-cond text-lg font-black tracking-wide">{d.code}</span>
          <span className={cn("w-cond text-lg font-black", i === 0 ? "text-flood" : "text-muted")}>{pct(d.win)}</span>
          <Icon name="flag" className="h-4 w-4 text-edge" />
        </span>
      ))}
    </div>
  );
  return (
    <div className="scope-dark relative overflow-hidden bg-ink py-3">
      <div className="flex w-max" style={{ animation: "marquee 40s linear infinite" }}>
        {row(false)}
        {row(true)}
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-ink to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-ink to-transparent" />
    </div>
  );
}

type BarRow = { code: string; team: string; win: number; quali?: { pole: number; q3: number } };
const METRICS = [
  { id: "win", label: "Race win", get: (r: BarRow) => r.win },
  { id: "pole", label: "Pole", get: (r: BarRow) => r.quali?.pole ?? 0 },
  { id: "q3", label: "Makes Q3", get: (r: BarRow) => r.quali?.q3 ?? 0 },
];

/** Forecast bars that race in when scrolled into view; switching the question re-sorts them in place. */
export function BarRace({ rows, wide }: { rows: BarRow[]; wide?: boolean }) {
  const ref = useRef<HTMLOListElement>(null);
  const seen = useInView(ref, { once: true, margin: "-60px" });
  const [metric, setMetric] = useState("win");
  const m = METRICS.find((x) => x.id === metric)!;
  const hasQuali = rows.every((r) => r.quali);
  const top = [...rows].sort((a, b) => m.get(b) - m.get(a)).slice(0, 8);
  const max = Math.max(...top.map(m.get), 0.01);
  return (
    <div>
      {hasQuali && <FluidTabs label="Forecast" value={metric} onChange={setMetric} tabs={METRICS.map(({ id, label }) => ({ id, label }))} className="mb-4 w-fit" />}
      <ol ref={ref} className="space-y-2.5" aria-label={`Chance: ${m.label.toLowerCase()}`}>
        {top.map((r, i) => (
          <motion.li key={r.code} layout="position" transition={{ type: "spring", stiffness: 260, damping: 30 }} className={cn("grid items-center gap-3", wide ? "grid-cols-[8.5rem_minmax(0,1fr)_3.5rem]" : "grid-cols-[3.2rem_minmax(0,1fr)_4.5rem]")}>
            <span className="w-cond truncate text-lg font-black tracking-wide">{r.code}</span>
            <span className="relative h-9 overflow-hidden rounded-md bg-line/60">
              <motion.span
                className={cn("absolute inset-y-0 left-0 flex items-center rounded-md pl-3 text-xs font-semibold", i === 0 ? "bg-flood text-ink" : "bg-muted text-ink")}
                initial={{ width: 0 }}
                animate={{ width: seen ? `${Math.max(6, (m.get(r) / max) * 100)}%` : 0 }}
                transition={{ duration: 0.9, delay: seen && metric === "win" ? 0.1 + i * 0.06 : 0, ease: [0.16, 1, 0.3, 1] }}
              >
                {m.get(r) / max > 0.15 && <span className="truncate">{teamName(r.team)}</span>}
              </motion.span>
            </span>
            <span className={cn("w-cond text-right text-xl font-black tabular-nums", i === 0 && "text-flood")}>
              <Glide value={seen ? m.get(r) : 0} format={pct} />
            </span>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

/** One thing that can happen in a race, with this circuit's learned number. */
export function Hazard({ icon, value, label, note }: { icon: IconName; value: ReactNode; label: string; note: string }) {
  return (
    <div className="group flex gap-4 border-t border-line pt-5">
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-line bg-surface text-flood transition-colors group-hover:border-flood/60">
        <Icon name={icon} draw className="h-7 w-7" />
      </span>
      <div>
        <p className="w-wide text-2xl font-black">{value}</p>
        <p className="mt-0.5 font-semibold">{label}</p>
        <p className="mt-1 text-sm text-faint">{note}</p>
      </div>
    </div>
  );
}

/** Tells the hero which lap to show: loops through the race, or holds mid-race for reduced motion. */
export function useLapLoop(total: number, ms = 850) {
  const reduced = useReducedMotion();
  // 0 means "not started": total is unknown until the replay loads
  const [lap, setLap] = useState(0);
  const start = Math.max(1, Math.round(total * 0.35));
  useEffect(() => {
    if (reduced || !total) return;
    const id = setInterval(() => setLap((l) => ((l || start) >= total ? 1 : (l || start) + 1)), ms);
    return () => clearInterval(id);
  }, [reduced, total, ms, start]);
  return reduced ? Math.max(1, Math.round(total / 2)) : lap || start;
}
