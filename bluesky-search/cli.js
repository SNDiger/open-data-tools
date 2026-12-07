#!/usr/bin/env node
// Usage: node bluesky-search/cli.js "<query>" [--max 500] [--sort latest|top] [--since 2026-11-01] [--until 2026-12-01]
//        [--lang en] [--author handle.bsky.social] > posts.jsonl
import { searchPosts, toRecord } from './bluesky.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const q = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!q) {
    console.error('Usage: node bluesky-search/cli.js "<query or #hashtag>" [--max 500] [--sort latest|top] [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--lang en] [--author handle]');
    process.exit(1);
}
const iso = (d) => (d ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T00:00:00Z` : d).toISOString() : undefined);
let n = 0;
for await (const p of searchPosts({
    q, max: Number(opt('max', 100)), sort: opt('sort', 'latest'),
    since: iso(opt('since')), until: iso(opt('until')), lang: opt('lang'), author: opt('author'),
})) {
    console.log(JSON.stringify(toRecord(p)));
    n++;
}
console.error(`${n} posts`);
