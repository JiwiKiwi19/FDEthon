Copy everything below the line into a new Claude Code session opened in this folder (~/interview/FDEthon/day2).

---

Build `agent.mjs` in this folder: Node 22, no npm packages (use built-in `fetch`). Keep it in one file, under about 150 lines, and readable by a beginner, with short comments.

**Context:** a practice client server (LUMEN, an online fashion shop) runs at STRATA_URL. Every request needs the header `Authorization: Bearer <STRATA_CODE>`. Read STRATA_URL, STRATA_CODE and GEMINI_API_KEY from `.env` (parse it yourself, no dotenv). The endpoints are documented at the top of `../mock/lumen_server.mjs`. Read that file first.

**Input:** new support tickets from `GET /api/tickets?after=<last ticket id>`, checked every 10 seconds, forever.

**Output:** for each ticket, `POST /api/drafts` with:
- `category`: one of size / delivery / defect / refund / other
- `reply`: a short, polite draft reply in the customer's language (Korean or English)
- `needs_human`: true if it involves money (refund, double charge), the text is empty, or the SKU/order is unknown

**How to decide the category:**
1. First, keyword rules (e.g. size/사이즈/작아요 → size; 배송/where is my order → delivery; 환불/refund/charged → refund; 얼룩/stain/color → defect).
2. Only if no rule matches, and GEMINI_API_KEY is set, ask Gemini (REST API, a current fast "flash" model) to return JSON {category, reply}. If Gemini fails or returns junk, use category "other" and `needs_human: true`.
3. Count how many tickets were decided by rules vs Gemini vs fallback, and print it every minute.

**It must NOT crash on:** empty text, unknown SKU, unknown order (404), HTTP 429 (wait the Retry-After seconds), HTTP 500 or network errors (wait 5s, retry), 401 (print a clear "check STRATA_CODE" message and stop), or bad JSON from Gemini. One bad ticket gets logged and skipped. The loop keeps going.

**Logging:** one line per ticket: time, ticket id, category, decided-by (rule/gemini/fallback), needs_human.

**Never** let a reply promise a refund or a specific delivery date.

When done, tell me exactly how to run it, and don't run anything that sends data anywhere other than localhost and the Gemini API.
