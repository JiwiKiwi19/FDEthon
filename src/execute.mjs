// 판단 실행. 지금은 대회 서버 발주 API를 몰라 actions.jsonl에 기록만 한다(dry_run).
import { appendFileSync, readFileSync, existsSync } from 'node:fs';

const FILE = new URL('../actions.jsonl', import.meta.url);

export function execute(item, { mode, file = FILE } = {}) {
  const rec = { ts: new Date().toISOString(), mode, dry_run: true, type: item.type, style: item.style, name: item.name,
    qty: item.qty, cost: item.cost ?? null, options: item.options ?? null, reason: item.reason };
  // TODO: 대회 서버 발주/중단 API 호출은 여기 (dry_run 해제 시)
  appendFileSync(file, JSON.stringify(rec) + '\n');
  return rec;
}

export function recentActions(n = 20, file = FILE) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).slice(-n).reverse().map(l => JSON.parse(l));
}
