// 상품 트리: 전체 > 카테고리 > 세부분류 > 스타일 > 컬러 > 사이즈(옵션). 순수 함수.
// 일별 시계열은 엔진 buildSeries, 속도·판단은 decide() 결과를 그대로 쓴다(재계산 없음).
// 가정: 재고일수 = 현재 재고 / 엔진 판매속도(최근 7일, 품절일 제외, 급증 상한 적용). 입고예정은 반영하지 않는다.
//       속도 0이고 재고 있으면 Infinity(JSON에서는 null). 추세 = 최근 7일 / 그 전 7일(전 7일이 0이면 null, '추세 >= 1.0' 조건 불충족).
//       판매율 = 판매 / (판매+현재 재고), 분모 0이면 0. 사분위는 동률 시 엄격 비교(형제 중 더 높은/낮은 수가 n*25% 미만).
//       판정 우선순위: 엔진 판단(REORDER/STOCKOUT) > 안 팔림 조건 > 사분위 잘 팔림.
//       옵션 이하의 'REORDER 판단'은 추가생산 배분 수량(alloc) > 0 인 옵션으로 본다.
import { buildSeries } from './engine.mjs';

const DAY = 864e5;
const sum = a => a.reduce((x, y) => x + y, 0);
const f = n => Math.round(n).toLocaleString('ko-KR');
const groupBy = (a, k) => a.reduce((m, x) => m.set(k(x), [...(m.get(k(x)) ?? []), x]), new Map());
const pct = n => (n * 100).toFixed(0) + '%';

function metrics(n, remain) {
  n.last14 = sum(n.daily.slice(-14));
  n.trend = n.prev7 > 0 ? n.last7 / n.prev7 : null;
  n.rate = n.units + n.stock > 0 ? n.units / (n.units + n.stock) : 0;
  n.stockDays = n.velocity > 0 ? n.stock / n.velocity : n.stock > 0 ? Infinity : 0;
  return n;
}

function parent(level, key, name, kids, remain, extra = {}) {
  const n = { level, key, name, ...extra, children: kids,
    units: sum(kids.map(k => k.units)), net: sum(kids.map(k => k.net)), last7: sum(kids.map(k => k.last7)), prev7: sum(kids.map(k => k.prev7)),
    stock: sum(kids.map(k => k.stock)), velocity: sum(kids.map(k => k.velocity)),
    daily: kids[0].daily.map((_, i) => sum(kids.map(k => k.daily[i]))), eng: kids.flatMap(k => k.eng) };
  for (const k of kids) k.share = n.net > 0 ? k.net / n.net : 0;
  return metrics(n, remain);
}

// 형제 안에서 라벨 부여
function classify(n, sibs, remain) {
  const q = sibs.length >= 3, lim = sibs.length * 0.25;
  const higher = sibs.filter(s => s.rate > n.rate).length, lower = sibs.filter(s => s.rate < n.rate).length;
  const base = `판매율 ${pct(n.rate)}(판매 ${f(n.units)}/재고 ${f(n.stock)})`;
  const sd = n.stockDays === Infinity ? '무한' : f(n.stockDays) + '일';
  if (n.eng.length) { n.label = '잘 팔림'; n.why = (['sub', 'category', 'root'].includes(n.level) ? `하위 스타일 ${n.eng.length}개에 REORDER/STOCKOUT 판단` : n.eng[0] + (n.eng.length > 1 ? ` 외 ${n.eng.length - 1}건` : '')) + `. ${base}.`; return; }
  const dead = n.last14 === 0 && n.stock > 0;
  if (dead) { n.label = '안 팔림'; n.why = `최근 14일 판매 0, 재고 ${f(n.stock)}개.`; return; }
  if (n.stockDays > remain) { n.label = '안 팔림'; n.why = `재고일수 ${sd}이 시즌 잔여 ${remain}일보다 김. ${base}.`; return; }
  if (q && lower < lim) { n.label = '안 팔림'; n.why = `${base}, 형제 ${sibs.length}개 중 하위 25%.`; return; }
  if (q && higher < lim && n.trend !== null && n.trend >= 1) { n.label = '잘 팔림'; n.why = `${base}, 형제 ${sibs.length}개 중 상위 25%, 추세 ${n.trend.toFixed(2)}배.`; return; }
  n.label = '보통'; n.why = `${base}, 재고일수 ${sd}(시즌 잔여 ${remain}일)${n.trend === null ? '' : `, 추세 ${n.trend.toFixed(2)}배`}.`;
}

export function buildTree(data, decisions, { asOf }) {
  const { dates, opt } = buildSeries(data, asOf);
  const remain = Math.round((Date.parse(data.master.seasonEnd) - Date.parse(asOf)) / DAY);
  const net = new Map();
  for (const r of data.sales) if (r.date <= asOf) net.set(r.option, (net.get(r.option) ?? 0) + r.net);

  const sizeNode = (d, o) => {
    const eng = [];
    if (o.flag === 'STOCKOUT') eng.push(`품절 ${o.outDays}일째, 직전 속도 ${o.preVelocity.toFixed(1)}개/일(STOCKOUT)`);
    if (o.alloc > 0) eng.push(`추가생산 ${f(o.alloc)}개 배분(REORDER)`);
    const daily = opt.get(o.option).u;
    return metrics({ level: 'size', key: o.option, name: o.size, children: [], units: sum(daily), net: net.get(o.option) ?? 0, last7: o.last7, prev7: o.prev7,
      stock: o.stock, velocity: o.velocity, daily, eng }, remain);
  };

  const styleNode = d => {
    const byColor = groupBy(d.options, o => o.color);
    const colors = [...byColor].map(([c, os]) => {
      const sizes = os.map(o => sizeNode(d, o)).sort((a, b) => b.net - a.net);
      sizes.forEach(s => classify(s, sizes, remain));
      return parent('color', `${d.style}|${c}`, c, sizes, remain);
    }).sort((a, b) => b.net - a.net);
    colors.forEach(c => classify(c, colors, remain));
    const st = parent('style', d.style, d.name, colors, remain, { style: d.style, decision: { type: d.type, reason: d.reason } });
    // 스타일은 엔진 판단 자체: REORDER 또는 STOCKOUT 경보
    const so = d.alerts.find(a => a.type === 'STOCKOUT');
    st.eng = d.type === 'REORDER' ? [`엔진 판단 REORDER: ${d.reason}`] : so ? [`엔진 경보 STOCKOUT: ${so.reason}`] : [];
    return st;
  };

  const meta = new Map(data.master.options.map(o => [o.style, o]));
  const styles = decisions.styles.map(styleNode);
  // 형제 안 라벨: 스타일 -> 세부분류 -> 카테고리
  const cats = [...groupBy(styles, s => meta.get(s.style).category)].map(([cat, ss]) => {
    const subs = [...groupBy(ss, s => meta.get(s.style).sub)].map(([sub, xs]) => {
      xs.sort((a, b) => b.net - a.net); xs.forEach(x => classify(x, xs, remain));
      return parent('sub', `${cat}|${sub}`, sub, xs, remain);
    }).sort((a, b) => b.net - a.net);
    subs.forEach(x => classify(x, subs, remain));
    return parent('category', cat, cat, subs, remain);
  }).sort((a, b) => b.net - a.net);
  cats.forEach(c => classify(c, cats, remain));
  const root = parent('root', 'root', '전체', cats, remain);
  root.share = 1; classify(root, [root], remain);
  return { asOf, dates, remainDays: remain, root };
}
