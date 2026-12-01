import { BringYourRace } from "@/components/BringYourRace";
import { Icon } from "@/components/icons";
import { SiteFooter, SiteNav } from "@/components/SiteNav";

export const metadata = { title: "Bring your own race: a strategy engine for your series | Stintcast" };

const COLUMNS = [
  { c: "driver", need: true, d: "Name or code, the same on every row", e: "LEC" },
  { c: "lap", need: true, d: "Lap number, from 1", e: "14" },
  { c: "lap_time", need: true, d: "Seconds, or m:ss.sss", e: "1:32.418" },
  { c: "team", need: false, d: "Team or car", e: "Ferrari" },
  { c: "position", need: false, d: "Position at the end of the lap", e: "2" },
  { c: "compound", need: false, d: "S, M, H, I or W", e: "M" },
  { c: "pit", need: false, d: "1 on the lap the car pits", e: "0" },
];

export default function Teams() {
  return (
    <main className="overflow-x-clip">
      <div className="pitboard">
        <div className="mx-auto max-w-[1320px] px-5 md:px-10">
          <SiteNav current="/teams" />
          <header className="grid gap-10 pb-12 pt-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/70 px-3 py-1 text-sm text-muted">
                <Icon name="lock" className="h-4 w-4 text-flood" /> Runs in your browser
              </p>
              <h1 className="w-wide mt-5 text-[clamp(2.2rem,4.6vw,4rem)] font-black leading-[1.02] tracking-tight">Your race. Your data. Your strategy engineer.</h1>
              <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted">
                Drop in a timing export from your series, at any point in the race. Stintcast measures every car&apos;s pace against the field,
                works out tyre age and pit loss from your laps, plays the rest of the race out thousands of times, and lets you test the
                call before you make it.
              </p>
            </div>
            <ul className="space-y-4">
              {[
                { icon: "flag" as const, t: "Sim-racing teams and leagues", d: "Pit windows and safety-car gambles for every league race." },
                { icon: "timer" as const, t: "Club, GT and endurance teams", d: "A second opinion when the pit wall is busy." },
                { icon: "podium" as const, t: "Commentators and creators", d: "Live chances, and the story behind them, for any series." },
              ].map((x) => (
                <li key={x.t} className="flex gap-4">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-ink/60 text-flood">
                    <Icon name={x.icon} className="h-6 w-6" />
                  </span>
                  <span>
                    <span className="block font-bold">{x.t}</span>
                    <span className="text-sm text-muted">{x.d}</span>
                  </span>
                </li>
              ))}
            </ul>
          </header>
        </div>
      </div>

      <div className="mx-auto max-w-[1320px] px-5 pb-20 pt-10 md:px-10">
        <section aria-labelledby="tool-title">
          <h2 id="tool-title" className="sr-only">
            Bring your own race
          </h2>
          <BringYourRace />
        </section>

        <section className="mt-20 grid grid-cols-[minmax(0,1fr)] gap-10 border-t border-line pt-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" aria-labelledby="format-title">
          <div>
            <h2 id="format-title" className="w-wide text-2xl font-black">The file</h2>
            <p className="mt-2 text-muted">One row per car per lap, with a header row. Commas or semicolons. Extra columns are ignored.</p>
            <div className="panel mt-5 overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-muted">
                    <th scope="col" className="px-4 py-2 font-semibold">Column</th>
                    <th scope="col" className="px-4 py-2 font-semibold">What goes in it</th>
                    <th scope="col" className="px-4 py-2 font-semibold">Example</th>
                  </tr>
                </thead>
                <tbody>
                  {COLUMNS.map((x) => (
                    <tr key={x.c} className="border-b border-line/60 last:border-0">
                      <td className="px-4 py-2.5">
                        <code className="font-bold text-fg">{x.c}</code>
                        <span className={x.need ? "ml-2 text-xs font-semibold text-flood" : "ml-2 text-xs text-faint"}>{x.need ? "required" : "optional"}</span>
                      </td>
                      <td className="px-4 text-muted">{x.d}</td>
                      <td className="px-4">
                        <code>{x.e}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="space-y-6">
            <h2 className="w-wide text-2xl font-black">What it learns from your file</h2>
            <ul className="space-y-4 text-muted">
              {[
                { icon: "timer" as const, t: "Each car's pace, from clean laps measured against the field on the same lap, corrected for tyre age." },
                { icon: "pit" as const, t: "Pit loss, from your in-laps and out-laps when the file has at least two stops." },
                { icon: "tyre" as const, t: "Tyre age and stops so far, and which compounds each car has used." },
                { icon: "safetyCar" as const, t: "Safety cars, crashes, failures and rain use averages learned from every Formula 1 race since 2019, until your series has its own history." },
              ].map((x) => (
                <li key={x.t} className="flex gap-4">
                  <Icon name={x.icon} className="mt-0.5 h-5 w-5 shrink-0 text-flood" />
                  <span>{x.t}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
      <SiteFooter />
    </main>
  );
}
