"use client";

import { useEffect, useMemo, useState } from "react";
import { FanChart } from "./FanChart";
import { Icon } from "./icons";
import { useLapLoop } from "./landing/Motion";
import { TimingTower, type TowerRow } from "./TimingTower";
import { frameAt, pct, type Replay } from "@/lib/replay";

/** A real race replaying on a loop: the timing tower reorders, the lap chart grows and fans out. */
export function HeroReplay({ raceKey }: { raceKey: string }) {
  const [replay, setReplay] = useState<Replay | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch(`/replays/${raceKey}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setReplay)
      .catch(() => setFailed(true));
  }, [raceKey]);
  const lap = useLapLoop(replay?.race.totalLaps ?? 0);
  const frame = replay ? frameAt(replay, lap) : null;
  const prev = replay ? frameAt(replay, Math.max(0, lap - 1)) : null;
  const focus = useMemo(() => (frame ? frame.win.indexOf(Math.max(...frame.win)) : 0), [frame]);
  const contenders = useMemo(
    () => (frame ? frame.podium.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, i]) => i) : []),
    [frame],
  );

  if (failed) return <p className="panel grid h-[420px] place-items-center text-faint">The race replay couldn&apos;t be loaded.</p>;
  if (!replay || !frame || !prev) return <div className="panel h-[420px] animate-pulse" aria-hidden />;
  const rows: TowerRow[] = replay.drivers.map((d, i) => ({
    i,
    code: d.code,
    team: d.team,
    pos: frame.order[i],
    prevPos: prev.order[i],
    tyre: frame.tyres[i],
    gap: frame.sim?.state.gap[i] ?? null,
    value: frame.win[i],
    out: frame.dnf[i] > 0.999,
  }));
  const d = replay.drivers[focus];
  return (
    <figure className="panel overflow-hidden shadow-[0_30px_80px_-30px_rgba(0,0,0,0.7)]" aria-label={`${replay.race.name} ${replay.race.year} replaying, lap ${lap}`}>
      <div className="panel-head">
        <span className="relative flex h-2.5 w-2.5" aria-hidden>
          <span className="absolute inset-0 rounded-full bg-flood" style={{ animation: "pulse-ring 1.6s ease-out infinite" }} />
          <span className="relative h-2.5 w-2.5 rounded-full bg-flood" />
        </span>
        <span>
          {replay.race.name} {replay.race.year}
        </span>
        <span className="ml-auto inline-flex items-center gap-1.5 font-normal text-muted">
          <Icon name="timer" className="h-4 w-4 text-flood" /> Lap {lap} / {replay.race.totalLaps}
        </span>
      </div>
      <div className="grid md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="border-b border-line md:border-b-0 md:border-r">
          <TimingTower rows={rows} focus={focus} metricLabel="win" max={Math.max(...frame.win, 0.01)} limit={8} />
        </div>
        <div className="min-w-0 px-1">
          <FanChart replay={replay} frame={frame} focus={focus} contenders={contenders} height={330} />
        </div>
      </div>
      <figcaption className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-line px-4 py-2.5 text-sm">
        <span>
          Favourite <strong className="w-cond text-flood">{d.code}</strong>: {pct(frame.win[focus])} to win
        </span>
        {frame.swings[d.id]?.[0] && (
          <span className="text-muted first-letter:uppercase">
            {frame.swings[d.id][0].event.replaceAll("_", " ")}: {pct(frame.swings[d.id][0].if)} if it happens
          </span>
        )}
      </figcaption>
    </figure>
  );
}
