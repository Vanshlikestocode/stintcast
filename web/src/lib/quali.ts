/**
 * Browser port of engine/stintcast/forecast.py qualifying(): each draw takes every driver's weekend
 * pace from recent form (mean `form`, spread `formSd`) and adds one lap's luck, then ranks the field.
 * Lower is faster (seconds relative to the field). Used to answer "what if this driver finds 0.2 s?".
 */
import { rng } from "./sim.ts";

export type QualiResult = {
  n: number;
  probs: number[][]; // [driver][position-1]
  pos: Uint8Array; // [draw * D + driver] = position-1, for head-to-heads
};

export function simulateQuali(form: number[], formSd: number[], luck: number, n = 10000, seed = 3): QualiResult {
  const R = rng(seed);
  const D = form.length;
  const counts = Array.from({ length: D }, () => new Array<number>(D).fill(0));
  const pos = new Uint8Array(n * D);
  const lap = new Float64Array(D);
  const order = Array.from({ length: D }, (_, i) => i);
  for (let s = 0; s < n; s++) {
    for (let i = 0; i < D; i++) lap[i] = form[i] + formSd[i] * R.normal() + luck * R.normal();
    order.sort((a, b) => lap[a] - lap[b]);
    for (let k = 0; k < D; k++) {
      counts[order[k]][k] += 1;
      pos[s * D + order[k]] = k;
    }
  }
  return { n, probs: counts.map((c) => c.map((x) => x / n)), pos };
}

/** Chance that driver a qualifies ahead of driver b, from the same draws. */
export function aheadOf(r: QualiResult, a: number, b: number): number {
  const D = r.probs.length;
  let k = 0;
  for (let s = 0; s < r.n; s++) if (r.pos[s * D + a] < r.pos[s * D + b]) k += 1;
  return k / r.n;
}

export const sumTo = (p: number[], from: number, to: number) => p.slice(from, to).reduce((a, b) => a + b, 0);
