#!/usr/bin/env node
// Usage:
//   node podcast-episodes/cli.js <Apple Podcasts URL | id | RSS feed URL> [...] [--max 50] > episodes.jsonl
//   node podcast-episodes/cli.js --search "true crime" [--country gb] [--max 20] > podcasts.jsonl
//   node podcast-episodes/cli.js --chart [technology] [--country us] [--max 100] > chart.jsonl
import { Client, searchPodcasts, podcastEpisodes, topChart, GENRES } from './podcasts.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const country = (opt('country', 'us') || 'us').toLowerCase();
const max = Math.max(Number(opt('max', 0)) || 0, 0);
const client = new Client();

if (args.includes('--search')) {
    const rows = await searchPodcasts(client, opt('search'), { country, limit: max || 20 });
    for (const r of rows) console.log(JSON.stringify(r));
    console.error(`${rows.length} podcasts`);
} else if (args.includes('--chart')) {
    const genre = args[args.indexOf('--chart') + 1];
    const g = genre && !genre.startsWith('--') ? genre : undefined;
    if (g && !GENRES[g.toLowerCase()] && !/^\d+$/.test(g)) { console.error(`Unknown genre "${g}". Use one of: ${Object.keys(GENRES).join(', ')}`); process.exit(1); }
    const rows = await topChart(client, { country, genre: g, limit: max || 100 });
    for (const r of rows) console.log(JSON.stringify({ chart: g || 'all', country, ...r, url: `https://podcasts.apple.com/${country}/podcast/id${r.id}` }));
    console.error(`${rows.length} podcasts`);
} else {
    const refs = args.filter((a, i) => !a.startsWith('--') && !['--max', '--country'].includes(args[i - 1]));
    if (!refs.length) { console.error('Give a podcast URL, Apple id or RSS feed URL, or use --search / --chart.'); process.exit(1); }
    for (const ref of refs) {
        const { podcast, episodes } = await podcastEpisodes(client, ref, { country });
        const list = max ? episodes.slice(0, max) : episodes;
        for (const e of list) console.log(JSON.stringify(e));
        console.error(`${podcast.title}: ${episodes.length} episodes in feed, ${list.length} printed`);
    }
}
