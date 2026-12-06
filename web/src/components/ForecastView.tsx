import type { ReactNode } from "react";
import { Icon } from "./icons";
import { NextBoard } from "./NextBoard";
import { SiteFooter, SiteNav } from "./SiteNav";
import type { ForecastScore, QualiScore, Upcoming } from "./Upcoming";

const EVENT: Record<string, string> = { win: "Winner", podium: "Podium", points: "Points", pole: "Pole", q3: "Reaches Q3", q1out: "Out in Q1" };
export const day = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const ORDER = ["pole", "q3", "q1out", "win", "podium", "points"];
const better = (model: number, rival: number) => Math.round((1 - model / rival) * 100);

/** One race's qualifying and race forecast, with method and track record. Used by /next and the season pages. */
export function ForecastView({ data, title, intro, current, before, after, score, quali }: {
  data: Upcoming;
  title: string;
  intro: ReactNode;
  current?: string;
  before?: ReactNode;
  after?: ReactNode;
  score: ForecastScore | null;
  quali: QualiScore | null;
}) {
  return (
    <main className="overflow-x-clip">
      <div className="pitboard">
        <div className="mx-auto max-w-[1320px] px-5 md:px-10">
          <SiteNav current={current} />
          <header className="pb-8 pt-10">
            <p className="inline-flex flex-wrap items-center gap-x-2 rounded-full border border-line bg-surface/70 px-3 py-1 text-sm text-muted">
              <Icon name="flag" className="h-4 w-4 text-flood" /> {day(data.race.date)}, {data.race.laps} laps
              {data.sprint && <span className="font-semibold text-flood">Sprint weekend</span>}
            </p>
            <h1 className="w-wide mt-5 text-[clamp(2.2rem,4.6vw,4rem)] font-black leading-[1.02] tracking-tight">{title}</h1>
            <div className="mt-4 max-w-3xl text-lg leading-relaxed text-muted">{intro}</div>
            {before}
          </header>
        </div>
      </div>

      <div className="mx-auto max-w-[1320px] px-5 pb-20 pt-8 md:px-10">
        <NextBoard data={data} />
        {after}

        <section id="method" className="mt-20 grid gap-10 border-t border-line pt-10 lg:grid-cols-2" aria-labelledby="method-title">
          <div>
            <h2 id="method-title" className="w-wide text-2xl font-black">How this forecast is made</h2>
            <ol className="mt-4 space-y-4">
              {[
                { icon: "timer" as const, t: "Each driver's recent pace is measured against the rest of the field on the same laps, in clean air, over their last races. Newer races count more, and team-mates inform each other." },
                { icon: "futures" as const, t: "Each simulated weekend draws how fast every car really is this time, then one qualifying lap's worth of luck on top. That ranking is the grid." },
                { icon: "safetyCar" as const, t: "The race is played out with this circuit's learned safety-car, crash, failure, pit-loss, tyre-wear and overtaking rates." },
                { icon: "flag" as const, t: "The further away the race, the wider each driver's pace is spread: 0.15 s more per race, measured by forecasting past races from older form." },
              ].map((x) => (
                <li key={x.t} className="flex gap-4">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-surface text-flood">
                    <Icon name={x.icon} className="h-5 w-5" />
                  </span>
                  <span className="text-muted">{x.t}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="space-y-8">
            <h2 className="w-wide text-2xl font-black">How well it has done</h2>
            {quali && (
              <ScoreTable
                caption={`Qualifying, ${quali.n_races} races since 2024. The favourite took pole ${Math.round(quali.favourite_pole * 100)}% of the time. Scored against the starting grid, pit-lane starts left out.`}
                rival="Last five grids"
                rows={[...quali.by_event]
                  .sort((x, y) => ORDER.indexOf(x.event) - ORDER.indexOf(y.event))
                  .map((r) => ({ event: r.event, model: r.model_brier, rival: r.recent_brier }))}
              />
            )}
            {score && (
              <ScoreTable
                caption={`Race, ${score.n_races} races since 2024, forecast before qualifying. The favourite won ${Math.round(score.favourite_won * 100)}% of them.`}
                rival="Last five results"
                rows={[...score.by_event]
                  .sort((x, y) => ORDER.indexOf(x.event) - ORDER.indexOf(y.event))
                  .map((r) => ({ event: r.event, model: r.pre_brier, rival: r.recent_brier }))}
              />
            )}
            <p className="text-sm text-faint">
              Error is the Brier score: lower is better. The rival counts how often each driver did it in their last five races. Every forecast
              used only what was known before that weekend.
            </p>
          </div>
        </section>
        <p className="mt-10 text-xs text-faint">Published {data.generated}.</p>
      </div>
      <SiteFooter />
    </main>
  );
}

export function ScoreTable({ caption, rival, rows }: { caption: string; rival: string; rows: { event: string; model: number; rival: number }[] }) {
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="px-2 pt-3 sm:px-4 text-left text-muted">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th scope="col" className="px-2 sm:px-4 py-2 font-semibold">Forecast</th>
            <th scope="col" className="px-2 sm:px-4 py-2 text-right font-semibold">Stintcast</th>
            <th scope="col" className="px-2 sm:px-4 py-2 text-right font-semibold">{rival}</th>
            <th scope="col" className="px-2 sm:px-4 py-2 text-right font-semibold">Difference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const g = better(r.model, r.rival);
            return (
              <tr key={r.event} className="border-b border-line/60 last:border-0">
                <td className="px-2 sm:px-4 py-2.5">{EVENT[r.event] ?? r.event}</td>
                <td className="w-cond px-2 sm:px-4 text-right text-base font-bold">{r.model.toFixed(4)}</td>
                <td className="w-cond px-2 sm:px-4 text-right text-base text-muted">{r.rival.toFixed(4)}</td>
                <td className={g > 0 ? "whitespace-nowrap px-2 text-right font-semibold text-flood sm:px-4" : "whitespace-nowrap px-2 text-right text-muted sm:px-4"}>{g > 0 ? `${g}% lower` : g < 0 ? `${-g}% higher` : "even"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
