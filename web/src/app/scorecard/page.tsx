import Link from "next/link";
import { loadPublicJson } from "@/lib/data";
import { CalibrationChart } from "@/components/CalibrationChart";

type Row = {
  checkpoint: number;
  event: string;
  n: number;
  blend_brier: number;
  engine_brier: number;
  history_brier: number;
  order_brier: number;
  engine_logloss: number;
  history_logloss: number;
  order_logloss: number;
};
type Bin = { pred: number; obs: number; n: number };
type Miss = { race: string; name: string; checkpoint: number; driver: string; blend: number; engine: number; y: number };
type Scorecard = { n_races: number; generated: string; by_checkpoint: Row[]; calibration: { blend: Bin[]; engine: Bin[]; history: Bin[] }; misses: Miss[] };

export const metadata = { title: "Scorecard: how accurate Stintcast is" };

const STAGE: Record<string, string> = { "0": "On the grid", "0.25": "Quarter distance", "0.5": "Half distance", "0.75": "Three quarters" };
const EVENT: Record<string, string> = { win: "Winner", podium: "Podium", points: "Points" };

export default async function ScorecardPage() {
  const s = await loadPublicJson<Scorecard>("scorecard.json");
  return (
    <main className="mx-auto max-w-[1100px] px-5 pb-16 md:px-10">
      <nav className="flex flex-wrap items-center gap-x-5 gap-y-0 border-b border-ink py-2 text-sm [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center" aria-label="Main">
        <Link href="/" className="w-wide text-base font-bold tracking-tight">Stintcast</Link>
        <span className="ml-auto font-semibold" aria-current="page">Scorecard</span>
      </nav>
      <h1 className="w-wide mt-10 text-4xl font-extrabold tracking-tight">How accurate is it?</h1>
      <p className="mt-4 max-w-3xl text-lg leading-relaxed text-graphite">
        Each race was replayed from the grid and from 25%, 50% and 75% of the distance, seeing only what was known at that moment and
        learning only from races held earlier. Stintcast&apos;s published chances combine the race simulation with how races from these
        positions usually end; the weights of that combination are themselves learned only from earlier races. Every forecast is
        compared with what actually happened.
      </p>
      {!s ? (
        <p className="mt-10 text-pencil">The backtest hasn&apos;t been run yet.</p>
      ) : (
        <>
          <ul className="mt-6 space-y-1 text-sm text-graphite">
            <li><strong className="text-ink">Stintcast</strong>: the published chance (simulation and history combined).</li>
            <li><strong className="text-ink">Simulation alone</strong>: the raw share of simulated futures, before combining.</li>
            <li><strong className="text-ink">History baseline</strong>: how often the car in that position at that stage went on to win, finish on the podium or score points, in earlier races.</li>
            <li><strong className="text-ink">Order holds</strong>: whoever is ahead now stays ahead.</li>
            <li><strong className="text-ink">Brier score</strong>: average squared gap between the forecast and what happened (0 is perfect). Lower is better.</li>
          </ul>

          <section className="sheet mt-10" aria-labelledby="table-title">
            <h2 id="table-title" className="sheet-head">Forecast error by stage ({s.n_races} races)</h2>
            <div className="overflow-x-auto">
              <table className="timing w-full text-sm">
                <thead>
                  <tr>
                    <th scope="col">Stage</th>
                    <th scope="col">Forecast</th>
                    <th scope="col">Stintcast</th>
                    <th scope="col">Simulation alone</th>
                    <th scope="col">History</th>
                    <th scope="col">Order holds</th>
                    <th scope="col">Stintcast vs history</th>
                  </tr>
                </thead>
                <tbody>
                  {s.by_checkpoint.map((r) => {
                    const gain = 1 - r.blend_brier / r.history_brier;
                    return (
                      <tr key={`${r.checkpoint}-${r.event}`}>
                        <td>{STAGE[String(r.checkpoint)]}</td>
                        <td>{EVENT[r.event]}</td>
                        <td className="font-semibold">{r.blend_brier.toFixed(4)}</td>
                        <td>{r.engine_brier.toFixed(4)}</td>
                        <td>{r.history_brier.toFixed(4)}</td>
                        <td>{r.order_brier.toFixed(4)}</td>
                        <td className={gain > 0 ? "font-semibold" : "text-graphite"}>{gain > 0 ? `${(gain * 100).toFixed(0)}% better` : `${(-gain * 100).toFixed(0)}% worse`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="sheet mt-8" aria-labelledby="cal-title">
            <h2 id="cal-title" className="sheet-head">When it says X%, does X% happen?</h2>
            <div className="p-4">
              <CalibrationChart engine={s.calibration.blend} history={s.calibration.history} />
            </div>
            <p className="border-t border-rule px-4 py-2 text-xs text-pencil">All win, podium and points forecasts pooled, grouped in 10% bins (bins with fewer than 20 forecasts hidden).</p>
          </section>

          <section className="mt-8" aria-labelledby="miss-title">
            <h2 id="miss-title" className="w-wide text-xl font-bold">Biggest misses</h2>
            <p className="mt-1 text-sm text-graphite">Race winners the engine gave the lowest chances to, from half distance onward. Every forecaster has these; hiding them would make the rest meaningless.</p>
            <div className="mt-4 overflow-x-auto">
            <table className="timing w-full text-sm">
              <thead>
                <tr><th scope="col">Race</th><th scope="col">Stage</th><th scope="col">Driver</th><th scope="col">Stintcast said</th><th scope="col">Outcome</th></tr>
              </thead>
              <tbody>
                {s.misses.map((m) => (
                  <tr key={`${m.race}-${m.checkpoint}-${m.driver}`}>
                    <td><Link href={`/race/${m.race}`} className="underline underline-offset-2">{m.race.slice(0, 4)} {m.name.replace(" Grand Prix", "")}</Link></td>
                    <td>{STAGE[String(m.checkpoint)]}</td>
                    <td className="w-cond">{m.driver.replaceAll("_", " ")}</td>
                    <td>{Math.round(m.blend * 100)}% to win</td>
                    <td>{m.y ? "won" : "did not win"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>
          <p className="mt-8 text-xs text-pencil">Generated {s.generated}.</p>
        </>
      )}
    </main>
  );
}
