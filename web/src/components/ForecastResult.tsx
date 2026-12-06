import Link from "next/link";
import { pct } from "@/lib/replay";
import { day, ScoreTable } from "./ForecastView";

export type Result = {
  race: string;
  name: string;
  year: number;
  published: string;
  stage: string;
  favourite: { code: string; win: number; finish: number | null };
  winner: { code: string; win: number; rank: number };
  podium: string[];
  pole: { code: string; chance: number; rank: number };
  late: number | null; // the live engine's chance for the eventual winner with a quarter of the race left
  q3: { right: number; of: number };
  q1out: { right: number; of: number };
  by_event: { event: string; model_brier: number; recent_brier: number }[];
};

const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** How the last published forecast did, hits and misses. */
export function ForecastResult({ r }: { r: Result }) {
  const hit = r.winner.rank === 1;
  return (
    <section className="panel mt-8 grid grid-cols-[minmax(0,1fr)] gap-6 p-5 md:p-6 lg:grid-cols-2" aria-labelledby="result-title">
      <div>
        <h2 id="result-title" className="w-wide text-2xl font-black">Last time: {hit ? "it picked the winner" : "it missed the winner"}</h2>
        <p className="mt-3 text-muted">
          {r.name} {r.year}, forecast on {day(r.published)}, {r.stage}.{" "}
          {hit
            ? `${r.winner.code} won, the favourite at ${pct(r.winner.win)}.`
            : `${r.winner.code} won, its ${nth(r.winner.rank)} pick at ${pct(r.winner.win)}. The favourite, ${r.favourite.code} at ${pct(r.favourite.win)}, ${r.favourite.finish ? `finished ${nth(r.favourite.finish)}` : "didn't finish"}.`}{" "}
          {r.pole.code} took pole, its {nth(r.pole.rank)} pick at {pct(r.pole.chance)}. It named {r.q3.right} of the {r.q3.of} cars in Q3 and {r.q1out.right} of
          the {r.q1out.of} out in Q1.
        </p>
        {r.late !== null && r.late < 0.05 && (
          <p className="mt-3">
            Live, it did worse: with a quarter of the race left it gave {r.winner.code} {r.late < 0.001 ? "less than 0.1%" : pct(r.late)}. It rules drivers out
            too confidently; the scorecard lists the worst cases.
          </p>
        )}
        <p className="mt-3 text-sm text-faint">One race says little on its own; the scorecard has them all.</p>
        <p className="mt-3 flex flex-wrap gap-x-5">
          <Link href={`/race/${r.race}`} className="inline-flex min-h-11 items-center font-bold text-flood hover:underline">See the race lap by lap</Link>
          <a href={`/forecasts/${r.race}.json`} className="inline-flex min-h-11 items-center text-muted hover:text-fg hover:underline">The forecast as published</a>
        </p>
      </div>
      <ScoreTable caption="Error on this race (Brier score, lower is better), against counting the last five races" rival="Last five" rows={r.by_event.map((e) => ({ event: e.event, model: e.model_brier, rival: e.recent_brier }))} />
    </section>
  );
}
