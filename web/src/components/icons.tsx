"use client";

import { animate, stagger, svg } from "animejs";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Stintcast's own motorsport icon set: 24px grid, 1.75px strokes, round caps, currentColor.
 * Drawn for this product (not a stock pack). <Icon draw> traces the strokes when it scrolls into view.
 */

const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const ICONS = {
  // tyre: sidewall, rim and tread blocks
  tyre: (
    <>
      <circle cx="12" cy="12" r="9" {...P} />
      <circle cx="12" cy="12" r="4.2" {...P} />
      <path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" {...P} />
    </>
  ),
  // safety car: low car body with a light bar
  safetyCar: (
    <>
      <path d="M3 15.5h18M4.5 15.5l1.6-4.2A2 2 0 0 1 8 10h8a2 2 0 0 1 1.9 1.3l1.6 4.2" {...P} />
      <path d="M9.5 7.5h5" {...P} strokeWidth={2.4} />
      <circle cx="7.5" cy="17.5" r="1.6" {...P} />
      <circle cx="16.5" cy="17.5" r="1.6" {...P} />
    </>
  ),
  // pit stop: the box marker, lane entry and the stop line
  pit: (
    <>
      <path d="M3 19h18M3 19V9l4-4h10l4 4v10" {...P} />
      <path d="M8 19v-6h8v6M12 13v6" {...P} />
      <path d="M9.5 9h5" {...P} />
    </>
  ),
  // crash: impact burst
  crash: (
    <>
      <path d="M12 3l1.6 4.6L18 5l-2 4.4 5 1.1-4.4 2.4 3 4.1-4.9-.6.3 5-3.7-3.4L8.4 21l.1-5-4.8 1.2 3-4.2L2.5 11l5-1-1.8-4.6 4.4 2.6z" {...P} />
    </>
  ),
  // mechanical failure: piston and crack
  failure: (
    <>
      <rect x="6" y="3.5" width="12" height="8" rx="1.5" {...P} />
      <path d="M12 11.5v4M9 15.5h6l-1 5h-4z" {...P} />
      <path d="M10.5 5.5l1.5 2.2-1 1.5 1.7 1.3" {...P} />
    </>
  ),
  // rain: cloud with drops
  rain: (
    <>
      <path d="M7 14.5a4 4 0 0 1 .5-8 5 5 0 0 1 9.5 1.5 3.3 3.3 0 0 1-.5 6.5z" {...P} />
      <path d="M8 17.5l-1 2.5M12 17.5l-1 2.5M16 17.5l-1 2.5" {...P} />
    </>
  ),
  // overtake: one line passing another
  overtake: (
    <>
      <path d="M4 18c4 0 6-12 16-12" {...P} />
      <path d="M17 3.5L20 6l-2.5 3" {...P} />
      <path d="M4 7h7" {...P} strokeDasharray="1.5 3" />
    </>
  ),
  // chequered flag
  flag: (
    <>
      <path d="M5 21V4" {...P} />
      <path d="M5 4h14v9H5" {...P} />
      <path d="M8.5 4v3h3.5V4M12 7v3h3.5V7M5 7h3.5v3M15.5 10v3M8.5 10v3h3.5v-3" {...P} strokeWidth={1.3} />
    </>
  ),
  // lap timer
  timer: (
    <>
      <circle cx="12" cy="13" r="8" {...P} />
      <path d="M12 13l3.5-3M10 2.5h4M12 2.5V5M19 5.5l1.5-1.5" {...P} />
    </>
  ),
  // futures: one present, many branches
  futures: (
    <>
      <circle cx="4" cy="12" r="1.6" {...P} />
      <path d="M5.6 12C10 12 12 4 20 4M5.6 12C10 12 13 9 20 9M5.6 12C10 12 13 15 20 15M5.6 12C10 12 12 20 20 20" {...P} />
    </>
  ),
  // podium
  podium: (
    <>
      <path d="M3 20h18M8.5 20V9h7v11M3 20v-7h5.5M21 20v-5h-5.5" {...P} />
      <path d="M12 6.2l.9-1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z" {...P} strokeWidth={1.2} />
    </>
  ),
  // upload your own timing data
  upload: (
    <>
      <path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" {...P} />
      <path d="M12 15V4M7.5 8.5L12 4l4.5 4.5" {...P} />
    </>
  ),
  // privacy: stays on your device
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" {...P} />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2.5" {...P} />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, className, draw = false, label }: { name: IconName; className?: string; draw?: boolean; label?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!draw || !el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const shapes = el.querySelectorAll("path, circle, rect");
    shapes.forEach((s) => ((s as SVGElement).style.opacity = "0"));
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        shapes.forEach((s) => ((s as SVGElement).style.opacity = "1"));
        animate(svg.createDrawable(shapes as unknown as SVGGeometryElement[]), { draw: ["0 0", "0 1"], duration: 900, delay: stagger(90), ease: "inOutQuad" });
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [draw]);
  return (
    <svg ref={ref} viewBox="0 0 24 24" className={cn("h-6 w-6 shrink-0", className)} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {ICONS[name]}
    </svg>
  );
}
