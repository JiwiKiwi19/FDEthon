// CSV 로더 + 정규화. 나중에 대회 서버 API로 바꿀 때는 loadData()만 같은 형태로 돌려주면 된다.
// 엔진이 아는 형태:
//   sales:     [{ date, option, style, units, net }]      (채널 합산)
//   inventory: [{ date, option, style, onHand }]       (일마감 재고)
//   master:    { seasonEnd, styles: {id: {id,name,category,moq,unitCost,price,leadDays}}, options: [{option,style,color,size,styleName,category,sub}] }
//   inbound:   [{ style, date, qty }]                  (스타일 단위 입고 일정)
//   cash:      [{ date, inflow, outflow, balance }]    (일별 현금, 실제)
//   channels:  { id: { rate, settle } }                (수수료율, 정산 조건 원문)
//   channelSales: [{ date, channel, net }]             (채널별 순매출)
import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

process.loadEnvFile(new URL('../.env', import.meta.url));

// 따옴표·BOM 처리하는 작은 CSV 파서 -> 객체 배열
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

export function loadData(dir = process.env.DATA_DIR || join(homedir(), 'Downloads')) {
  // macOS 파일명은 NFD일 수 있어 NFC로 맞춰 접두어 비교
  const files = readdirSync(dir);
  const read = prefix => {
    const f = files.find(x => x.normalize('NFC').startsWith(prefix) && x.endsWith('.csv'));
    if (!f) throw new Error(`CSV 없음: ${prefix}* (${dir})`);
    return parseCsv(readFileSync(join(dir, f), 'utf8'));
  };

  const salesMap = new Map(), chMap = new Map();
  for (const r of read('일별·채널별 판매 (옵션)_')) {
    const ck = r.date + '|' + r.channel_id;
    const c = chMap.get(ck);
    if (c) c.net += +r.net_sales;
    else chMap.set(ck, { date: r.date, channel: r.channel_id, net: +r.net_sales });
    const k = r.date + '|' + r.option_code;
    const e = salesMap.get(k);
    if (e) { e.units += +r.units; e.net += +r.net_sales; }
    else salesMap.set(k, { date: r.date, option: r.option_code, style: r.sku_id, units: +r.units, net: +r.net_sales });
  }
  const inventory = read('일별 재고 (옵션)_').map(r => ({ date: r.date, option: r.option_code, style: r.sku_id, onHand: +r.on_hand }));

  const styles = {};
  for (const r of read('스타일 마스터')) {
    styles[r.sku_id] = { id: r.sku_id, name: r.name, category: r.category, moq: +r.moq, unitCost: +r.unit_cost, price: +r.price, leadDays: +r.factory_leadtime_days };
  }
  const options = [];
  for (const r of read('옵션 마스터')) {
    options.push({ option: r.option_code, style: r.style_code, color: r.color_name, size: r.size, styleName: r.style_name, category: r.category, sub: r.sub_category });
    // 가정: 옵션 마스터 reorder_lead_days가 스타일 마스터 factory_leadtime_days보다 5~10일 길다.
    // 보수적으로 reorder_lead_days의 스타일 내 최대값을 리드타임으로 쓴다.
    const s = styles[r.style_code];
    if (s) s.leadDays = Math.max(s.leadDaysOpt ?? 0, +r.reorder_lead_days), s.leadDaysOpt = s.leadDays;
  }
  const inbound = read('신상 입고와 판매 개시').map(r => ({ style: r.sku_id, date: r.warehouse_in_date, qty: +r.qty }));
  const seasonEnd = read('전년 대비 주요 지표').find(r => r.metric === 'season_end').this_season;

  const cash = read('일별 현금 흐름_').map(r => ({ date: r.date, inflow: +r.inflow, outflow: +r.outflow, balance: +r.balance }));
  const channels = Object.fromEntries(read('판매 채널과 정산 조건').map(r => [r.channel_id, { rate: +r.commission_rate, settle: r.settlement }]));

  return { cash, channels, channelSales: [...chMap.values()], sales: [...salesMap.values()], inventory, master: { seasonEnd, styles, options }, inbound };
}
