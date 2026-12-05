import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from '../src/data.mjs';
import { decide, addDays } from '../src/engine.mjs';
import { forecast, fundItems } from '../src/cash.mjs';

const ASOF = '2026-11-19';

// ---- 실제 CSV (알려진 사실) ----
const real = loadData();
const out = decide(real, { asOf: ASOF });
const by = name => out.styles.find(s => s.name === name);

test('블랙 비니: 급증(SPIKE) + 품절(STOCKOUT)', () => {
  const s = out.styles.find(x => x.style === 'ST26FAC001');
  const spike = s.alerts.find(a => a.type === 'SPIKE');
  assert.ok(spike && spike.reason.includes('2026-10-25'));
  const so = s.alerts.find(a => a.type === 'STOCKOUT');
  assert.ok(so && so.missed > 0);
  const bk = s.options.find(o => o.option === 'ST26FAC001-BK-FREE');
  assert.equal(bk.flag, 'STOCKOUT');
  assert.equal(bk.outDays, 25); // 10-26 ~ 11-19
});

test('MA-1 점퍼·하프집업 니트·케이블 머플러는 REORDER (MOQ 이상)', () => {
  for (const n of ['MA-1 점퍼', '하프집업 니트', '케이블 머플러']) {
    const s = by(n);
    assert.equal(s.type, 'REORDER', n);
    assert.ok(s.qty >= s.moq);
    assert.ok(s.stockDays < s.leadDays + 14);
  }
});

test('발마칸 코트·데님 트러커 재킷·니트 후드 집업은 STOP', () => {
  for (const n of ['발마칸 코트', '데님 트러커 재킷', '니트 후드 집업']) assert.equal(by(n).type, 'STOP', n);
  assert.ok(by('발마칸 코트').leftoverCost > 0);
});

test('리드타임은 옵션 마스터 reorder_lead_days가 스타일 마스터보다 김', () => {
  assert.equal(real.master.styles.ST26FAC001.leadDays, 63);
});

// ---- 작은 가짜 데이터로 규칙 검증 ----
function fake({ units, stock, inbound = [] }) {
  const dates = Array.from({ length: units.length }, (_, i) => addDays('2026-10-21', i)); // 마지막 = 11-19
  return {
    sales: dates.map((date, i) => ({ date, option: 'A-1', style: 'A', units: units[i] })),
    inventory: dates.map((date, i) => ({ date, option: 'A-1', style: 'A', onHand: stock[i] })),
    master: { seasonEnd: '2027-03-31', styles: { A: { id: 'A', name: '가짜', category: 'x', moq: 100, unitCost: 3000, price: 10000, leadDays: 30 } },
      options: [{ option: 'A-1', style: 'A', color: '블랙', size: 'M' }] },
    inbound,
  };
}
const flat = (n, v) => Array(n).fill(v);
const get = d => decide(d, { asOf: ASOF }).styles[0];

test('재고일수가 리드타임+14일보다 짧으면 REORDER, 수량은 속도x기간-재고', () => {
  const s = get(fake({ units: flat(30, 10), stock: flat(30, 100) }));
  assert.equal(s.type, 'REORDER');
  assert.equal(s.qty, 10 * 90 - 100); // min(잔여 132, 리드 30+60)=90일
  assert.equal(s.options[0].alloc, s.qty);
});

test('재고가 과하면 STOP + 시즌 말 잔여 수량', () => {
  const s = get(fake({ units: flat(30, 1), stock: flat(30, 1000) }));
  assert.equal(s.type, 'STOP');
  assert.equal(s.qty, 1000 - 132);
});

test('급증일은 중앙값x3으로 상한, 재고 0인 날은 속도에서 제외', () => {
  const u = flat(30, 10); u[28] = 600;
  const s = get(fake({ units: u, stock: flat(30, 5000) }));
  assert.ok(s.alerts.some(a => a.type === 'SPIKE'));
  assert.equal(s.velocity, (6 * 10 + 30) / 7); // 최근 7일 중 하루만 30으로 상한
  const st = flat(30, 5000); st[27] = 0; st[28] = 0; st[29] = 0;
  const v = get(fake({ units: flat(30, 10).map((x, i) => i >= 27 ? 0 : x), stock: st })).velocity;
  assert.equal(v, 10); // 품절일의 0은 수요가 아님
});

test('최근 14일 판매 0 + 재고 있음이면 DEAD', () => {
  const u = flat(30, 5).map((x, i) => i >= 16 ? 0 : x);
  const s = get(fake({ units: u, stock: flat(30, 50) }));
  assert.equal(s.options[0].flag, 'DEAD');
  assert.ok(s.alerts.some(a => a.type === 'DEAD'));
});

// ---- 현금 ----
test('현금 파일 잔액 항등식: 전일 잔액 + 유입 - 유출 = 잔액', () => {
  const c = real.cash;
  assert.equal(c.length, 31);
  for (let i = 1; i < c.length; i++) assert.equal(c[i - 1].balance + c[i].inflow - c[i].outflow, c[i].balance, c[i].date);
});

const cashBase = (channelSales, channels) => ({ cash: [{ date: '2026-11-10', inflow: 0, outflow: 0, balance: 5000 }], channels, channelSales,
  inbound: [], styles: {}, asOf: '2026-11-12', commitments: [] });
const bal = (f, d) => f.series.find(p => p.date === d).balance;

test('채널 정산일 반영: 자사몰 +3일, 무신사 익월 10일 (수수료 차감)', () => {
  const own = forecast(cashBase([{ date: '2026-11-11', channel: 'own', net: 1000 }], { own: { rate: 0.035, settle: '판매 후 3일' } }));
  assert.equal(bal(own, '2026-11-13'), 5000);
  assert.equal(bal(own, '2026-11-14'), 5000 + 965);
  const mu = forecast(cashBase([{ date: '2026-11-11', channel: 'musinsa', net: 1000 }], { musinsa: { rate: 0.28, settle: '익월 10일' } }));
  assert.equal(bal(mu, '2026-12-09'), 5000);
  assert.ok(bal(mu, '2026-12-10') >= 5000 + 720);
});

test('현금 하한을 넘기는 추가생산은 자금 보류(점수 낮은 것부터)', () => {
  const base = cashBase([], {});
  const items = [{ id: 'low', cost: 3000, score: 1 }, { id: 'high', cost: 3000, score: 2 }];
  const ok = fundItems(items, base, 1000); // 잔액 5000, 하한 1000 -> 3000 한 건만
  assert.deepEqual([...ok], ['high']);
  assert.equal(fundItems(items, base, 5001).size, 0);
  assert.equal(fundItems(items, base, 0).size, 1); // 하한 0이어도 6000>5000이라 한 건만
});
