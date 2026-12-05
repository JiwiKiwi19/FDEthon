import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

if (!process.env.STRATA_URL || !process.env.STRATA_CODE) {
  try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch {}
}
const { STRATA_URL, STRATA_CODE } = process.env;
const get = async (path) => {
  const r = await fetch(`${STRATA_URL}${path}`, { headers: { authorization: `Bearer ${STRATA_CODE}` } });
  const body = await r.text();
  if (!r.ok) throw new Error(`${path} -> ${r.status} ${body}`);
  return JSON.parse(body);
};

const outDir = process.argv[2] ?? process.cwd();
const [past, cur] = await Promise.all([
  Promise.all(['s22', 's23', 's24', 's25'].map((id) => get(`/api/years/${id}/state`).then((s) => s.outcome))),
  get('/api/state'),
]);
const p = cur.pnl;
const cols = [...past, p];
const subs = [['채널 수수료', 'commission'], ['판관비', 'fixed_cost'], ['물류비', 'logistics_cost'], ['검품비', 'inspection_cost'], ['발주비', 'order_cost'], ['반품 처리비', 'return_handling']];
const etc = ['reservation_cancel_cost', 'rebalance_cost', 'dual_factory_cost', 'preorder_cost', 'recall_loss', 'finance_cost'];
const sum = (o, ks) => ks.reduce((a, k) => a + (o[k] ?? 0), 0);
const other = (o) => o.net_revenue - o.cogs - o.ad_spend - o.fixed_line_cost - o.writedown - o.operating_profit;
const gp = (o) => o.net_revenue - o.cogs;

// [label, fn(o), kind (m=money, r=ratio, u=units), only26]
const rows = [
  ['순매출', (o) => o.net_revenue, 'm'],
  ['매출원가', (o) => o.cogs, 'm'],
  ['매출총이익', gp, 'm'],
  ['매출총이익률', (o) => gp(o) / o.net_revenue, 'r'],
  ['광고비', (o) => o.ad_spend, 'm'],
  ['기존 라인 비용(캐리오버·베이직·ACC)', (o) => o.fixed_line_cost, 'm'],
  ['기타 영업비용', other, 'm'],
  ...subs.map(([l, k]) => ['  └ ' + l, (o) => o[k], 'm', true]),
  ['  └ 기타(예약취소·재배분·이중공장·리콜·금융 등)', (o) => sum(o, etc), 'm', true],
  ['  └ 미분류 차이', (o) => other(o) - sum(o, subs.map((s) => s[1])) - sum(o, etc), 'm', true],
  ['재고 평가손', (o) => o.writedown, 'm'],
  ['영업이익', (o) => o.operating_profit, 'm'],
  ['영업이익률', (o) => o.operating_profit / o.net_revenue, 'r'],
  ['시즌 말 재고(장)', (o) => o.ending_inventory_units, 'u'],
];
const fmt = {
  m: (v) => (v < 0 ? '−' : '') + (Math.abs(v) / 1e8).toFixed(1),
  r: (v) => (v < 0 ? '−' : '') + Math.abs(v * 100).toFixed(1) + '%',
  u: (v) => Math.round(v).toLocaleString('en-US'),
};
const cell = (r, i, f) => (r[3] && i < 4 ? '' : f(r[1](cols[i])));

const kst = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' });
const heads = ['항목', '22FW', '23FW', '24FW', '25FW', '26FW(예상)'];
const md = [
  '# 시즌별 손익계산표 (22FW~25FW 실적 · 26FW 예상)',
  '',
  `기준: ${kst} KST 생성, 26FW는 확정 ${p.confirmed?.locked_day ?? cur.confirmed?.locked_day}일까지 반영한 시즌 끝 예상, 금액 단위 억원·부가세 제외`,
  '',
  `| ${heads.join(' | ')} |`,
  `|${heads.map((_, i) => (i ? '---:' : '---')).join('|')}|`,
  ...rows.map((r) => `| ${r[0]} | ${cols.map((_, i) => cell(r, i, fmt[r[2]])).join(' | ')} |`),
  '',
  "- 지난 시즌은 API가 7개 항목만 제공하므로 수수료·물류·판관비 등은 '기타 영업비용'으로 역산했습니다 (순매출 − 매출원가 − 광고비 − 기존 라인 비용 − 재고 평가손 − 영업이익).",
  '- 출처: 22FW~25FW 실적은 `/api/years/{s22..s25}/state`의 `outcome`, 26FW 예상은 `/api/state`의 `pnl`.',
].join('\n');
const csv = '﻿' + [heads.join(','), ...rows.map((r) => [r[0].replace('  └ ', '└ '), ...cols.map((_, i) => cell(r, i, (v) => v))].join(','))].join('\n') + '\n';

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, '4년_손익계산표.md'), md + '\n');
writeFileSync(join(outDir, '4년_손익계산표.csv'), csv);
console.log(md);
