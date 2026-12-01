import Link from "next/link";
import clsx from "clsx";
import { pct } from "@/lib/replay";

export type UpcomingDriver = {
  id: string;
  code: string;
  team: string;
  win: number;
  podium: number;
  points: number;
  expectedGrid: number;
  form: number;
  grid: number | null;
};

export type Upcoming = {
  race: { name: string; date: string; circuit: string; laps: number };
  stage: "before qualifying" | "after qualifying";
  generated: string;
  historyRaces: number;
  futures: number;
  drivers: UpcomingDriver[];
};

export type ForecastScore = {
  n_races: number;
  favourite_won: number;
  by_event: { event: string; pre_brier: number; post_brier: number; recent_brier: number }[];
};

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** Ruled forecast table for a race that hasn't started. `limit` shows the top contenders only. */
export function UpcomingTable({ data, limit }: { data: Upcoming; limit?: number }) {
  const rows = limit ? data.drivers.slice(0, limit) : data.drivers;
  const maxWin = Math.max(...data.drivers.map((d) => d.win));
  return (
    <div className="sheet overflow-x-auto">
      <table className="timing w-full text-sm">
        <caption className="sr-only">
          Chances for the {data.race.name}, {data.stage}
        </caption>
        <thead>
          <tr>
            <th scope="col">Driver</th>
            <th scope="col" className="w-[40%]">Chance to win</th>
            <th scope="col">Podium</th>
            <th scope="col">Points</th>
            <th scope="col">{data.stage === "after qualifying" ? "Grid" : "Expected grid"}</th>
            {!limit && <th scope="col">Recent pace</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((d, i) => (
            <tr key={d.id} className={clsx(i === 0 && "bg-highlighter")}>
              <td>
                <span className="w-cond font-semibold tracking-wide">{d.code}</span>{" "}
                <span className="text-xs text-pencil">{d.team.replaceAll("_", " ")}</span>
              </td>
              <td>
                <span className="flex items-center justify-end gap-3">
                  <span className="relative hidden h-2 flex-1 rounded-[1px] bg-rule/60 sm:block" aria-hidden>
                    <span className="absolute inset-y-0 left-0 rounded-[1px] bg-ink" style={{ width: `${(d.win / maxWin) * 100}%` }} />
                  </span>
                  <span className="w-12 font-semibold">{pct(d.win)}</span>
                </span>
              </td>
              <td>{pct(d.podium)}</td>
              <td>{pct(d.points)}</td>
              <td>{d.grid ?? d.expectedGrid.toFixed(1)}</td>
              {!limit && <td className="text-pencil">{d.form <= 0 ? "−" : "+"}{Math.abs(d.form).toFixed(2)} s</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function UpcomingHeader({ data }: { data: Upcoming }) {
  return (
    <p className="text-graphite">
      {day(data.race.date)}, {data.race.laps} laps. Forecast {data.stage}, from {data.futures.toLocaleString()} simulated races
      using form from earlier rounds and {data.historyRaces} races of history.{" "}
      <Link href="/next#method" className="underline underline-offset-2">How</Link>
    </p>
  );
}
