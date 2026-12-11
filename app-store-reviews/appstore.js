// Apple App Store customer reviews from Apple's public RSS feed (no key, no login).
// Feed: https://itunes.apple.com/{country}/rss/customerreviews/page={1-10}/id={appId}/sortby={mostrecent|mosthelpful}/json
// Apple serves at most 10 pages x 50 reviews per app and country.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toArray = (x) => (Array.isArray(x) ? x : x ? [x] : []);

async function getJson(url, tries = 4) {
    for (let a = 1; ; a++) {
        const res = await fetch(url, { headers: { 'user-agent': 'open-data-tools/app-store-reviews' } });
        if (res.ok) return res.json();
        if (a >= tries || (res.status < 500 && res.status !== 429)) throw new Error(`${res.status} ${url}`);
        await sleep(1500 * 2 ** a);
    }
}

/** Accepts an App Store URL (…/id310633997), "id310633997" or "310633997". */
export function parseAppId(s) {
    const m = String(s).match(/id(\d{5,})/) || String(s).match(/^(\d{5,})$/);
    return m ? m[1] : null;
}

/** Yields review records, newest (or most helpful) first. */
export async function* reviews({ appId, country = 'us', sort = 'mostrecent', max = 500 }) {
    let n = 0;
    for (let page = 1; page <= 10 && n < max; page++) {
        const url = `https://itunes.apple.com/${country}/rss/customerreviews/page=${page}/id=${appId}/sortby=${sort}/json`;
        const res = await getJson(url);
        const entries = toArray(res?.feed?.entry).filter((e) => e?.['im:rating']);
        for (const e of entries) {
            if (n++ >= max) return;
            yield toRecord(e, { appId, country });
        }
        if (entries.length < 50) return;
        await sleep(1000); // be polite: Apple rate-limits around 20 requests per minute
    }
}

export function toRecord(e, { appId, country }) {
    const num = (x) => (x == null || x === '' ? null : Number(x));
    return {
        appId: String(appId),
        country,
        reviewId: e.id?.label || null,
        rating: num(e['im:rating']?.label),
        title: e.title?.label || null,
        text: e.content?.label || null,
        appVersion: e['im:version']?.label || null,
        date: e.updated?.label ? new Date(e.updated.label).toISOString() : null,
        helpfulVotes: num(e['im:voteSum']?.label),
        totalVotes: num(e['im:voteCount']?.label),
    };
}
