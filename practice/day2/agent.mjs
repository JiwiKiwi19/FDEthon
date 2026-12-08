// LUMEN support agent: polls new tickets, decides a category, drafts a reply, sends it back.
// Run:  node agent.mjs      (needs the mock server running: node ../mock/lumen_server.mjs)
// Node 22, no packages. Settings come from .env: STRATA_URL, STRATA_CODE, GEMINI_API_KEY (optional), GEMINI_MODEL (optional)

import { readFileSync, existsSync } from "node:fs";

// ── 1. Settings from .env ──────────────────────────────────────────────
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const URL = (process.env.STRATA_URL || "").replace(/\/+$/, "");
const CODE = process.env.STRATA_CODE || "";
const GEMINI_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const POLL_MS = 10_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toLocaleTimeString("en-GB");

// ── 2. One safe way to call the server (handles 401 / 404 / 429 / 500 / network) ──
async function api(method, path, body) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(URL + path, {
        method,
        headers: { Authorization: `Bearer ${CODE}`, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 401) { console.error("401: the server doesn't accept our team code. Check STRATA_CODE in .env."); process.exit(1); }
      if (res.status === 429) { const s = Number(res.headers.get("retry-after")) || 5; console.log(`  (429 rate limited, waiting ${s}s)`); await sleep(s * 1000); continue; }
      if (res.status >= 500) { console.log(`  (${res.status} server error, retry ${attempt}/5 in 5s)`); await sleep(5000); continue; }
      return { status: res.status, data: await res.json().catch(() => ({})) };
    } catch (err) {
      console.log(`  (network problem: ${err.name}, retry ${attempt}/5 in 5s)`);
      await sleep(5000);
    }
  }
  throw new Error(`${method} ${path} failed 5 times`);
}

// ── 3. Deciding: keyword rules first ───────────────────────────────────
const RULES = [
  ["refund", /refund|환불|charged|결제|돈/i],
  ["size", /size|사이즈|작아|small|tight|exchange|교환|fit/i],
  ["delivery", /deliver|배송|where is my order|shipping|언제 와/i],
  ["defect", /stain|얼룩|color|색상|broken|damaged|불량/i],
];
const isKorean = (t) => /[가-힣]/.test(t);
const TEMPLATES = {
  size: ["Thanks for reaching out! We're sorry about the fit. Our team will check the size details and help you with an exchange or return.", "문의 감사합니다! 사이즈가 맞지 않아 죄송합니다. 담당자가 사이즈 정보를 확인하고 교환·반품을 도와드리겠습니다."],
  delivery: ["Thanks for your patience! We're checking the status of your order and will update you shortly.", "기다려 주셔서 감사합니다! 주문 배송 상태를 확인해서 곧 안내드리겠습니다."],
  defect: ["We're sorry the item didn't arrive as expected. Could you send us a photo? Our team will review it.", "상품이 기대와 달라 죄송합니다. 사진을 보내주시면 담당자가 확인하겠습니다."],
  refund: ["Thanks for contacting us. A team member will review your payment question and get back to you.", "문의 감사합니다. 결제 관련 내용은 담당자가 확인 후 연락드리겠습니다."],
  other: ["Thanks for your message! A team member will get back to you soon.", "문의 감사합니다! 담당자가 곧 답변드리겠습니다."],
};
const template = (cat, text) => TEMPLATES[cat][isKorean(text) ? 1 : 0];

// ── 4. Deciding: Gemini only when no rule matched ──────────────────────
async function askGemini(text) {
  const prompt = `You help the customer support team of LUMEN, an online fashion shop.
Classify this ticket as one of: size, delivery, defect, refund, other.
Write a short polite reply in the customer's language. Never promise a refund, a discount or a delivery date.
Return only JSON: {"category": "...", "reply": "..."}
Ticket: ${JSON.stringify(text)}`;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": GEMINI_KEY },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const out = JSON.parse((await res.json()).candidates?.[0]?.content?.parts?.[0]?.text ?? "");
  if (!TEMPLATES[out.category] || typeof out.reply !== "string" || !out.reply.trim()) throw new Error("Gemini returned junk");
  return out;
}

// ── 5. Handle one ticket ───────────────────────────────────────────────
const stats = { rule: 0, gemini: 0, fallback: 0, errors: 0 };
let knownSkus = new Set();

async function handle(t) {
  const text = (t.text || "").trim();
  let category, reply, decidedBy, needsHuman = false, why = [];

  if (!text) { why.push("empty text"); }
  if (!knownSkus.has(t.sku)) { why.push(`unknown sku ${t.sku}`); }
  const order = await api("GET", `/api/orders/${encodeURIComponent(t.order_id ?? "")}`);
  if (order.status === 404) { why.push(`unknown order ${t.order_id}`); }

  const rule = text && RULES.find(([, re]) => re.test(text));
  if (rule) {
    [category, decidedBy] = [rule[0], "rule"];
    reply = template(category, text);
  } else if (text && GEMINI_KEY) {
    try { ({ category, reply } = await askGemini(text)); decidedBy = "gemini"; }
    catch (err) { console.log(`  (Gemini failed: ${err.message})`); }
  }
  if (!category) { [category, decidedBy] = ["other", "fallback"]; reply = template("other", text); why.push("no confident category"); }

  if (category === "refund") why.push("money involved");
  if (/will refund|refunded|환불해 ?드리|환불 ?처리해/i.test(reply)) why.push("reply mentions a refund");
  needsHuman = why.length > 0;
  stats[decidedBy]++;

  const posted = await api("POST", "/api/drafts", { ticket_id: t.ticket_id, category, reply, needs_human: needsHuman });
  const ok = posted.status === 200 ? "" : ` POST FAILED ${posted.status} ${posted.data?.code ?? ""}`;
  console.log(`${now()}  ${t.ticket_id.padEnd(6)} ${category.padEnd(8)} by=${decidedBy.padEnd(8)} human=${needsHuman}${why.length ? ` (${why.join(", ")})` : ""}${ok}`);
}

// ── 6. Main loop: forever, never crash on one ticket ───────────────────
console.log(`LUMEN agent starting. Server ${URL}, Gemini ${GEMINI_KEY ? `on (${GEMINI_MODEL})` : "off (rules only)"}`);
const products = await api("GET", "/api/products");
knownSkus = new Set((products.data.products || []).map((p) => p.sku));
let lastId = null;
setInterval(() => console.log(`--- ${now()} stats: rules ${stats.rule}, gemini ${stats.gemini}, fallback ${stats.fallback}, errors ${stats.errors}`), 60_000);

while (true) {
  try {
    const { data } = await api("GET", `/api/tickets${lastId ? `?after=${lastId}` : ""}`);
    for (const t of data.tickets || []) {
      try { await handle(t); }
      catch (err) { stats.errors++; console.log(`${now()}  ${t.ticket_id} SKIPPED: ${err.message}`); }
      lastId = t.ticket_id;
    }
  } catch (err) {
    console.log(`${now()}  (couldn't fetch tickets: ${err.message}, will try again)`);
  }
  await sleep(POLL_MS);
}
