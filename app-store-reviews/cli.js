#!/usr/bin/env node
// Usage: node app-store-reviews/cli.js <app URL or id> [--country us] [--sort mostrecent|mosthelpful] [--max 500] > reviews.jsonl
import { parseAppId, reviews } from './appstore.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const appId = parseAppId(args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--'))) || '');
if (!appId) {
    console.error('Usage: node app-store-reviews/cli.js <App Store URL or numeric id> [--country us] [--sort mostrecent|mosthelpful] [--max 500]');
    process.exit(1);
}
const countries = String(opt('country', 'us')).toLowerCase().split(',').filter((c) => /^[a-z]{2}$/.test(c));
const sort = opt('sort', 'mostrecent') === 'mosthelpful' ? 'mosthelpful' : 'mostrecent';
const max = Math.min(Number(opt('max', 500)) || 500, 500);
let n = 0;
for (const country of countries) {
    for await (const r of reviews({ appId, country, sort, max })) {
        console.log(JSON.stringify(r));
        n++;
    }
}
console.error(`${n} reviews`);
