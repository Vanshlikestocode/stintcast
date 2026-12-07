import Link from "next/link";
import { loadPublicJson } from "@/lib/data";
import { pct } from "@/lib/replay";
import { CalibrationChart } from "@/components/CalibrationChart";
import { Icon } from "@/components/icons";
import { ScoreExplorer, type ScoreRow } from "@/components/ScoreExplorer";
import { SiteFooter, SiteNav } from "@/components/SiteNav";

type Row = ScoreRow & { n: number };
type Bin = { pred: number; obs: number; n: number };
type Miss = { race: string; name: string; checkpoint: number; driver: string; blend: number; engine: number; y: number };
type Scorecard = { n_races: number; generated: string; by_checkpoint: Row[]; calibration: { blend: Bin[]; engine: Bin[]; history: Bin[] }; misses: Miss[]; longshots?: { n: number; expected: number; won: number } };

export const metadata = { title: "Scorecard: how accurate Stintcast is" };

const STAGE: Record<string, string> = { "0": "On the grid", "0.25": "Quarter distance", "0.5": "Half distance", "0.75": "Three quarters" };
const EVENT: Record<string, string> = { win: "Winner", podium: "Podium", points: "Points" };
const name = (id: string) => id.replaceAll("_", " ").replace(/\b\w/g, (m) => m.toUpperCase());
const th = "px-4 py-2 text-left font-semibold";

export default async function ScorecardPage() {
  const s = await loadPublicJson<Scorecard>("scorecard.json");
  return (
    <main className="overflow-x-clip">
      <div className="pitboard">
        <div className="mx-auto max-w-[1320px] px-5 md:px-10">
          <SiteNav current="/scorecard" />
          <header className="pb-10 pt-10">
            <p className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/70 px-3 py-1 text-sm text-muted">
              <Icon name="podium" className="h-4 w-4 text-flood" /> {s ? `${s.n_races} races replayed and scored` : "Scorecard"}
            </p>
            <h1 className="w-wide mt-5 text-[clamp(2.2rem,4.6vw,4rem)] font-black leading-[1.02] tracking-tight">How accurate is it?</h1>
            <p className="mt-4 max-w-3xl text-lg leading-relaxed text-muted">
              Each race was replayed from the grid and from 25%, 50% and 75% of the distance, seeing only what was known at that moment and
              learning only from races held earlier. The published chances combine the race simulation with how races from these positions
              usually end, and the weights of that combination are themselves learned only from earlier races. Every forecast is compared
              with what actually happened.
            </p>
          </header>
        </div>
      </div>

      <div className="mx-auto max-w-[1320px] px-5 pb-20 pt-10 md:px-10">
        {!s ? (
          <p className="py-10 text-muted">The backtest hasn&apos;t been run yet.</p>
        ) : (
          <>
            <ScoreExplorer rows={s.by_checkpoint} />

            <dl className="mt-8 grid gap-x-10 gap-y-3 text-sm sm:grid-cols-2">
              {[
                { k: "Stintcast", d: "the published chance: simulation and history combined." },
                { k: "History baseline", d: "how often the car in that position at that stage went on to win, finish on the podium or score, in earlier races." },
                { k: "Simulation alone", d: "the raw share of simulated futures, before combining." },
                { k: "Order holds", d: "whoever is ahead now stays ahead." },
              ].map((x) => (
                <div key={x.k}>
                  <dt className="inline font-bold">{x.k}: </dt>
                  <dd className="inline text-muted">{x.d}</dd>
                </div>
              ))}
            </dl>

            <section className="mt-16 grid gap-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]" aria-labelledby="cal-title">
              <div className="panel p-4">
                <CalibrationChart engine={s.calibration.blend} history={s.calibration.history} />
              </div>
              <div>
                <h2 id="cal-title" className="w-wide text-2xl font-black">When it says 30%, does it happen 30% of the time?</h2>
                <p className="mt-3 text-muted">
                  Every win, podium and points forecast, grouped in 10% bins (bins with fewer than 20 forecasts hidden). Points on the dashed
                  diagonal mean the chances can be taken at face value. Hover a point for its numbers.
                </p>
              </div>
            </section>

            <section className="mt-16" aria-labelledby="table-title">
              <h2 id="table-title" className="w-wide text-2xl font-black">Every number</h2>
              <div className="panel mt-4 overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <caption className="sr-only">Brier score by stage and forecast, {s.n_races} races. Lower is better.</caption>
                  <thead>
                    <tr className="border-b border-line text-muted">
                      <th scope="col" className={th}>Stage</th>
                      <th scope="col" className={th}>Forecast</th>
                      <th scope="col" className={th}>Stintcast</th>
                      <th scope="col" className={th}>Simulation alone</th>
                      <th scope="col" className={th}>History</th>
                      <th scope="col" className={th}>Order holds</th>
                      <th scope="col" className={th}>Against history</th>
                    </tr>
                  </thead>
                  <tbody className="w-cond text-base">
                    {s.by_checkpoint.map((r) => {
                      const gain = 1 - r.blend_brier / r.history_brier;
                      return (
                        <tr key={`${r.checkpoint}-${r.event}`} className="border-b border-line/60 last:border-0">
                          <td className="px-4 py-2">{STAGE[String(r.checkpoint)]}</td>
                          <td className="px-4">{EVENT[r.event]}</td>
                          <td className="px-4 font-bold">{r.blend_brier.toFixed(4)}</td>
                          <td className="px-4 text-muted">{r.engine_brier.toFixed(4)}</td>
                          <td className="px-4 text-muted">{r.history_brier.toFixed(4)}</td>
                          <td className="px-4 text-muted">{r.order_brier.toFixed(4)}</td>
                          <td className={gain > 0 ? "px-4 font-bold text-flood" : "px-4 text-muted"}>
                            {gain > 0 ? `${(gain * 100).toFixed(0)}% less error` : `${(-gain * 100).toFixed(0)}% more error`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="mt-16" aria-labelledby="miss-title">
              <h2 id="miss-title" className="w-wide text-2xl font-black">Biggest misses</h2>
              <p className="mt-2 max-w-3xl text-muted">
                Race winners Stintcast gave the lowest chances to, from half distance onward. Every forecaster has these; hiding them would
                make the rest meaningless. Open one to see the race lap by lap.
                {s.longshots &&
                  ` Drivers given under 1% should have won ${s.longshots.expected.toFixed(1)} times in all, counting each stage. They won ${s.longshots.won}.`}
              </p>
              <div className="panel mt-4 overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="border-b border-line text-muted">
                      <th scope="col" className={th}>Race</th>
                      <th scope="col" className={th}>Stage</th>
                      <th scope="col" className={th}>Winner</th>
                      <th scope="col" className={th}>Stintcast said</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.misses.map((m) => (
                      <tr key={`${m.race}-${m.checkpoint}-${m.driver}`} className="border-b border-line/60 last:border-0">
                        <td className="px-4">
                          <Link href={`/race/${m.race}`} className="inline-flex min-h-11 items-center font-semibold text-flood hover:underline">
                            {m.race.slice(0, 4)} {m.name.replace(" Grand Prix", "")}
                          </Link>
                        </td>
                        <td className="px-4 text-muted">{STAGE[String(m.checkpoint)]}</td>
                        <td className="px-4">{name(m.driver)}</td>
                        <td className="w-cond px-4 text-base font-bold">{pct(m.blend)} to win</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <p className="mt-10 text-xs text-faint">Generated {s.generated}.</p>
          </>
        )}
      </div>
      <SiteFooter />
    </main>
  );
}
