"use client";

import { motion } from "motion/react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { estimate, parseCsv, type Estimate } from "@/lib/byor";
import { decodeCard, type Card } from "@/lib/card";
import { withLeagueRates } from "@/lib/league";
import { frameAt, pct, type Replay } from "@/lib/replay";
import type { SimParams, SimResult, SimState } from "@/lib/sim";
import type { Job } from "@/lib/sim.worker";
import { Icon } from "./icons";
import { TyreChip } from "./TimingTower";

const N = 2000; // simulated races per pit option
const W = 1920;
const H = 1080;
const TYRE = ["S", "M", "H", "I", "W"];
const spring = { type: "spring", stiffness: 240, damping: 30 } as const;

type Row = { code: string; pos: number; tyre?: string; gap?: number | null; win: number; podium: number };
type Pit = { code: string; options: { label: string; win: number }[] };
type Race = { state: SimState; params: SimParams; names: string[] };

const clamp = (x: number, lo: number, hi: number, d: number) => (Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);

const logit = (p: number) => Math.log(p / (1 - p));

/**
 * What-if for one driver: pit now, stay out five laps, or the usual call. Runs in a worker; answers the latest question only.
 * With calibrated chances on the board, the usual call is that chance and each option shifts its odds by the simulated effect,
 * so one screen never shows two numbers for the same thing.
 */
function usePitCall(race: Race | null, focusCode: string | null, calibrated?: number[]) {
  const [pit, setPit] = useState<Pit | null>(null);
  const [base, setBase] = useState<SimResult | null>(null);
  const worker = useRef<Worker | null>(null);
  const job = useRef(0);
  const meta = useRef<{ code: string; keys: { key: string; label: string }[]; i: number; anchor?: number }>({ code: "", keys: [], i: 0 });
  useEffect(() => {
    const w = new Worker(new URL("../lib/sim.worker.ts", import.meta.url));
    w.onmessage = (e: MessageEvent<{ id: number; results: { key: string; result: SimResult }[] }>) => {
      if (e.data.id !== job.current) return;
      const m = meta.current;
      const get = (k: string) => e.data.results.find((r) => r.key === k)!.result;
      setBase(get("usual"));
      const sim = (k: string) => Math.min(1 - 1 / N, Math.max(1 / N, get(k).win[m.i]));
      const at = m.anchor;
      const win = (k: string) => (at === undefined || at <= 0 || at >= 1 ? get(k).win[m.i] : 1 / (1 + Math.exp(-(logit(at) + logit(sim(k)) - logit(sim("usual"))))));
      setPit(m.keys.length > 1 ? { code: m.code, options: m.keys.map(({ key, label }) => ({ label, win: win(key) })) } : null);
    };
    worker.current = w;
    return () => w.terminate();
  }, []);
  useEffect(() => {
    if (!race || !worker.current) return;
    const { state, params, names } = race;
    let i = focusCode ? names.findIndex((n) => n.toUpperCase() === focusCode.toUpperCase()) : -1;
    if (i < 0) i = state.gap.indexOf(Math.min(...state.gap)); // the leader on track
    const L = state.lap;
    const keys = [
      { key: "usual", label: "Usual call" },
      ...(L + 1 < state.totalLaps ? [{ key: "now", label: "Pits now" }] : []),
      ...(L + 6 < state.totalLaps ? [{ key: "later", label: "Stays out 5 laps" }] : []),
    ];
    meta.current = { code: names[i], keys, i, anchor: calibrated?.[i] };
    job.current += 1;
    const msg: Job = {
      id: job.current,
      state,
      params,
      n: N,
      scenarios: keys.map(({ key }) => ({ key, force: key === "usual" ? {} : { pit: { [i]: key === "now" ? L + 1 : L + 6 } } })),
    };
    worker.current.postMessage(msg);
  }, [race, focusCode, calibrated]);
  return { pit, base };
}

/**
 * Stream overlay, 1920x1080 on a transparent background (OBS browser source). Scaled to fit elsewhere.
 *   ?race=2026-09[&lap=30][&speed=3]   a published replay, looping through the race
 *   ?d=<card>                          a league's pre-race chances
 *   ?src=<csv url>&laps=52             a live timing sheet (Bring-your-race columns), re-read every `every` seconds;
 *     [&dnf=0.12][&sc=1.9]             the league's own retirement rate and cautions per race
 *   [&focus=LEC]                       whose pit call to show (default: the leader)
 */
export function Overlay() {
  const q = useSearchParams();
  const d = q.get("d");
  const src = q.get("src");
  const focus = q.get("focus");

  useEffect(() => {
    const els = [document.documentElement, document.body];
    const old = els.map((e) => e.style.background);
    els.forEach((e) => (e.style.background = "transparent"));
    return () => els.forEach((e, i) => (e.style.background = old[i]));
  }, []);

  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => setScale(Math.min(1, innerWidth / W, innerHeight / H));
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, []);

  return (
    <main className="overlay-root h-dvh w-dvw overflow-hidden" aria-label="Race-night stream overlay">
      <div className="relative origin-top-left" style={{ width: W, height: H, transform: scale < 1 ? `scale(${scale})` : undefined }}>
        {d ? (
          <CardOverlay d={d} />
        ) : src ? (
          <LiveOverlay key={src} src={src} laps={Number(q.get("laps"))} every={Number(q.get("every"))} dnf={q.get("dnf")} sc={q.get("sc")} focus={focus} />
        ) : (
          <ReplayOverlay raceKey={q.get("race") ?? "2026-09"} fixedLap={q.get("lap")} speed={Number(q.get("speed"))} focus={focus} />
        )}
        <p className="absolute right-12 top-12 flex items-center gap-2 rounded-lg bg-[#e9f056] px-4 py-2 text-[22px] font-black text-[#0b0b0b]">
          <Icon name="futures" className="h-7 w-7" /> Stintcast
        </p>
      </div>
    </main>
  );
}

function ReplayOverlay({ raceKey, fixedLap, speed, focus }: { raceKey: string; fixedLap: string | null; speed: number; focus: string | null }) {
  const [replay, setReplay] = useState<Replay | null>(null);
  const ok = /^\d{4}-\d{2}$/.test(raceKey);
  const [err, setErr] = useState<string | null>(ok ? null : "No such race. Use a key like 2026-09.");
  useEffect(() => {
    if (!ok) return;
    fetch(`/replays/${raceKey}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then(setReplay)
      .catch(() => setErr(`No replay for ${raceKey}.`));
  }, [raceKey, ok]);
  const T = replay?.race.totalLaps ?? 0;
  const [lap, setLap] = useState(() => clamp(Number(fixedLap), 0, 500, 1) || 1);
  const ms = clamp(speed, 0.5, 60, 4) * 1000;
  useEffect(() => {
    if (!T || fixedLap !== null) return;
    const id = setInterval(() => setLap((l) => (l >= T ? 1 : l + 1)), ms);
    return () => clearInterval(id);
  }, [T, fixedLap, ms]);
  const frame = useMemo(() => (replay ? frameAt(replay, Math.min(lap, T)) : null), [replay, lap, T]);
  const race = useMemo<Race | null>(
    () => (replay && frame?.sim && frame.lap < T - 1 ? { ...frame.sim, names: replay.drivers.map((x) => x.code) } : null),
    [replay, frame, T],
  );
  const { pit } = usePitCall(race, focus, frame?.win);
  if (err) return <Message text={err} />;
  if (!replay || !frame) return <Message text="Loading the race" />;
  const rows: Row[] = replay.drivers
    .map((x, i) => ({ code: x.code, pos: frame.order[i], tyre: frame.tyres[i], gap: frame.sim?.state.gap[i] ?? null, win: frame.win[i], podium: frame.podium[i], out: frame.dnf[i] > 0.999 }))
    .filter((x) => !x.out)
    .sort((a, b) => a.pos - b.pos)
    .slice(0, 10);
  return (
    <>
      <Board title={`${replay.race.name} ${replay.race.year}`} right={`Lap ${frame.lap} / ${T}`} rows={rows} note="Accuracy record: stintcast.vercel.app/scorecard" />
      {race && pit && <PitCard pit={pit} />}
    </>
  );
}

function LiveOverlay({ src, laps, every, dnf, sc, focus }: { src: string; laps: number; every: number; dnf: string | null; sc: string | null; focus: string | null }) {
  const [est, setEst] = useState<Estimate | null>(null);
  const [status, setStatus] = useState("Reading the timing sheet");
  const [at, setAt] = useState("");
  const secs = clamp(every, 10, 600, 30);
  useEffect(() => {
    if (!/^https:\/\//.test(src) || !(laps > 1)) return;
    let stop = false;
    let defaults: SimParams | null = null;
    const read = async () => {
      try {
        defaults ??= (await (await fetch("/byor/defaults.json")).json()) as SimParams;
        const r = await fetch(src, { cache: "no-store" });
        if (!r.ok) throw new Error(`the sheet answered ${r.status}`);
        const e = estimate(parseCsv(await r.text()), laps, defaults);
        const rate = (x: string | null, max: number) => (x !== null && Number(x) >= 0 && Number(x) < max ? Number(x) : null);
        const params = withLeagueRates(e.params, { dnfRate: rate(dnf, 1), cautionsPerRace: rate(sc, 20) }, laps);
        if (stop) return;
        setEst({ ...e, params });
        setAt(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
        setStatus("");
      } catch (err) {
        if (!stop) setStatus(`Couldn't read the timing sheet: ${(err as Error).message}. Trying again.`);
      }
    };
    read();
    const id = setInterval(read, secs * 1000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [src, laps, secs, dnf, sc]);
  const race = useMemo<Race | null>(() => (est && est.lap < est.state.totalLaps - 1 ? { state: est.state, params: est.params, names: est.drivers.map((x) => x.code) } : null), [est]);
  const { pit, base } = usePitCall(race, focus);
  if (!/^https:\/\//.test(src) || !(laps > 1)) return <Message text="Add ?src= (an https timing sheet) and &laps= (race length) to this link." />;
  if (!est) return <Message text={status} />;
  if (!race) return <Message text="Race finished" />;
  if (!base) return <Message text="Playing out the race" />;
  const order = est.state.drivers.map((_, i) => i).filter((i) => est.state.alive[i]).sort((a, b) => est.state.gap[a] - est.state.gap[b]);
  const rows: Row[] = order.slice(0, 10).map((i, k) => ({ code: est.drivers[i].code, pos: k + 1, tyre: TYRE[est.state.compound[i]], gap: est.state.gap[i], win: base.win[i], podium: base.podium[i] }));
  return (
    <>
      <Board title="Live" right={`Lap ${est.lap} / ${est.state.totalLaps}`} rows={rows} note={status || `Simulated ${dnf === null ? "from the timing sheet" : "with this league's own rates"}, updated ${at}`} />
      {pit && <PitCard pit={pit} />}
    </>
  );
}

function CardOverlay({ d }: { d: string }) {
  const card = useMemo<Card | null>(() => {
    try {
      return decodeCard(d);
    } catch {
      return null;
    }
  }, [d]);
  if (!card) return <Message text="This overlay link is damaged. Copy it again from the League page." />;
  return <Board title={card.t} right="Before the race" rows={card.r.map(([code, win, podium], k) => ({ code, pos: k + 1, win, podium }))} note={card.s} />;
}

function Message({ text }: { text: string }) {
  return <p className="scope-dark absolute left-12 top-12 rounded-lg bg-[#0b0b0b]/90 px-6 py-4 text-[26px] font-semibold text-fg">{text}</p>;
}

/** The chances board, top left: readable at a glance on a stream (text 26px and up). */
function Board({ title, right, rows, note }: { title: string; right: string; rows: Row[]; note: string }) {
  const live = rows.some((r) => r.gap !== undefined);
  const names = rows.some((r) => r.code.length > 4);
  const top = Math.max(...rows.map((r) => r.win), 0.01);
  return (
    <section className="scope-dark absolute left-12 top-12 w-[660px] overflow-hidden rounded-xl bg-[#0b0b0b]/92 text-fg" aria-label={`${title}: chances to win and reach the podium`}>
      <header className="flex items-center gap-4 bg-[#e9f056] px-6 py-4 text-[#0b0b0b]">
        <h1 className="w-wide min-w-0 flex-1 truncate text-[30px] font-black tracking-tight">{title}</h1>
        <span className="w-cond shrink-0 text-[28px] font-bold">{right}</span>
      </header>
      <div className="flex items-center gap-4 px-6 pb-1 pt-3 text-[22px] text-muted">
        <span className="w-10" />
        <span className="flex-1">Driver</span>
        {live && <span className="w-[150px] text-right">Gap</span>}
        <span className="w-[104px] text-right">Win</span>
        <span className="w-[104px] text-right">Podium</span>
      </div>
      <ol className="pb-3">
        {rows.map((r) => (
          <motion.li key={r.code} layout="position" transition={spring} className="relative flex h-[62px] items-center gap-4 px-6">
            <span className="absolute inset-y-[9px] left-0 w-full origin-left bg-[#e9f056]/12" style={{ transform: `scaleX(${r.win / top})` }} aria-hidden />
            <span className={`w-cond relative w-10 text-right text-[30px] font-black ${r.pos === 1 ? "text-flood" : "text-muted"}`}>{r.pos}</span>
            <span className={`w-cond relative flex min-w-0 flex-1 items-center gap-3 truncate font-bold tracking-wide ${names ? "text-[26px]" : "text-[32px]"}`}>
              {r.code}
              {live && <TyreChip t={r.tyre} />}
            </span>
            {live && <span className="w-cond relative w-[150px] text-right text-[26px] text-muted">{r.pos === 1 ? "leader" : r.gap == null ? "" : `+${r.gap.toFixed(1)}`}</span>}
            <span className={`w-cond relative w-[104px] text-right text-[34px] font-black ${r.win === top ? "text-flood" : ""}`}>{pct(r.win)}</span>
            <span className="w-cond relative w-[104px] text-right text-[28px] font-bold text-muted">{pct(r.podium)}</span>
          </motion.li>
        ))}
      </ol>
      <p className="border-t border-line px-6 py-3 text-[20px] text-muted">{note}</p>
    </section>
  );
}

function PitCard({ pit }: { pit: Pit }) {
  const best = Math.max(...pit.options.map((o) => o.win));
  return (
    <section className="scope-dark absolute bottom-12 right-12 w-[620px] overflow-hidden rounded-xl bg-[#0b0b0b]/92 text-fg" aria-label={`Pit call for ${pit.code}`}>
      <header className="flex items-center gap-4 bg-[#e9f056] px-6 py-4 text-[#0b0b0b]">
        <Icon name="pit" className="h-8 w-8" />
        <h2 className="w-wide flex-1 text-[28px] font-black tracking-tight">Pit call: {pit.code}</h2>
        <span className="text-[22px] font-semibold">chance to win</span>
      </header>
      <ul className="space-y-3 px-6 py-5">
        {pit.options.map((o) => (
          <li key={o.label} className="flex items-center gap-4 text-[28px] font-bold">
            <span className="w-[230px]">{o.label}</span>
            <span className="relative h-4 flex-1 overflow-hidden rounded-full bg-raised" aria-hidden>
              <motion.span className={`absolute inset-y-0 left-0 rounded-full ${o.win === best ? "bg-flood" : "bg-muted"}`} animate={{ width: `${Math.max(1.5, o.win * 100)}%` }} transition={spring} />
            </span>
            <span className={`w-cond w-[84px] text-right text-[34px] font-black ${o.win === best ? "text-flood" : ""}`}>{pct(o.win)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
