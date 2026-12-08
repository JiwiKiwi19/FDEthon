// LUMEN mock client server: a practice stand-in shaped like the real event setup
// (an HTTP API on STRATA_URL, Bearer team code, read state, rate limits).
// No dependencies. Run:  node lumen_server.mjs          (new ticket every 20s)
//                        node lumen_server.mjs --fast   (every 2s, for testing)
//
// Your .env for the mock:
//   STRATA_URL=http://localhost:8787
//   STRATA_CODE=T-MOCK-0001
//
// Endpoints (all need header  Authorization: Bearer T-MOCK-0001):
//   GET  /api/state                  -> { status, team, tickets_total, drafts_received }
//   GET  /api/tickets?after=T-12     -> { tickets: [...] }  new tickets after that id (omit 'after' for all)
//   GET  /api/orders/10023           -> one order + its return request (if any)
//   GET  /api/products               -> product list
//   POST /api/drafts  JSON { ticket_id, category, reply, needs_human }  -> { ok: true }
//
// Realism on purpose: ~5% of calls return 429 with a Retry-After header, ~2% return 500,
// and ~1 in 10 tickets is messy (empty text, unknown SKU, odd order id).
// Ctrl+C prints a scoreboard: how many tickets your program handled while you weren't touching it.

import { createServer } from "node:http";
import { readFileSync, appendFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CODE = "T-MOCK-0001";
const PORT = 8787;
const INTERVAL = process.argv.includes("--fast") ? 2000 : 20000;

const csv = (f) => {
  const [head, ...rows] = readFileSync(join(HERE, "data", f), "utf8").trim().split(/\r?\n/);
  const keys = head.split(",");
  return rows.map((r) => Object.fromEntries(r.split(",").map((v, i) => [keys[i], v])));
};
const products = csv("products.csv");
const orders = csv("orders.csv");
const returns = csv("returns.csv");

const texts = [
  "I want to return my jeans, they're too small", "니트가 너무 작아서 반품하고 싶어요",
  "Where is my order? It's been 6 days", "배송 언제 와요?", "Can I exchange the boots for 260?",
  "Is the wool coat true to size?", "환불 언제 되나요?", "The color is different from the photo",
  "What size should I get for the slim knit? I'm usually M", "사이즈 교환 가능한가요? 부츠가 작아요",
  "I got charged twice for my order", "소매에 얼룩이 있어요",
];
const tickets = [];
const drafts = new Map();
let n = 0;
function newTicket() {
  n++;
  const o = orders[Math.floor(Math.random() * orders.length)];
  const t = { ticket_id: `T-${n}`, received_at: new Date().toISOString(), order_id: o.order_id, sku: o.sku,
    text: texts[Math.floor(Math.random() * texts.length)] };
  const roll = Math.random();
  if (roll < 0.04) t.text = "";
  else if (roll < 0.07) t.sku = "LM-999";
  else if (roll < 0.10) t.order_id = "unknown";
  tickets.push(t);
}
for (let i = 0; i < 5; i++) newTicket();
setInterval(newTicket, INTERVAL);

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.headers.authorization !== `Bearer ${CODE}`) return send(res, 401, { code: "BAD_TEAM_CODE" });
  const r = Math.random();
  if (r < 0.05) return send(res, 429, { code: "RATE_LIMITED" }, { "retry-after": "3" });
  if (r < 0.07) return send(res, 500, { code: "SERVER_ERROR" });

  if (req.method === "GET" && url.pathname === "/api/state")
    return send(res, 200, { status: "RUNNING", team: { name: "mock-team" }, tickets_total: tickets.length, drafts_received: drafts.size });
  if (req.method === "GET" && url.pathname === "/api/products") return send(res, 200, { products });
  if (req.method === "GET" && url.pathname === "/api/tickets") {
    const after = url.searchParams.get("after");
    const idx = after ? tickets.findIndex((t) => t.ticket_id === after) : -1;
    return send(res, 200, { tickets: tickets.slice(idx + 1) });
  }
  const m = url.pathname.match(/^\/api\/orders\/(\w+)$/);
  if (req.method === "GET" && m) {
    const o = orders.find((x) => x.order_id === m[1]);
    if (!o) return send(res, 404, { code: "ORDER_NOT_FOUND" });
    return send(res, 200, { order: o, return_request: returns.find((x) => x.order_id === o.order_id) ?? null });
  }
  if (req.method === "POST" && url.pathname === "/api/drafts") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      let d;
      try { d = JSON.parse(body); } catch { return send(res, 400, { code: "BAD_JSON" }); }
      if (!tickets.some((t) => t.ticket_id === d.ticket_id)) return send(res, 404, { code: "TICKET_NOT_FOUND" });
      if (!d.category || typeof d.reply !== "string") return send(res, 400, { code: "MISSING_FIELDS", need: ["ticket_id", "category", "reply", "needs_human"] });
      drafts.set(d.ticket_id, { ...d, at: new Date().toISOString() });
      appendFileSync(join(HERE, "data", "drafts_received.jsonl"), JSON.stringify(drafts.get(d.ticket_id)) + "\n");
      send(res, 200, { ok: true });
    });
    return;
  }
  send(res, 404, { code: "NO_SUCH_ENDPOINT" });
}).listen(PORT, () => console.log(`LUMEN mock on http://localhost:${PORT}  (team code ${CODE}, new ticket every ${INTERVAL / 1000}s)`));

process.on("SIGINT", () => {
  const handled = tickets.filter((t) => drafts.has(t.ticket_id)).length;
  const human = [...drafts.values()].filter((d) => d.needs_human).length;
  console.log(`\n=== Scoreboard ===\nTickets: ${tickets.length} · drafts received: ${handled} (${Math.round((100 * handled) / tickets.length)}%) · flagged for a human: ${human}`);
  process.exit(0);
});
