#!/usr/bin/env node
// Usage: node uk-tenders/cli.js "cyber security" [--days 3 | --since 2026-12-01 --until 2026-12-10] [--kind tenders|awards|planning|all]
//        [--cpv 72] [--region UKI] [--min-value 100000] [--open] [--exclude word] [--max 100] > notices.jsonl
import { searchNotices } from './fts.js';

const args = process.argv.slice(2);
const valued = new Set(['--days', '--since', '--until', '--kind', '--cpv', '--region', '--min-value', '--exclude', '--max']);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const many = (name) => args.flatMap((a, i) => (args[i - 1] === `--${name}` ? [a] : []));
const keywords = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));

const day = (s) => { if (s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) { console.error(`Dates look like 2026-12-01, got ${s}`); process.exit(1); } return s; };
const since = day(opt('since')) || new Date(Date.now() - (Number(opt('days', 2)) || 2) * 86400000).toISOString().slice(0, 10);
const until = day(opt('until'));

let n = 0;
for await (const t of searchNotices({
    from: `${since}T00:00:00`, to: until ? `${until}T23:59:59` : undefined, kind: opt('kind', 'tenders'),
    keywords, excludeKeywords: many('exclude'), cpvCodes: many('cpv'), regions: many('region'),
    minValue: Number(opt('min-value')) || undefined, openOnly: args.includes('--open'),
}, { max: Math.max(Number(opt('max', 100)) || 100, 1) })) {
    console.log(JSON.stringify(t));
    n++;
}
console.error(`${n} notices`);
