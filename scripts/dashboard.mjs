// 순매출 모니터링 대시보드 (로컬 전용). 사용: node scripts/dashboard.mjs [--port N]
// /api/live 는 서버에서 /api/state 를 대신 호출하고 필요한 필드만 돌려준다 (토큰은 브라우저로 나가지 않음).
import { readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';

const ROOT = new URL('..', import.meta.url).pathname;
const SNAP = ROOT + 'monitor/snapshots.jsonl';

for (const line of readFileSync(ROOT + '.env', 'utf8').split('\n')) {
  const m = line.match(/^(\w+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}
const { STRATA_URL, STRATA_CODE } = process.env;
const pi = process.argv.indexOf('--port');
const PORT = pi > 0 ? Number(process.argv[pi + 1]) : 4321;

async function live() {
  const res = await fetch(STRATA_URL + '/api/state', { headers: { Authorization: 'Bearer ' + STRATA_CODE } });
  if (!res.ok) throw new Error('state ' + res.status);
  const s = await res.json();
  const b = s.pnl.base;
  return {
    at: new Date().toISOString(),
    turn: s.game.turn_index,
    next: s.game.next_turn,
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
}

const history = () => (existsSync(SNAP) ? readFileSync(SNAP, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

const send = (res, code, type, body) => { res.writeHead(code, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store' }); res.end(body); };

createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  try {
    if (p === '/') return send(res, 200, 'text/html', PAGE);
    if (p === '/api/live') return send(res, 200, 'application/json', JSON.stringify(await live()));
    if (p === '/api/history') return send(res, 200, 'application/json', JSON.stringify(history()));
    send(res, 404, 'text/plain', 'not found');
  } catch (e) {
    send(res, 502, 'application/json', JSON.stringify({ error: e.message }));
  }
}).listen(PORT, '127.0.0.1', () => console.log(`대시보드: http://127.0.0.1:${PORT}`));

const PAGE = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>순매출 모니터</title>
<style>
body{font-family:-apple-system,"Apple SD Gothic Neo",sans-serif;margin:24px;background:#f6f7f9;color:#1c2330}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 8px}
.sub{color:#5b6677;font-size:13px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-top:16px}
.kpi{background:#fff;border-radius:8px;padding:12px 14px;box-shadow:0 1px 2px #0001}
.kpi .l{font-size:12px;color:#5b6677}.kpi .v{font-size:22px;font-weight:600;margin:2px 0}.kpi .d{font-size:12px}
.up{color:#0a7d3b}.down{color:#c0392b}.flat{color:#8a93a1}
.card{background:#fff;border-radius:8px;padding:12px;box-shadow:0 1px 2px #0001}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{text-align:left;padding:5px 8px;border-bottom:1px solid #eef0f3}
tr.chg td{background:#fff4c2;font-weight:600}
svg{width:100%;height:auto}.lg{font-size:12px;margin-top:6px}
.err{color:#c0392b}
</style></head><body>
<h1>순매출 모니터</h1>
<div class="sub" id="meta">불러오는 중…</div>
<div class="kpis" id="kpis"></div>
<h2>순매출 · 영업이익 추이</h2>
<div class="card"><svg id="chart" viewBox="0 0 800 280"></svg>
<div class="lg"><span style="color:#2563eb">■</span> 순매출 &nbsp; <span style="color:#e67e22">■</span> 영업이익 (단위: 억)</div></div>
<h2>현재 정책 <span class="sub">(노란색 = 직전 스냅샷 대비 변경)</span></h2>
<div class="card"><table id="levers"></table></div>
<script>
const eok = (n) => (n / 1e8).toFixed(2) + '억';
const KPIS = [['net_revenue','순매출',eok],['gross_sales','총매출',eok],['operating_profit','영업이익',eok],
  ['cash_min','최저 현금',eok],['units_sold','판매 수량',(n)=>n.toLocaleString()+'개']];
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));

function delta(k, cur, prev) {
  if (!prev) return '<span class="flat">이전 스냅샷 없음</span>';
  const d = cur[k] - prev[k];
  if (d === 0) return '<span class="flat">변화 없음</span>';
  const txt = k === 'units_sold' ? d.toLocaleString() : (d / 1e8).toFixed(2) + '억';
  return '<span class="' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '▲ +' : '▼ ') + txt + '</span>';
}

function chart(rows) {
  const svg = document.getElementById('chart');
  if (rows.length < 2) { svg.innerHTML = '<text x="20" y="40">스냅샷이 2개 이상 쌓이면 표시됩니다</text>'; return; }
  const W = 800, H = 280, L = 60, R = 16, T = 12, B = 28;
  const vals = rows.flatMap((r) => [r.net_revenue, r.operating_profit]);
  const lo = Math.min(...vals, 0), hi = Math.max(...vals);
  const x = (i) => L + (i / (rows.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  let s = '';
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((hi - lo) * i) / 4;
    s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#e5e8ed"/>'
      + '<text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" font-size="11" text-anchor="end" fill="#5b6677">' + (v / 1e8).toFixed(1) + '</text>';
  }
  const t = (r) => new Date(r.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  s += '<text x="' + L + '" y="' + (H - 8) + '" font-size="11" fill="#5b6677">' + t(rows[0]) + '</text>'
    + '<text x="' + (W - R) + '" y="' + (H - 8) + '" font-size="11" text-anchor="end" fill="#5b6677">' + t(rows.at(-1)) + '</text>';
  for (const [k, c] of [['net_revenue', '#2563eb'], ['operating_profit', '#e67e22']]) {
    s += '<polyline fill="none" stroke="' + c + '" stroke-width="2" points="' + rows.map((r, i) => x(i) + ',' + y(r[k])).join(' ') + '"/>';
    s += rows.map((r, i) => '<circle cx="' + x(i) + '" cy="' + y(r[k]) + '" r="3" fill="' + c + '"><title>' + t(r) + ' ' + eok(r[k]) + '</title></circle>').join('');
  }
  svg.innerHTML = s;
}

async function refresh() {
  try {
    const [cur, hist] = await Promise.all([fetch('/api/live').then((r) => r.json()), fetch('/api/history').then((r) => r.json())]);
    if (cur.error) throw new Error(cur.error);
    const prev = hist.at(-1) && hist.at(-1).net_revenue === cur.net_revenue && JSON.stringify(hist.at(-1).levers) === JSON.stringify(cur.levers) ? hist.at(-2) : hist.at(-1);
    document.getElementById('meta').innerHTML = '현재 <b>' + cur.turn + '턴</b> · 다음 확정: <b>' + esc(cur.next?.label ?? '-') + '</b>'
      + (cur.next?.at ? ' (' + esc(cur.next.at) + ')' : '') + ' · 갱신 ' + new Date().toLocaleTimeString('ko-KR') + ' (60초마다 자동 갱신)';
    document.getElementById('kpis').innerHTML = KPIS.map(([k, label, f]) =>
      '<div class="kpi"><div class="l">' + label + '</div><div class="v">' + f(cur[k]) + '</div><div class="d">' + delta(k, cur, prev) + '</div></div>').join('');
    chart(hist);
    document.getElementById('levers').innerHTML = '<tr><th>정책</th><th>값</th><th>직전</th></tr>' + Object.entries(cur.levers).map(([k, v]) => {
      const pv = prev?.levers?.[k], ch = prev && JSON.stringify(pv) !== JSON.stringify(v);
      return '<tr' + (ch ? ' class="chg"' : '') + '><td>' + esc(k) + '</td><td>' + esc(v) + '</td><td>' + (ch ? esc(pv) : '') + '</td></tr>';
    }).join('');
  } catch (e) {
    document.getElementById('meta').innerHTML = '<span class="err">불러오기 실패: ' + esc(e.message) + '</span>';
  }
}
refresh();
setInterval(refresh, 60000);
</script></body></html>`;
