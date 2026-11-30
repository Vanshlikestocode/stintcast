import type { SimParams, SimState } from "./sim";

export type Driver = {
  id: string;
  code: string;
  team: string;
  number: number;
  grid: number | null;
  finish: number | null;
  status: string;
};

export type Swing = { event: string; p: number; if: number; ifNot: number };

export type Frame = {
  lap: number;
  order: number[]; // running position per driver (index aligned with drivers)
  win: number[];
  podium: number[];
  points: number[];
  dnf: number[];
  bands: number[][][]; // [laps ahead][driver][p10,p25,p50,p75,p90]
  swings: Record<string, Swing[]>;
  storylines: { p: number; text: string }[];
  tyres: string[]; // S M H I W
  track: "green" | "sc" | "vsc";
  sim?: { state: SimState; params: SimParams };
};

export type Replay = {
  race: { key: string; year: number; round: number; name: string; date: string; circuit: string; totalLaps: number };
  drivers: Driver[];
  actual: {
    positions: Record<string, (number | null)[]>;
    compounds: Record<string, (string | null)[]>;
    pits: Record<string, number[]>;
    track: ("green" | "sc" | "vsc" | "red")[];
  };
  model: { historyRaces: number; futures: number };
  frames: Frame[];
};

export type ReplayIndex = Record<string, { name: string; date: string; laps: number }>;

/** The frame forecast after `lap` completed laps (frames may be sparser than every lap). */
export function frameAt(r: Replay, lap: number): Frame {
  let best = r.frames[0];
  for (const f of r.frames) if (f.lap <= lap) best = f;
  return best;
}

export const pct = (x: number) => (x >= 0.995 ? ">99%" : x > 0 && x < 0.005 ? "<1%" : `${Math.round(x * 100)}%`);

export const TYRE: Record<string, { label: string; className: string }> = {
  S: { label: "Soft", className: "bg-soft text-sheet" },
  M: { label: "Medium", className: "bg-medium text-ink" },
  H: { label: "Hard", className: "bg-sheet text-ink ring-1 ring-ink ring-inset" },
  I: { label: "Intermediate", className: "bg-inter text-sheet" },
  W: { label: "Wet", className: "bg-wet text-sheet" },
};
