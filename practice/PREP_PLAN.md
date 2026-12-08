# FDEthon prep plan: Nov 29 → Dec 5

## What the event actually is (from the official site)
- **Real build time is about 3 hours, not 8.** Brief revealed 13:15 → client interview 13:40 → **submit by 16:15** → 9 finalists → **9-min pitch** from 16:35.
- Client: **STRATA, a fictional fashion company**, synthetic data. Teams of 1–3.
- "**Not a coding competition.**" Tagline: *don't trust the problem the customer states; redefine the real problem.*
- Judged by current FDEs on: **problem reframing · evidence · link to customer outcome · scope choice under time · working result + your decision process · handover · pitch.** The exact rubric is revealed on the day.
- **Late in the event your program runs automatically, unattended, for a while.** The prep kit checks laptop sleep and connection drops. → It must not crash.
- AI tools and your own code are allowed. Node.js 22+ required (you have v22.11 ✓).

**What this means for you:** reframing, scoping and pitching are about half the score. Coding speed isn't. Your edge is the clinic-project instinct; your risks are jumping to solutions and rambling.

---

## Daily habit (5 min, every day)
Record a **60-second voice memo** on your phone: Pain → Fix → Proof, about any project. Listen back once. Cut every sentence that doesn't serve one of the three.

## 5-day course (tutor-led, ~60–90 min a day unless noted)
| Day | Date | Lesson | You finish the day with |
|---|---|---|---|
| 1 | Sun Nov 29–Mon Nov 30 | **Think like an FDE:** stated vs real problem, discovery questions | A question bank you can use without notes |
| 2 | Tue Dec 1 | **Build the core:** call an API from Node, add an LLM, make a loop that doesn't crash (uses `mock/lumen_server.mjs`) | A working mini agent |
| 3 | Wed Dec 2 | **Reframe, scope, evidence, handover, pitch:** turn interview notes into a 6-line plan and a 9-min story | Your templates, practised once |
| 4 | Thu Dec 3 | **FULL MOCK** (~3.5 hrs, real timings, tutor plays the client) | A scored attempt |
| 5 | Fri Dec 4 | **Debrief + fix the 2 weakest areas + timed pitch rehearsal.** Pack, charge, sleep. | Ready for game day |

Every day: a 60-second Pain → Fix → Proof voice memo.
Team code: not received yet. When it arrives, run `node ready.mjs` in `~/INVENTIS/fdethon-setup` (the README asks for this before Dec 4 midnight).

## Game-day playbook (Dec 5)
| Time | Do |
|---|---|
| before 12:30 | Eat lunch (not provided). Arrive. Laptop + charger. Phone hotspot as backup Wi-Fi. |
| 13:15–13:40 | Read the brief + data. **No code.** Write interview questions together. |
| 13:40 | Interview. One person asks, one writes **exact quotes and numbers** (these are your "evidence"). |
| ~14:00 | Write the 6-line reframe. Everyone agrees. **Scope frozen.** |
| 14:00–15:30 | Build the smallest thing that moves the client's number. Get something working end-to-end by 14:45. |
| 15:30 | **Feature freeze.** Robustness + handover only. |
| 16:00 | Submit (aim 15 minutes early). |
| 16:15–16:35 | If you're a finalist: rehearse the pitch once, out loud. |

## 9-minute pitch outline
1. **(1 min) What they asked vs. what's really wrong:** "STRATA asked for X. We found Y."
2. **(1 min) Evidence:** a client quote + one number from the data.
3. **(1 min) Scope decision:** what we chose NOT to build, and why.
4. **(3 min) Live demo:** one realistic case, start to finish.
5. **(1 min) Outcome:** which number moves and by roughly how much.
6. **(1 min) Handover:** how STRATA's team uses it Monday, its limits and risks.
7. **(1 min) Buffer / questions.**

## HANDOVER.md template (one page)
What it does · Who uses it and when · How to run it (3 commands max) · What it does NOT do · Known risks (and where a human must approve) · Next 3 steps.

## Unattended-run checklist
- One bad input never crashes the loop (`try/except` per item, log and skip).
- Write a log line per item processed, so you can show it worked.
- Handles empty text, unknown IDs and broken JSON.
- Laptop: sleep off, plugged in, lid open, notifications off.
- Private GitHub repo pushed before the auto-run (the organisers recommend it).

## Role suggestion
In a team with a stronger coder: you **lead the client side**. You run the interview, own the reframe/scope note, write the handover, and co-present. You also build one piece with an AI tool. Solo: same workflow, smaller scope.
