// 현금 예측 순수 함수.
// 가정(화면에도 '추정'으로 표시):
//  - 시작은 마지막 실제 잔액(현금 파일 마지막 날). 그 뒤 날짜는 모두 추정.
//  - 고정 유출 = 1억 초과 큰 유출을 뺀 일평균 유출. (큰 유출은 생산 대금으로 보고 별도 취급)
//  - 유입 = 채널 순매출 x (1-수수료) 를 정산일에 반영. 판매 데이터가 없는 날은 채널별 평균으로 추정(공백=판매 데이터 첫 7일, 미래=최근 7일).
//    현금 마지막 날 이전 판매의 미정산 채권은 데이터가 없어 반영하지 않음(보수적).
//  - 생산 대금: 발주 시점에 원가 전액 지급. 11/9 입고분은 inbound1109Paid=true면 이미 지급(예측에 안 넣음), false면 입고일 유출.
const DAY = 864e5;
const add = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const diff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);

function settleDate(date, rule) {
  let m = rule.match(/판매 후 (\d+)일/);
  if (m) return add(date, +m[1]);
  m = rule.match(/익월 (\d+)일/);
  const d = new Date(Date.parse(date)); // UTC 기준
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, +m[1])).toISOString().slice(0, 10);
}

export const fixedOutflow = cash => {
  const small = cash.filter(r => r.outflow <= 1e8);
  return small.reduce((a, r) => a + r.outflow, 0) / small.length;
};

// commitments: [{date, amount}] 추가 지급(승인된 추가생산 대금). inventoryCost: 호출자가 계산한 재고자산(원가).
export function forecast({ cash, channels, channelSales, inbound = [], styles = {}, asOf, horizonDays = 120, commitments = [], inbound1109Paid = true, inventoryCost = 0 }) {
  const cashEnd = cash.at(-1).date, last = cash.at(-1).balance;
  const fixed = fixedOutflow(cash);
  const end = add(asOf, horizonDays);
  const actual = new Map(), byCh = {};
  for (const r of channelSales) { actual.set(r.date + '|' + r.channel, r.net); (byCh[r.channel] ??= []).push(r); }
  for (const a of Object.values(byCh)) a.sort((x, y) => x.date < y.date ? -1 : 1);
  const avg = a => a.reduce((s, r) => s + r.net, 0) / a.length;
  const recent = ch => avg(byCh[ch].slice(-7)), early = ch => avg(byCh[ch].slice(0, 7));
  const salesStart = channelSales.reduce((m, r) => r.date < m ? r.date : m, '9999');

  const inflow = {}, outExtra = {};
  let receivables = 0;
  for (let d = add(cashEnd, 1); d <= end; d = add(d, 1)) {
    for (const ch of Object.keys(channels)) {
      const real = d >= salesStart && d <= asOf;
      const net = (real ? actual.get(d + '|' + ch) ?? 0 : !byCh[ch] ? 0 : d < salesStart ? early(ch) : recent(ch)) * (1 - channels[ch].rate);
      const sd = settleDate(d, channels[ch].settle);
      if (sd > cashEnd) inflow[sd] = (inflow[sd] ?? 0) + net;
      if (sd > asOf && d <= asOf) receivables += net;
    }
  }
  if (!inbound1109Paid) for (const r of inbound) if (r.date === '2026-11-09') outExtra[r.date] = (outExtra[r.date] ?? 0) + r.qty * (styles[r.style]?.unitCost ?? 0);
  for (const c of commitments) outExtra[c.date] = (outExtra[c.date] ?? 0) + c.amount;

  const series = cash.map(r => ({ date: r.date, balance: r.balance, est: false }));
  let bal = last;
  for (let d = add(cashEnd, 1); d <= end; d = add(d, 1)) {
    bal += (inflow[d] ?? 0) - fixed - (outExtra[d] ?? 0);
    series.push({ date: d, balance: bal, est: true });
  }
  const future = series.filter(p => p.date >= asOf);
  const min = future.reduce((m, p) => p.balance < m.balance ? p : m);
  const nowBal = series.find(p => p.date === asOf)?.balance ?? last;
  const next30 = series.filter(p => p.date > asOf).slice(0, 30);
  const burn = next30.length ? (nowBal - next30.at(-1).balance) / next30.length : 0; // 일 순유출(양수=유출)
  return { cashEnd, lastBalance: last, fixedOutflow: fixed, series, min, balanceAsOf: nowBal, netBurn: burn,
    runwayDays: burn > 0 ? Math.floor(nowBal / burn) : null, receivables, inventoryCost, horizonEnd: end };
}

// 승인 대기 중인 추가생산을 점수순으로 훑으며 최저 잔액이 floor 아래로 안 내려가는 만큼만 허용.
// 반환: 허용된 id 집합. items: [{id, style, cost, score}] ; base: forecast 입력(commitments 포함)
export function fundItems(items, base, floor) {
  const ok = new Set(), extra = [];
  for (const it of [...items].sort((a, b) => b.score - a.score)) {
    const f = forecast({ ...base, commitments: [...base.commitments, ...extra, { date: base.asOf, amount: it.cost }] });
    if (f.min.balance >= floor) { ok.add(it.id); extra.push({ date: base.asOf, amount: it.cost }); }
  }
  return ok;
}
