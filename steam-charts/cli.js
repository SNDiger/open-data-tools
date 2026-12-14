#!/usr/bin/env node
// Usage: node steam-charts/cli.js [mostPlayed|topSellers|specials|newReleases|comingSoon ...] [--cc us] [--top 100] [--names] > chart.jsonl
import { steamChart, CHARTS } from './charts.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const cc = opt('cc', 'us');
const names = args.includes('--names');
const top = Math.min(Math.max(Number(opt('top', 100)) || 100, 1), 100);
const charts = args.filter((a, i) => !a.startsWith('--') && !['--cc', '--top'].includes(args[i - 1]));
for (const chart of charts.length ? charts : ['mostPlayed']) {
    if (!CHARTS.includes(chart)) { console.error(`Unknown chart "${chart}". Use one of: ${CHARTS.join(', ')}`); process.exit(1); }
    const rows = await steamChart(chart, { cc, names, top });
    for (const r of rows) console.log(JSON.stringify(r));
    console.error(`${chart}: ${rows.length} games`);
}
