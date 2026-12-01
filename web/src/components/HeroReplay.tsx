"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FanChart } from "./FanChart";
import { frameAt, pct, type Replay } from "@/lib/replay";

const reducedQuery = "(prefers-reduced-motion: reduce)";

/** A real race replaying on a loop: the product working is the hero. Static at half distance for reduced motion. */
export function HeroReplay({ raceKey }: { raceKey: string }) {
  const [replay, setReplay] = useState<Replay | null>(null);
  const [failed, setFailed] = useState(false);
  const reduced = useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(reducedQuery);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(reducedQuery).matches,
    () => true,
  );
  const [lap, setLap] = useState(0);

  useEffect(() => {
    fetch(`/replays/${raceKey}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setReplay)
      .catch(() => setFailed(true));
  }, [raceKey]);

  useEffect(() => {
    if (!replay || reduced) return;
    const T = replay.race.totalLaps;
    const id = setInterval(() => setLap((l) => (l >= T ? 0 : l + 1)), 650);
    return () => clearInterval(id);
  }, [replay, reduced]);

  const shown = replay ? (reduced ? Math.round(replay.race.totalLaps / 2) : lap) : 0;
  const frame = replay ? frameAt(replay, shown) : null;
  const focus = useMemo(() => (frame ? frame.win.indexOf(Math.max(...frame.win)) : 0), [frame]);
  const contenders = useMemo(
    () => (frame ? frame.podium.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, i]) => i) : []),
    [frame],
  );

  if (failed) return <p className="sheet grid h-[380px] place-items-center text-pencil">The race replay couldn&apos;t be loaded.</p>;
  if (!replay || !frame) return <div className="sheet h-[380px] animate-pulse" aria-hidden />;
  const d = replay.drivers[focus];
  return (
    <figure className="sheet overflow-hidden">
      <div className="sheet-head">
        <span>{replay.race.name} {replay.race.year}</span>
        <span className="ml-auto font-normal text-pencil">{shown === 0 ? "Grid" : `Lap ${shown} / ${replay.race.totalLaps}`}</span>
      </div>
      <div className="px-1">
        <FanChart replay={replay} frame={frame} focus={focus} contenders={contenders} height={340} reduced={reduced} />
      </div>
      <figcaption className="flex flex-wrap gap-x-6 gap-y-1 border-t border-rule px-4 py-2.5 text-sm" aria-live="off">
        <span>
          Favourite <strong className="w-cond">{d.code}</strong>: {pct(frame.win[focus])} to win
        </span>
        {frame.swings[d.id]?.[0] && (
          <span className="text-graphite">
            {frame.swings[d.id][0].event}: {pct(frame.swings[d.id][0].if)} if it happens
          </span>
        )}
      </figcaption>
    </figure>
  );
}
