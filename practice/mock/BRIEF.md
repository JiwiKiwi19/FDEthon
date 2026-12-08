# Mock FDEthon: client brief (open this at T+0 only)

**Client:** LUMEN, an online fashion brand in Seoul (fictional; synthetic data)
**Your role:** an FDE team dispatched to LUMEN
**Format:** same timing as the real FDEthon (about 3 hours to submit, then a 9-minute pitch)

---

> **From: Head of Operations, LUMEN**
>
> "Our return rate is killing our margins and my CS team of four is buried in tickets.
> We want an AI chatbot on our website that answers customer questions.
> Can you build it today?"

## What you have
- `data/products.csv`: 10 products
- `data/orders.csv`: 600 orders from the last 45 days
- `data/returns.csv`: return requests, with the customer's own words
- **LUMEN's live system as an HTTP API.** Start it with `node lumen_server.mjs`. Copy `.env.example` to `.env`. Every call needs the header `Authorization: Bearer <STRATA_CODE>`. The endpoints are listed at the top of `lumen_server.mjs`: read the state, fetch new tickets, look up orders, post reply drafts. Like a real API, it sometimes returns 429 (wait for `Retry-After`) or 500.
- In the last phase, your program has to work through incoming tickets **unattended for 15 minutes**. When you stop the server with Ctrl+C, it prints a scoreboard.
- The client, for one **20-minute interview** at T+25 (your mentor plays them in chat)

## Timeline (mirrors Dec 5)
| Clock | Real event | What happens |
|---|---|---|
| T+0:00 | 13:15 | Brief revealed. Read it, look at the data, write your interview questions |
| T+0:25 | 13:40 | 20-min client interview |
| T+0:45 | ~14:00 | **Reframe + scope written down** (template below). Scope is now frozen. |
| T+2:15 | 15:30 | Feature freeze. Only fixes, robustness and handover from here |
| T+2:30 | 15:45 | Restart `lumen_server.mjs` fresh, start your program, hands off for 15 min |
| T+3:00 | 16:15 | Submit: link/repo + 1-page HANDOVER.md |
| T+3:20 | 16:35 | 9-minute pitch (recorded on your phone) |

## 2-hour short version (Dec 4)
| Clock | What happens |
|---|---|
| T+0:00 | Read the brief + skim all 3 CSVs (what does each column mean?). Write interview questions. |
| T+0:10 | 15-min client interview (in chat) |
| T+0:25 | Fill in the 6 lines below and send them to the client. Scope frozen. |
| T+0:35 | Build: adapt `../day2/agent.mjs` to your scope |
| T+1:15 | Feature freeze. Fresh server + agent, hands off 10 min. Write HANDOVER.md meanwhile. |
| T+1:35 | Prepare the pitch (outline only) |
| T+1:45 | 9-min pitch: time yourself out loud, send the outline + your time |
| T+1:55 | Debrief |

## Reframe + scope template (fill in at T+0:45, max 6 lines)
1. **They asked for:** …
2. **The real problem is:** … **because** (evidence from interview/data): …
3. **The user is:** … **and their pain is:** …
4. **We will build:** … (one sentence)
5. **We will NOT build:** … (and why)
6. **We'll know it worked when:** (a number LUMEN cares about) …
