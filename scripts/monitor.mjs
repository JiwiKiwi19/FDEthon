// 확정 결과 모니터링: /api/state를 읽어 스냅샷을 쌓고, 직전 스냅샷 대비 정책 변경과 매출·이익 변화를 기록한다.
// 사용: node scripts/monitor.mjs            (1회)
//       node scripts/monitor.mjs --watch 5  (5분마다)
import { readFileSync, appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = ROOT + 'monitor/';
const SNAP = OUT + 'snapshots.jsonl';
const LOG = OUT + '변경이력.md';

for (const line of readFileSync(ROOT + '.env', 'utf8').split('\n')) {
  const m = line.match(/^(\w+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}
const { STRATA_URL, STRATA_CODE } = process.env;

const eok = (n) => (n / 1e8).toFixed(2) + '억';
const pct = (a, b) => (b ? ((a - b) / Math.abs(b) * 100).toFixed(1) + '%' : '-');

function lastSnapshot() {
  if (!existsSync(SNAP)) return null;
  const lines = readFileSync(SNAP, 'utf8').trim().split('\n');
  return JSON.parse(lines.at(-1));
}

async function once() {
  const res = await fetch(STRATA_URL + '/api/state', { headers: { Authorization: 'Bearer ' + STRATA_CODE } });
  if (!res.ok) throw new Error('state ' + res.status);
  const s = await res.json();
  const b = s.pnl.base;
  const snap = {
    at: new Date().toISOString(),
    turn: s.game.turn_index,
    next: s.game.next_turn?.label,
    levers: s.levers,
    net_revenue: b.net_revenue,
    gross_sales: s.pnl.gross_sales,
    operating_profit: b.operating_profit,
    ad_spend: b.ad_spend,
    reservation_cancel_cost: b.reservation_cancel_cost,
    writedown: b.writedown,
    cash_min: s.pnl.cash.min,
    units_sold: s.pnl.units.sold,
  };
  const prev = lastSnapshot();
  mkdirSync(OUT, { recursive: true });
  if (!existsSync(LOG)) writeFileSync(LOG, '# 변경 이력 · 확정 결과 모니터링\n\n목표: 시즌 매출(순매출) 최대. 기준 = 1턴 확정 예측.\n');

  const same = prev && prev.turn === snap.turn && prev.net_revenue === snap.net_revenue
    && JSON.stringify(prev.levers) === JSON.stringify(snap.levers);
  if (same) { console.log(`[${snap.at}] 변화 없음 · ${snap.turn}턴 · 순매출 ${eok(snap.net_revenue)}`); return; }

  appendFileSync(SNAP, JSON.stringify(snap) + '\n');
  const lines = [`\n## ${snap.at} · ${snap.turn}턴 확정 기준 (다음: ${snap.next ?? '-'})`];
  for (const k of ['net_revenue', 'gross_sales', 'operating_profit', 'ad_spend', 'reservation_cancel_cost', 'writedown', 'cash_min']) {
    const d = prev ? ` (직전 ${eok(prev[k])}, ${pct(snap[k], prev[k])})` : '';
    lines.push(`- ${k}: ${eok(snap[k])}${d}`);
  }
  lines.push(`- units_sold: ${snap.units_sold.toLocaleString()}${prev ? ` (직전 ${prev.units_sold.toLocaleString()})` : ''}`);
  if (prev) {
    const changed = Object.keys(snap.levers).filter((k) => JSON.stringify(snap.levers[k]) !== JSON.stringify(prev.levers[k]));
    lines.push(changed.length ? '- 바뀐 정책: ' + changed.map((k) => `${k} ${prev.levers[k]} → ${snap.levers[k]}`).join(', ') : '- 바뀐 정책: 없음');
    if (snap.net_revenue < prev.net_revenue) lines.push('- ⚠️ 순매출 하락 — 직전 변경을 되돌릴지 검토');
  } else {
    lines.push('- 현재 정책: ' + Object.entries(snap.levers).map(([k, v]) => `${k}=${v}`).join(', '));
  }
  appendFileSync(LOG, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}

const i = process.argv.indexOf('--watch');
await once();
if (i > 0) {
  const min = Number(process.argv[i + 1] || 5);
  setInterval(() => once().catch((e) => console.error(e.message)), min * 60_000);
}
