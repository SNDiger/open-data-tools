#!/usr/bin/env node
// Usage: node hn-who-is-hiring/cli.js [--months 1] [--keyword rust] [--remote] > jobs.jsonl
import { hiringThreads, hiringPosts } from './hn.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const months = Math.min(Math.max(Number(opt('months', 1)) || 1, 1), 24);
const keywords = args.flatMap((a, i) => (args[i - 1] === '--keyword' ? [a.toLowerCase()] : []));
const remoteOnly = args.includes('--remote');

let n = 0;
for (const thread of await hiringThreads(months)) {
    const posts = await hiringPosts(thread);
    for (const p of posts) {
        if (remoteOnly && p.remote !== true) continue;
        const hay = `${p.headline}\n${p.description || ''}`.toLowerCase();
        if (keywords.length && !keywords.some((k) => hay.includes(k))) continue;
        console.log(JSON.stringify(p));
        n++;
    }
    console.error(`${thread.title}: ${posts.length} posts`);
}
console.error(`${n} matching posts`);
