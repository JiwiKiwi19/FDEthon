// node server.mjs -> http://localhost:5173
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { loadData } from './src/data.mjs';
import { decide, styleSeries } from './src/engine.mjs';
import { buildTree } from './src/tree.mjs';
import { forecast, fundItems } from './src/cash.mjs';
import { execute, recentActions } from './src/execute.mjs';

const PORT = 5173;
const CYCLE_MINUTES = +process.env.CYCLE_MINUTES || 60;
const won = n => Math.round(n).toLocaleString('ko-KR') + '원';

// 메모리 상태(재시작하면 초기화). 실행/거절된 항목은 (스타일:종류) 기준으로 재계산해도 유지된다.
const state = { mode: 'manual', cashFloor: null, safetyDays: 14, items: new Map(), commitments: [], data: null, result: null, fcst: null, floor: 0, computedAt: null, tree: null };

function base() {
  const d = state.data;
  const inventoryCost = state.result.styles.reduce((a, s) => a + s.stock * s.unitCost, 0);
  return { cash: d.cash, channels: d.channels, channelSales: d.channelSales, inbound: d.inbound, styles: d.master.styles, asOf: state.result.asOf,
    commitments: state.commitments, inbound1109Paid: process.env.INBOUND_1109_PAID !== 'false', inventoryCost };
}

// 예측 + 자금 제약: 승인 가능한 추가생산을 점수순으로 현금 하한 안에서만 '승인대기'로 남기고 나머지는 '자금보류'
function refresh() {
  const b = base();
  state.fcst = forecast(b);
  state.floor = state.cashFloor ?? state.fcst.fixedOutflow * 60; // 기본 하한 = 고정유출 60일분
  const cand = [...state.items.values()].filter(i => i.type === 'REORDER' && ['pending', 'hold_cash'].includes(i.status));
  const ok = fundItems(cand, b, state.floor);
  for (const i of cand) {
    i.status = ok.has(i.id) ? 'pending' : 'hold_cash';
    i.note = i.status === 'hold_cash' ? `자금 보류: 원가 ${won(i.cost)}을 쓰면 예측 최저 잔액이 현금 하한 ${won(state.floor)} 아래로 내려감.` : '';
  }
}

function run(item, mode) {
  execute(item, { mode });
  item.status = 'executed';
  if (item.cost) state.commitments.push({ date: state.result.asOf, amount: item.cost }); // 가정: 발주 시점에 원가 전액 지급
}

function compute() {
  state.data = loadData();
  const asOf = [...state.data.sales, ...state.data.inventory].reduce((m, r) => r.date > m ? r.date : m, '');
  state.result = decide(state.data, { asOf, safetyDays: state.safetyDays });
  state.tree = buildTree(state.data, state.result, { asOf });
  const fresh = new Map();
  for (const s of state.result.styles) {
    const row = { style: s.style, name: s.name, qty: s.qty, cost: s.cost, score: s.score, options: s.options.filter(o => o.alloc).map(o => ({ option: o.option, qty: o.alloc })) };
    const mk = (type, reason, status) => {
      const id = `${s.style}:${type}`;
      fresh.set(id, { ...row, id, type, reason, status: ['executed', 'rejected'].includes(state.items.get(id)?.status) ? state.items.get(id).status : status, note: '' });
    };
    if (s.type === 'REORDER' || s.type === 'STOP') mk(s.type, s.reason, 'pending');
    for (const a of s.alerts) mk(a.type, a.reason, 'info');
  }
  state.items = fresh;
  refresh();
  state.computedAt = new Date().toISOString();
  if (state.mode === 'auto') {
    for (const i of state.items.values()) if (i.status === 'pending' && (i.type === 'REORDER' || i.type === 'STOP')) run(i, 'auto');
    refresh();
  }
}

function snapshot() {
  const items = [...state.items.values()];
  const n = t => items.filter(i => i.type === t).length;
  const f = state.fcst;
  return { mode: state.mode, asOf: state.result.asOf, seasonEnd: state.result.seasonEnd, cycleMinutes: CYCLE_MINUTES, computedAt: state.computedAt,
    settings: { cashFloor: state.floor, safetyDays: state.safetyDays, custom: state.cashFloor !== null },
    inbound1109Paid: base().inbound1109Paid,
    counts: { REORDER: n('REORDER'), STOP: n('STOP'), STOCKOUT: n('STOCKOUT'), SPIKE: n('SPIKE'), HOLD_CASH: items.filter(i => i.status === 'hold_cash').length },
    cash: { ...f, series: f.series },
    items, styles: state.result.styles.map(s => ({ style: s.style, name: s.name, type: s.type })) };
}

function styleDetail(id) {
  const s = state.result.styles.find(x => x.style === id);
  if (!s) return null;
  const ser = styleSeries(state.data, id, state.result.asOf);
  const spikes = [...new Set(s.options.flatMap(o => o.spikes.map(x => x.date)))];
  const outs = s.options.filter(o => o.flag === 'STOCKOUT').map(o => ({ label: `${o.color}/${o.size}`, days: o.outDays }));
  return { ...ser, spikes, outs, name: s.name, type: s.type, reason: s.reason, alerts: s.alerts,
    options: s.options.map(o => ({ color: o.color, size: o.size, share: o.share, velocity: o.velocity, last7: o.last7, stock: o.stock, flag: o.flag, alloc: o.alloc ?? null })) };
}

const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
const body = req => new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => r(b ? JSON.parse(b) : {})); });

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (req.method === 'GET') {
      if (p === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(readFileSync(new URL('./public/index.html', import.meta.url))); }
      if (p === '/api/state') return json(res, 200, snapshot());
      if (p === '/api/tree') return json(res, 200, state.tree);
      if (p === '/api/actions') return json(res, 200, recentActions(20));
      if (p.startsWith('/api/style/')) { const d = styleDetail(decodeURIComponent(p.slice(11))); return d ? json(res, 200, d) : json(res, 404, { error: '없는 스타일' }); }
      return json(res, 404, { error: 'not found' });
    }
    // 다른 사이트에서 날아온 POST 차단
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1):5173$/.test(origin)) return json(res, 403, { error: 'origin' });
    const b = await body(req);
    if (p === '/api/mode') { if (!['auto', 'manual'].includes(b.mode)) return json(res, 400, { error: 'mode' }); state.mode = b.mode; return json(res, 200, { mode: state.mode }); }
    if (p === '/api/recalc') { compute(); return json(res, 200, snapshot()); }
    if (p === '/api/settings') {
      if (b.cashFloor !== undefined) state.cashFloor = b.cashFloor === null ? null : +b.cashFloor;
      if (b.safetyDays !== undefined) state.safetyDays = +b.safetyDays;
      compute(); return json(res, 200, snapshot());
    }
    const m = p.match(/^\/api\/items\/(.+)\/(approve|reject)$/);
    if (m) {
      const item = state.items.get(decodeURIComponent(m[1]));
      if (!item || !['pending', 'hold_cash'].includes(item.status)) return json(res, 409, { error: '처리할 수 없는 상태' });
      if (m[2] === 'reject') item.status = 'rejected';
      else { refresh(); if (item.status !== 'pending') return json(res, 409, { error: item.note }); run(item, 'manual'); refresh(); }
      return json(res, 200, snapshot());
    }
    json(res, 404, { error: 'not found' });
  } catch (e) { json(res, 500, { error: String(e.message) }); }
}).listen(PORT, '127.0.0.1', () => console.log(`대시보드: http://127.0.0.1:${PORT}`));

compute();
setInterval(compute, CYCLE_MINUTES * 60_000);
