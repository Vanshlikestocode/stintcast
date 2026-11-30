// Parity: the browser engine must agree with the Python engine (same inputs, different random draws).
// Run: node --experimental-strip-types src/lib/sim.test.ts
import { readFileSync } from "node:fs";
import { simulate, type SimParams, type SimState } from "./sim.ts";

type Case = { state: SimState; params: SimParams; expected: { win: number[]; podium: number[]; points: number[] } };
const cases: Case[] = JSON.parse(readFileSync(new URL("./__fixtures__/parity.json", import.meta.url), "utf8"));
const TOL = 0.04; // two independent 20k-sample Monte Carlo estimates of the same model

let worst = 0;
for (const c of cases) {
  const t = performance.now();
  const r = simulate(c.state, c.params, 20000, 7);
  const ms = performance.now() - t;
  for (const k of ["win", "podium", "points"] as const) {
    c.expected[k].forEach((e, i) => {
      const d = Math.abs(e - r[k][i]);
      worst = Math.max(worst, d);
      if (d > TOL) throw new Error(`lap ${c.state.lap} ${k} ${c.state.drivers[i]}: python ${e} vs ts ${r[k][i].toFixed(4)}`);
    });
  }
  const sum = r.win.reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 1) > 1e-9) throw new Error("win probabilities must sum to 1");
  console.log(`lap ${c.state.lap}: ok in ${ms.toFixed(0)} ms (20k futures)`);
}
console.log(`sim.ts parity: all probabilities within ${TOL}; worst gap ${worst.toFixed(4)}`);
