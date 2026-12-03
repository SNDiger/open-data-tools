#!/usr/bin/env node
// Usage: node steam-reviews/cli.js <appId|store URL> [--max 200] [--filter recent|updated|helpful|funny]
//        [--lang english,koreana] [--type all|positive|negative] [--details] > reviews.jsonl
import { SteamClient, parseAppIds, toReviewItem, toGameItem, summaryFields } from './steam.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const flag = (name) => args.includes(`--${name}`);
const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !['--details'].includes(args[i - 1])));
const { ids, invalid } = parseAppIds(positional);
if (!ids.length) {
    console.error('Usage: node steam-reviews/cli.js <appId|store URL> [--max 200] [--filter recent] [--lang all] [--type all] [--details]');
    if (invalid.length) console.error(`Not a Steam app: ${invalid.join(', ')}`);
    process.exit(1);
}
const log = { info: (m) => console.error(m), warning: (m) => console.error(m) };
const steam = new SteamClient({ log });
for (const appId of ids) {
    if (flag('details')) {
        const d = await steam.details(appId, { cc: opt('cc', 'us'), lang: opt('store-lang', 'english') });
        const summary = summaryFields(await steam.reviewSummary(appId));
        if (d) console.log(JSON.stringify({ ...toGameItem(d), ...summary, currentPlayers: await steam.playerCount(appId) }));
    }
    let n = 0;
    for await (const r of steam.reviews(appId, {
        max: Number(opt('max', 100)),
        filter: opt('filter', 'recent'),
        languages: opt('lang', 'all').split(','),
        reviewType: opt('type', 'all'),
    })) {
        console.log(JSON.stringify(toReviewItem(r, { appId })));
        n++;
    }
    console.error(`app ${appId}: ${n} reviews`);
}
