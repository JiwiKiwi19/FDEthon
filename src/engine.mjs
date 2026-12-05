// 순수 판단 엔진. data.mjs가 내보내는 정규화 형태만 안다.
// 가정: 재고 행이 없는 날은 재고 미상(품절 아님). 옵션 출시 전 0판매일은 속도 계산에서 제외.
const DAY = 864e5;
export const addDays = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const diff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sum = a => a.reduce((x, y) => x + y, 0);
const f = n => Math.round(n).toLocaleString('ko-KR');

// 옵션 하나의 일별 시계열(u: 판매, s: 일마감 재고 또는 null) 분석
function analyzeOption(u, s) {
  const n = u.length;
  const first = u.findIndex((x, i) => x > 0 || s[i] !== null);
  const capped = [...u], spikes = [];
  for (let i = 0; i < n; i++) {
    const prior = u.slice(Math.max(first, i - 14), i);
    if (prior.length < 3) continue;
    const m = median(prior);
    // 급증일: 직전 14일 중앙값x5 초과(중앙값>0) -> 속도 계산에서는 중앙값x3으로 상한
    if (m > 0 && u[i] > 5 * m) { spikes.push({ idx: i, units: u[i], median: m }); capped[i] = m * 3; }
  }
  const live = i => first >= 0 && i >= first && s[i] !== 0; // 재고 0인 날은 수요가 잘렸으므로 제외
  const mean = idx => sum(idx.map(i => capped[i])) / idx.length;
  const recent = []; for (let i = Math.max(0, n - 7); i < n; i++) if (live(i)) recent.push(i);
  const pre = []; for (let i = n - 1; i >= 0 && pre.length < 7; i--) if (live(i)) pre.push(i);
  const preVelocity = pre.length ? mean(pre) : 0; // 품절 직전 속도
  // 최근 7일이 전부 품절이면 직전 속도로 대체(수요가 없어진 게 아니라 못 판 것)
  const velocity = recent.length ? mean(recent) : preVelocity;
  let outDays = 0; while (outDays < n && s[n - 1 - outDays] === 0) outDays++;
  return { spikes, velocity, preVelocity, outDays, stock: s[n - 1] ?? 0,
    last7: sum(u.slice(-7)), prev7: sum(u.slice(-14, -7)), last14: sum(u.slice(-14)),
    invDays: s.filter(x => x !== null).length };
}

export function buildSeries(data, asOf) {
  const d0 = [...data.sales, ...data.inventory].reduce((m, r) => r.date < m ? r.date : m, asOf);
  const n = diff(asOf, d0) + 1;
  const dates = Array.from({ length: n }, (_, i) => addDays(d0, i));
  const opt = new Map();
  const get = o => opt.get(o) ?? opt.set(o, { u: Array(n).fill(0), s: Array(n).fill(null) }).get(o);
  for (const r of data.sales) if (r.date <= asOf) get(r.option).u[diff(r.date, d0)] += r.units;
  for (const r of data.inventory) if (r.date <= asOf) get(r.option).s[diff(r.date, d0)] = r.onHand;
  return { dates, opt };
}

export function decide(data, { asOf, safetyDays = 14 }) {
  const { dates, opt } = buildSeries(data, asOf);
  const { styles, options, seasonEnd } = data.master;
  const remain = diff(seasonEnd, asOf);
  const byStyle = {};
  for (const o of options) if (opt.has(o.option) && styles[o.style]) (byStyle[o.style] ??= []).push(o);

  const result = [];
  for (const [id, opts] of Object.entries(byStyle)) {
    const st = styles[id], lead = st.leadDays;
    const rows = opts.map(o => ({ ...o, ...analyzeOption(opt.get(o.option).u, opt.get(o.option).s) }));
    const velocity = sum(rows.map(r => r.velocity));
    const last7 = sum(rows.map(r => r.last7)), prev7 = sum(rows.map(r => r.prev7));
    const trend = prev7 > 0 ? last7 / prev7 : null;
    const stock = sum(rows.map(r => r.stock));
    const pend = data.inbound.filter(x => x.style === id && x.date > asOf);
    const inLead = sum(pend.filter(x => x.date <= addDays(asOf, lead)).map(x => x.qty));
    const pending = sum(pend.map(x => x.qty));
    const stockDays = velocity > 0 ? (stock + inLead) / velocity : stock + inLead > 0 ? Infinity : 0;
    const label = r => `${r.color}/${r.size}`;
    const alerts = [];

    // 옵션 단위 플래그
    for (const r of rows) {
      r.share = velocity > 0 ? r.velocity / velocity : 0;
      r.spikes = r.spikes.map(sp => ({ date: dates[sp.idx], units: sp.units, median: sp.median }));
      r.flag = null;
      if (r.stock === 0 && r.preVelocity > 0) {
        r.flag = 'STOCKOUT'; r.missed = r.preVelocity * r.outDays;
      } else if (r.stock > 0 && r.last14 === 0 && r.invDays >= 14) r.flag = 'DEAD';
    }

    let type = 'HOLD', qty = null, reason = `판매속도 ${velocity.toFixed(1)}개/일, 재고일수 ${stockDays === Infinity ? '무한' : f(stockDays)}일로 기준 범위 안.`;
    let extra = {};
    const trendTxt = trend === null ? '' : ` 최근 7일/직전 7일 판매 ${trend.toFixed(2)}배.`;
    if (velocity > 0 && stockDays < lead + safetyDays && addDays(asOf, lead) < seasonEnd) {
      const raw = Math.ceil(velocity * Math.min(remain, lead + 60) - stock - pending);
      if (raw > 0) {
        qty = Math.max(st.moq, raw); // MOQ 이상
        const cost = qty * st.unitCost;
        const sellable = Math.min(qty, velocity * Math.max(0, remain - lead));
        // 정렬 점수: 원가 1원당 예상 공헌이익 (공헌이익=정가-원가, 수수료·할인 미반영)
        const score = (st.price - st.unitCost) * sellable / cost;
        type = 'REORDER'; extra = { cost, score };
        let left = qty; // 옵션 배분: 판매속도 비중, 반올림 오차는 최대 비중 옵션에
        const sorted = [...rows].sort((a, b) => b.share - a.share);
        for (const r of sorted) { r.alloc = Math.round(qty * r.share); left -= r.alloc; }
        sorted[0].alloc += left;
        reason = `최근 7일 일평균 ${velocity.toFixed(1)}개 속도로 재고일수 ${f(stockDays)}일(재고 ${f(stock)}+입고예정 ${f(inLead)})이 리드타임 ${lead}일+안전 ${safetyDays}일보다 짧음.${trendTxt} 시즌 잔여 ${remain}일 기준 ${f(qty)}개 추가생산 권장(원가 ${f(cost)}원, MOQ ${f(st.moq)}).`;
      }
    } else if (remain > 0 && stockDays > remain * 1.2) {
      const leftover = Math.max(0, stock + pending - velocity * remain);
      type = 'STOP'; qty = Math.round(leftover);
      extra = { leftover: qty, leftoverCost: qty * st.unitCost };
      reason = `재고일수 ${stockDays === Infinity ? '무한(판매 없음)' : f(stockDays) + '일'}이 시즌 잔여 ${remain}일x1.2(${f(remain * 1.2)}일)보다 김.${trendTxt} 시즌 말 예상 잔여 ${f(leftover)}개(원가 ${f(leftover * st.unitCost)}원). 추가생산 금지, 할인 대상.`;
    }

    const so = rows.filter(r => r.flag === 'STOCKOUT');
    if (so.length) {
      const missed = sum(so.map(r => r.missed));
      alerts.push({ type: 'STOCKOUT', missed, reason: `품절 옵션 ${so.length}개(${so.slice(0, 3).map(label).join(', ')}${so.length > 3 ? ' 외' : ''}), 최장 ${Math.max(...so.map(r => r.outDays))}일째 재고 0. 직전 속도 기준 놓친 판매 약 ${f(missed)}개(${f(missed * st.price)}원).` });
    }
    const sp = rows.flatMap(r => r.spikes.map(x => ({ ...x, option: label(r) })));
    if (sp.length) {
      const b = sp.reduce((m, x) => x.units > m.units ? x : m);
      alerts.push({ type: 'SPIKE', reason: `판매 급증 ${sp.length}건. 최대 ${b.date} ${b.option} ${f(b.units)}개(직전 14일 중앙값 ${f(b.median)}개의 ${f(b.units / b.median)}배). 속도 계산에서는 중앙값x3으로 상한 처리.` });
    }
    const dead = rows.filter(r => r.flag === 'DEAD');
    if (dead.length) alerts.push({ type: 'DEAD', reason: `최근 14일 판매 0, 재고 있음: ${dead.map(r => `${label(r)} ${f(r.stock)}개`).join(', ')}.` });

    result.push({ style: id, name: st.name, category: st.category, price: st.price, unitCost: st.unitCost, moq: st.moq, leadDays: lead,
      type, qty, reason, velocity, last7, trend, stock, inLead, pending, stockDays, remainDays: remain, alerts, options: rows, ...extra });
  }
  return { asOf, seasonEnd, styles: result };
}

// 차트용: 스타일 일별 판매(원본)와 합산 재고
export function styleSeries(data, style, asOf) {
  const { dates, opt } = buildSeries(data, asOf);
  const ids = data.master.options.filter(o => o.style === style && opt.has(o.option)).map(o => o.option);
  return { dates, units: dates.map((_, i) => sum(ids.map(o => opt.get(o).u[i]))),
    stock: dates.map((_, i) => sum(ids.map(o => opt.get(o).s[i] ?? 0))) };
}
