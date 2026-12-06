/**
 * A race-chances card carried in a URL: the Discord image endpoint and the stream overlay render it.
 * Built in the browser (a league's data never reaches the server); validated wherever it is read.
 */
export type Card = {
  t: string; // title, e.g. "Round 9: Spa"
  s: string; // one line on where the numbers come from
  r: [name: string, win: number, podium: number][]; // most likely winner first
};

const LIMITS = { url: 2400, title: 60, sub: 110, rows: 10, name: 24 };

export function encodeCard(c: Card): string {
  const json = JSON.stringify({
    t: c.t.slice(0, LIMITS.title),
    s: c.s.slice(0, LIMITS.sub),
    r: c.r.slice(0, LIMITS.rows).map(([n, w, p]) => [n.slice(0, LIMITS.name), Math.round(w * 1000) / 1000, Math.round(p * 1000) / 1000]),
  });
  const bytes = new TextEncoder().encode(json);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Throws on anything that isn't a well-formed card. */
export function decodeCard(d: string): Card {
  if (d.length > LIMITS.url || !/^[A-Za-z0-9_-]+$/.test(d)) throw new Error("bad card");
  const bin = atob(d.replace(/-/g, "+").replace(/_/g, "/"));
  const c = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
  const text = (x: unknown, max: number) => typeof x === "string" && x.length <= max;
  const p = (x: unknown) => typeof x === "number" && x >= 0 && x <= 1;
  if (!text(c?.t, LIMITS.title) || !text(c?.s, LIMITS.sub) || !Array.isArray(c?.r) || c.r.length < 1 || c.r.length > LIMITS.rows) throw new Error("bad card");
  for (const row of c.r) if (!Array.isArray(row) || row.length !== 3 || !text(row[0], LIMITS.name) || !p(row[1]) || !p(row[2])) throw new Error("bad card");
  return { t: c.t, s: c.s, r: c.r };
}
