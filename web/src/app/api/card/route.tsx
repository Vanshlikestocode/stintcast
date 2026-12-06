import { ImageResponse } from "next/og";
import { decodeCard, type Card } from "@/lib/card";
import { frameAt, pct, type Replay } from "@/lib/replay";

/**
 * Discord / social card, 1200x630 PNG.
 *   /api/card?race=2026-09&lap=30   a published race replay at that lap
 *   /api/card?d=<card>              a league card built in the browser (lib/card.ts)
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  let card: Card;
  try {
    const race = url.searchParams.get("race");
    if (race) {
      if (!/^\d{4}-\d{2}$/.test(race)) throw new Error("bad race");
      const res = await fetch(new URL(`/replays/${race}.json`, url.origin));
      if (!res.ok) throw new Error("no race");
      const r: Replay = await res.json();
      const T = r.race.totalLaps;
      const lap = Math.min(T, Math.max(0, Math.round(Number(url.searchParams.get("lap") ?? Math.round(T / 2))) || 0));
      const f = frameAt(r, lap);
      const top = r.drivers.map((d, i) => [d.code, f.win[i], f.podium[i]] as [string, number, number]).sort((a, b) => b[1] - a[1]);
      card = { t: `${r.race.name} ${r.race.year}`, s: `After lap ${f.lap} of ${T}. Calibrated on past races.`, r: top.slice(0, 6) };
    } else {
      card = decodeCard(url.searchParams.get("d") ?? "");
    }
  } catch {
    return new Response("Card not found. Use ?race=YYYY-RR&lap=N or a card link from stintcast.vercel.app/league.", { status: 404 });
  }

  const rows = card.r.slice(0, 6);
  const max = Math.max(...rows.map((r) => r[1]), 0.01);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#0b0b0b", color: "#f2efe6", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", background: "#e9f056", color: "#0b0b0b", padding: "34px 48px 28px" }}>
          <div style={{ display: "flex", fontSize: 22, fontWeight: 700 }}>Stintcast: chances to win</div>
          <div style={{ display: "flex", fontSize: 52, fontWeight: 800, marginTop: 6, letterSpacing: -1 }}>{card.t}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", padding: "22px 48px 0", gap: 12, flexGrow: 1 }}>
          <div style={{ display: "flex", fontSize: 20, color: "#8d8a80" }}>
            <div style={{ display: "flex", width: 330 }}>Driver</div>
            <div style={{ display: "flex", flexGrow: 1 }}>Win</div>
            <div style={{ display: "flex", width: 140, justifyContent: "flex-end" }}>Podium</div>
          </div>
          {rows.map(([name, win, podium], i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", fontSize: 32, fontWeight: 700 }}>
              <div style={{ display: "flex", width: 330, overflow: "hidden" }}>{name}</div>
              <div style={{ display: "flex", flexGrow: 1, alignItems: "center", gap: 16 }}>
                <div style={{ display: "flex", height: 18, width: `${Math.max(2, (win / max) * 440)}px`, background: i === 0 ? "#e9f056" : "#b5b2a8", borderRadius: 9 }} />
                <div style={{ display: "flex", color: i === 0 ? "#e9f056" : "#f2efe6" }}>{pct(win)}</div>
              </div>
              <div style={{ display: "flex", width: 140, justifyContent: "flex-end", color: "#b5b2a8" }}>{pct(podium)}</div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", padding: "0 48px 26px", fontSize: 20, color: "#8d8a80" }}>
          <div style={{ display: "flex" }}>{card.s}</div>
          <div style={{ display: "flex", color: "#e9f056" }}>stintcast.vercel.app</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=300, s-maxage=86400" } },
  );
}
