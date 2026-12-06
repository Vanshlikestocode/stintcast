// Card payloads survive the round trip and anything malformed is refused.
// Run: node --experimental-strip-types src/lib/card.test.ts
import { decodeCard, encodeCard } from "./card.ts";

const ok = (c: boolean, m: string) => {
  if (!c) throw new Error(m);
};
const card = { t: "Round 9: Spa-Francorchamps", s: "Checked on 18 past races", r: [["Zoë Ångström", 0.4123, 0.7], ["Kim", 0.2, 0.5]] as [string, number, number][] };
const back = decodeCard(encodeCard(card));
ok(back.t === card.t && back.r[0][0] === "Zoë Ångström" && back.r[0][1] === 0.412, "round trip with non-ASCII names");
ok(/^[A-Za-z0-9_-]+$/.test(encodeCard(card)), "URL-safe");
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
for (const [bad, why] of [
  ["not base64!", "charset"],
  [b64({ t: "x", s: "y", r: [] }), "no rows"],
  [b64({ t: "x", s: "y", r: [["a", 1.5, 0]] }), "chance above 1"],
  [b64({ t: "x".repeat(61), s: "y", r: [["a", 0.1, 0.2]] }), "long title"],
  [b64({ t: "x", s: "y", r: [["<script>", "0.1", 0.2]] }), "string number"],
  ["A".repeat(2401), "too long"],
] as const) {
  let threw = false;
  try {
    decodeCard(bad);
  } catch {
    threw = true;
  }
  ok(threw, `accepted ${why}`);
}
console.log("card ok");
