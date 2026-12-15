#!/usr/bin/env node
// Usage: node ted-tenders/cli.js "cloud services" [--country DE --country FR] [--cpv 72*] [--kind tenders|awards|planning|all]
//        [--since 2026-12-01] [--deadline-after 2027-01-01] [--min-value 100000] [--lang en] [--max 100] > tenders.jsonl
import { searchTenders } from './ted.js';

const args = process.argv.slice(2);
const valued = new Set(['--country', '--cpv', '--kind', '--since', '--until', '--deadline-after', '--min-value', '--lang', '--max']);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const many = (name) => args.flatMap((a, i) => (args[i - 1] === `--${name}` ? [a] : []));
const keywords = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));

const filters = {
    keywords, countries: many('country'), cpvCodes: many('cpv'), noticeKind: opt('kind', 'tenders'),
    publishedFrom: opt('since'), publishedTo: opt('until'), deadlineFrom: opt('deadline-after'), minValue: opt('min-value'),
};
let n = 0;
for await (const t of searchTenders(filters, { max: Math.min(Math.max(Number(opt('max', 100)) || 100, 1), 15000), lang: opt('lang', 'en') })) {
    console.log(JSON.stringify(t));
    n++;
}
console.error(`${n} notices`);
