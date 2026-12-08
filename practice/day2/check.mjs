// Shows the last 15 drafts NEXT TO what the customer actually wrote, so you can judge them.
// Run (with the mock server still running):  node check.mjs
import { readFileSync } from "node:fs";
const drafts = readFileSync("../mock/data/drafts_received.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
const res = await fetch("http://localhost:8787/api/tickets", { headers: { Authorization: "Bearer T-MOCK-0001" } });
if (!res.ok) { console.log(`Server answered ${res.status}, just run it again.`); process.exit(1); }
const byId = new Map((await res.json()).tickets.map((t) => [t.ticket_id, t]));
const seen = new Set();
for (const d of drafts.reverse()) {
  const t = byId.get(d.ticket_id);
  if (!t || seen.has(t.text)) continue; // one example per distinct message
  seen.add(t.text);
  console.log(`\nCUSTOMER (${t.sku}): ${JSON.stringify(t.text)}\n  -> ${d.category}, human=${d.needs_human}\n  -> reply: ${d.reply}`);
  if (seen.size >= 15) break;
}
