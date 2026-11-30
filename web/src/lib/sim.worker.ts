/// <reference lib="webworker" />
import { simulate, type Force, type SimParams, type SimState } from "./sim";

export type Job = { id: number; state: SimState; params: SimParams; n: number; scenarios: { key: string; force: Force }[] };

self.onmessage = (e: MessageEvent<Job>) => {
  const { id, state, params, n, scenarios } = e.data;
  // every scenario uses the same seed, so differences come from the forced event, not from luck
  const results = scenarios.map((s) => ({ key: s.key, result: simulate(state, params, n, 99, s.force) }));
  (self as unknown as Worker).postMessage({ id, results });
};
