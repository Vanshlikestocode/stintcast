"use client";

import { useEffect, useMemo, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { encodeCard } from "@/lib/card";
import { calibrate, fitLeague, forecastRace, parseResults, type Field, type Parsed } from "@/lib/league";
import { pct } from "@/lib/replay";
import { cn } from "@/lib/utils";
import { Icon } from "./icons";
import { BarRace } from "./landing/Motion";

const FIELD: Partial<Record<Field, string>> = { race: "Race", driver: "Driver", position: "Position", status: "Finish status", cautions: "Cautions", incidents: "Incidents" };
const WARMUP = 4;

/** A league's results, read and modelled on this device: rates, next-race chances, track record, race-night links. */
export function LeagueRoom() {
  const [name, setName] = useState("Demo league");
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [sheet, setSheet] = useState("");
  const [laps, setLaps] = useState("30");
  const [origin, setOrigin] = useState("");

  const demo = () =>
    fetch("/league/demo-results.csv")
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error())))
      .then((t) => load(t, "Demo league"))
      .catch(() => setError("Couldn't load the demo league. Reload the page to try again."));

  function load(text: string, label: string) {
    try {
      setParsed(parseResults(text));
      setName(label);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function pick(file: File | undefined) {
    if (!file) return;
    if (file.size > 5_000_000) return setError("That file is over 5 MB. Export one season at a time.");
    load(await file.text(), file.name.replace(/\.[^.]+$/, "").slice(0, 40));
  }
  useEffect(() => {
    setOrigin(location.origin); // eslint-disable-line react-hooks/set-state-in-effect -- only known in the browser
    demo();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- load the demo league once

  const m = useMemo(() => {
    if (!parsed) return null;
    const fit = fitLeague(parsed.rows);
    const next = forecastRace(fit);
    const cal = parsed.races.length > WARMUP ? calibrate(parsed.rows, WARMUP) : null;
    const gain = cal ? Math.round((1 - cal.brier.model.win / cal.brier.recent.win) * 100) : null;
    const note =
      cal && gain !== null
        ? `Checked on ${cal.races} past races: ${gain > 0 ? `${gain}% less error than` : gain < 0 ? `${-gain}% more error than` : "level with"} past win rates`
        : "Not enough past races to check yet";
    return { fit, next, cal, card: encodeCard({ t: `${name}: next race`, s: note, r: next.slice(0, 8).map((c) => [c.name, c.win, c.podium]) }) };
  }, [parsed, name]);

  const copy = (url: string, what: string) =>
    navigator.clipboard.writeText(url).then(
      () => toast(`${what} link copied`),
      () => toast("Couldn't copy. Select the link and copy it by hand."),
    );

  const sheetOk = /^https:\/\/\S+$/.test(sheet) && Number(laps) > 1;
  const live = m && sheetOk ? `${origin}/overlay?src=${encodeURIComponent(sheet)}&laps=${Number(laps)}&dnf=${m.fit.dnfRate.toFixed(3)}${m.fit.cautionsPerRace != null ? `&sc=${m.fit.cautionsPerRace.toFixed(2)}` : ""}` : "";

  return (
    <div className="space-y-16">
      <section id="import" className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" aria-labelledby="import-title">
        <div className="panel h-fit p-5">
          <h2 id="import-title" className="w-wide text-xl font-black">Your league&apos;s results</h2>
          <label
            onDragOver={(e: DragEvent) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e: DragEvent) => {
              e.preventDefault();
              setDrag(false);
              pick(e.dataTransfer.files[0]);
            }}
            className={cn("relative mt-4 flex min-h-36 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 text-center transition-colors focus-within:border-flood", drag ? "border-flood bg-flood/10" : "border-edge hover:border-flood")}
          >
            <Icon name="upload" className="h-8 w-8 text-flood" />
            <span className="font-bold">Drop a results CSV, or choose a file</span>
            <span className="text-sm text-muted">Exported from your league tool or a sheet. Read on this device only.</span>
            <input type="file" accept=".csv,.tsv,text/csv" aria-label="Choose a league results CSV" className="absolute inset-0 cursor-pointer opacity-0" onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          <div className="mt-2 flex flex-wrap gap-x-5">
            <button onClick={demo} className="inline-flex min-h-11 items-center gap-2 font-bold text-flood hover:underline">
              <Icon name="flag" className="h-4 w-4" /> Use the demo league
            </button>
            <a href="/league/demo-results.csv" download="stintcast-league-example.csv" className="inline-flex min-h-11 items-center text-muted hover:text-fg hover:underline">
              Download the example
            </a>
          </div>
          <p role="alert" className={cn("text-sm", error && "mt-3 rounded-lg border border-alert/60 bg-alert/10 p-3")}>{error}</p>
          {parsed && (
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-line pt-4 text-sm" aria-label="Columns found in your file">
              {(Object.keys(FIELD) as Field[]).map((f) => (
                <div key={f} className="flex justify-between gap-2">
                  <dt className="text-muted">{FIELD[f]}</dt>
                  <dd className={parsed.mapped[f] ? "truncate font-semibold" : "text-faint"}>{parsed.mapped[f] ?? "not in file"}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        {m && parsed ? (
          <div className="min-w-0 space-y-6">
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
              {[
                { k: "races", v: String(parsed.races.length) },
                { k: "drivers", v: String(parsed.drivers) },
                { k: "of starts retire", v: pct(m.fit.dnfRate) },
                { k: "cautions a race", v: m.fit.cautionsPerRace == null ? "not in file" : m.fit.cautionsPerRace.toFixed(1) },
              ].map((x) => (
                <div key={x.k} className="flex flex-col-reverse bg-surface px-4 py-3">
                  <dt className="text-sm text-muted">{x.k}</dt>
                  <dd className="w-cond text-2xl font-black">{x.v}</dd>
                </div>
              ))}
            </dl>
            <div className="panel p-5">
              <h2 className="w-wide mb-4 text-xl font-black">{name}: next race</h2>
              <BarRace rows={m.next.slice(0, 8).map((c) => ({ code: c.name, team: c.team, win: c.win }))} wide />
            </div>
          </div>
        ) : (
          <div className="panel min-h-80 animate-pulse" aria-hidden />
        )}
      </section>

      {m?.cal && (
        <section className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" aria-labelledby="record-title">
          <div>
            <h2 id="record-title" className="w-wide text-3xl font-black tracking-tight">Its record on this league</h2>
            <p className="mt-3 text-muted">
              Each of the last {m.cal.races} races was forecast using only the races before it, then scored. The favourite won{" "}
              {Math.round(m.cal.favouriteWon * 100)}% of them. With this few races, small differences can be luck.
            </p>
          </div>
          <div className="panel overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="px-4 pt-3 text-left text-muted">Forecast error (Brier score, lower is better)</caption>
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  <th scope="col" className="px-4 py-2 font-semibold">Forecast</th>
                  <th scope="col" className="px-4 py-2 text-right font-semibold">Stintcast</th>
                  <th scope="col" className="px-4 py-2 text-right font-semibold">Past rates</th>
                  <th scope="col" className="px-4 py-2 text-right font-semibold">All equal</th>
                </tr>
              </thead>
              <tbody className="w-cond text-base">
                {(["win", "podium"] as const).map((e) => (
                  <tr key={e} className="border-b border-line/60 last:border-0">
                    <th scope="row" className="px-4 py-2.5 text-left font-normal">{e === "win" ? "Winner" : "Podium"}</th>
                    <td className={cn("px-4 text-right font-bold", m.cal!.brier.model[e] < m.cal!.brier.recent[e] && "text-flood")}>{m.cal!.brier.model[e].toFixed(4)}</td>
                    <td className="px-4 text-right">{m.cal!.brier.recent[e].toFixed(4)}</td>
                    <td className="px-4 text-right text-muted">{m.cal!.brier.uniform[e].toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {m && (
        <section aria-labelledby="night-title">
          <h2 id="night-title" className="w-wide text-3xl font-black tracking-tight">Race night</h2>
          <p className="mt-3 max-w-2xl text-muted">In OBS, add a Browser source, set it to 1920 by 1080 and paste a link. The background is transparent.</p>
          <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
            <div className="space-y-6">
              <LinkRow title="Before the race: overlay" url={`${origin}/overlay?d=${m.card}`} onCopy={copy} what="Overlay" />
              <LinkRow title="Discord card" url={`${origin}/api/card?d=${m.card}`} onCopy={copy} what="Discord card" />
              <div className="panel p-5">
                <h3 className="font-bold">During the race: live overlay</h3>
                <p className="mt-1 text-sm text-muted">
                  Keep lap times in a sheet with the <a href="/teams#format-title" className="underline">Bring your race columns</a> and publish it as CSV (Google Sheets: File, Share, Publish to web). The overlay
                  re-reads it every 30 seconds and simulates with {name}&apos;s retirement and caution rates.
                </p>
                <div className="mt-3 flex flex-wrap gap-3">
                  <label className="min-w-0 flex-1 basis-60 text-sm font-semibold">
                    Published CSV link
                    <input type="url" value={sheet} onChange={(e) => setSheet(e.target.value.trim())} placeholder="https://docs.google.com/..." className="mt-1 block min-h-11 w-full rounded-lg border border-edge bg-ink px-3 font-normal" />
                  </label>
                  <label className="text-sm font-semibold">
                    Race laps
                    <input type="number" min={2} max={500} value={laps} onChange={(e) => setLaps(e.target.value)} className="mt-1 block min-h-11 w-24 rounded-lg border border-edge bg-ink px-3 font-normal" />
                  </label>
                </div>
                {live && <LinkRow bare title="Live overlay" url={live} onCopy={copy} what="Live overlay" />}
              </div>
            </div>
            <figure className="panel h-fit overflow-hidden">
              {origin && (
                // eslint-disable-next-line @next/next/no-img-element -- a generated PNG, shown exactly as Discord will show it
                <img src={`/api/card?d=${m.card}`} alt={`Discord card: ${name}, next race. ${m.next.slice(0, 3).map((c) => `${c.name} ${pct(c.win)}`).join(", ")} to win.`} width={1200} height={630} className="h-auto w-full" />
              )}
              <figcaption className="border-t border-line px-4 py-2.5 text-sm text-muted">The card as Discord shows it. Paste its link in a channel.</figcaption>
            </figure>
          </div>
        </section>
      )}
    </div>
  );
}

function LinkRow({ title, url, what, onCopy, bare }: { title: string; url: string; what: string; onCopy: (url: string, what: string) => void; bare?: boolean }) {
  return (
    <div className={bare ? "mt-4" : "panel p-5"}>
      {!bare && <h3 className="font-bold">{title}</h3>}
      <div className={cn("flex flex-wrap gap-3", !bare && "mt-3")}>
        <input readOnly value={url} aria-label={`${title} link`} onFocus={(e) => e.target.select()} className="min-h-11 min-w-0 flex-1 basis-48 truncate rounded-lg border border-edge bg-ink px-3 text-sm text-muted" />
        <button onClick={() => onCopy(url, what)} className="min-h-11 rounded-lg bg-flood px-4 font-bold text-ink hover:brightness-110">Copy</button>
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg border border-edge px-4 font-bold hover:border-flood">Open</a>
      </div>
    </div>
  );
}
