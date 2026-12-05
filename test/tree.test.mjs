import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from '../src/data.mjs';
import { decide } from '../src/engine.mjs';
import { buildTree } from '../src/tree.mjs';

const ASOF = '2026-11-19';
const real = loadData();
const tree = buildTree(real, decide(real, { asOf: ASOF }), { asOf: ASOF });
const walk = (n, out = []) => (out.push(n), n.children.forEach(c => walk(c, out)), out);
const all = walk(tree.root);

test('트리 합계 = 판매 데이터 합계, 카테고리 합 = 전체', () => {
  const units = real.sales.filter(r => r.date <= ASOF).reduce((a, r) => a + r.units, 0);
  assert.equal(tree.root.units, units);
  assert.equal(tree.root.children.reduce((a, c) => a + c.units, 0), units);
  assert.equal(tree.root.children.reduce((a, c) => a + c.net, 0), tree.root.net);
  assert.equal(all.filter(n => n.level === 'style').length, 50);
  assert.ok(Math.abs(tree.root.children.reduce((a, c) => a + c.share, 0) - 1) < 1e-9);
});

test('울 블렌드 비니 스타일·블랙 컬러는 잘 팔림(품절), 발마칸 코트는 안 팔림', () => {
  const beanie = all.find(n => n.key === 'ST26FAC001');
  assert.equal(beanie.label, '잘 팔림');
  assert.equal(beanie.children.find(c => c.name === '블랙').label, '잘 팔림');
  assert.equal(all.find(n => n.level === 'style' && n.name === '발마칸 코트').label, '안 팔림');
});

// ---- 라벨 규칙: 작은 가짜 데이터 ----
const mkData = (stocks, units, seasonEnd = '2026-12-31') => {
  const days = 28, options = [], sales = [], inventory = [];
  const styles = {};
  stocks.forEach((stock, i) => {
    const id = `S${i}`;
    styles[id] = { id, name: id, category: 'C', moq: 1, unitCost: 1, price: 2, leadDays: 1 };
    options.push({ option: id + '-A', style: id, color: 'c', size: 'F', styleName: id, category: 'C', sub: 'X' });
    for (let d = 0; d < days; d++) {
      const date = new Date(Date.parse('2026-11-01') + d * 864e5).toISOString().slice(0, 10);
      const u = units[i](d);
      sales.push({ date, option: id + '-A', style: id, units: u, net: u * 2 });
      inventory.push({ date, option: id + '-A', style: id, onHand: typeof stock === 'function' ? stock(d) : stock });
    }
  });
  return { sales, inventory, inbound: [], master: { seasonEnd, styles, options } };
};
const run = d => { const r = decide(d, { asOf: '2026-11-28' }); return buildTree(d, r, { asOf: '2026-11-28' }); };
const styleNodes = t => walk(t.root).filter(n => n.level === 'style');

test('형제 4개: 판매율 상위 25%+추세>=1 잘 팔림, 하위 25% 안 팔림, 나머지 보통', () => {
  // 시즌 종료를 멀게 잡아 재고일수·엔진 판단(REORDER)이 개입하지 않게 한다
  const d = mkData([3000, 3000, 3000, 3000], [() => 100, () => 50, () => 20, () => 1], '2035-12-31');
  const by = Object.fromEntries(styleNodes(run(d)).map(n => [n.key, n]));
  assert.equal(by.S0.label, '잘 팔림'); assert.equal(by.S1.label, '보통'); assert.equal(by.S2.label, '보통'); assert.equal(by.S3.label, '안 팔림');
});

test('형제 2개 이하는 사분위 미사용 -> 보통', () => {
  const d = mkData([3000, 3000], [() => 100, () => 1], '2035-12-31');
  assert.deepEqual(styleNodes(run(d)).map(n => n.label), ['보통', '보통']);
});

test('최근 14일 판매 0 + 재고 있음 -> 안 팔림, 재고일수 > 시즌 잔여 -> 안 팔림', () => {
  const dead = styleNodes(run(mkData([50], [() => 0], '2027-12-31')))[0];
  assert.equal(dead.label, '안 팔림'); assert.match(dead.why, /최근 14일 판매 0/);
  const slow = styleNodes(run(mkData([5000], [() => 1], '2026-12-31')))[0]; // 재고일수 5000 > 잔여 33
  assert.equal(slow.label, '안 팔림'); assert.match(slow.why, /재고일수/);
});

test('품절 옵션 -> 잘 팔림 (엔진 STOCKOUT)', () => {
  const d = mkData([d => d < 20 ? 100 : 0], [() => 10], '2027-12-31');
  assert.equal(styleNodes(run(d))[0].label, '잘 팔림');
});
