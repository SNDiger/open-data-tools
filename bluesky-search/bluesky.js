// Bluesky post search without an account.
// app.bsky.feed.searchPosts answers anonymously on Bluesky's main AppView (api.bsky.app);
// the cached public.api.bsky.app returns 403 for it. Anonymous cursors are refused, so we page
// backwards in time with `until` (the oldest post seen). "#tag" combined with `until` is rejected,
// so hashtags are sent through the `tag` parameter instead.

const BASE = 'https://api.bsky.app/xrpc/app.bsky.feed.searchPosts';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, { retries = 4, fetchImpl = fetch } = {}) {
    for (let attempt = 0; ; attempt++) {
        const res = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
        if (res.ok) return res.json();
        if ((res.status === 429 || res.status >= 500) && attempt < retries) { await sleep(2000 * 2 ** attempt); continue; }
        throw new Error(`Bluesky returned HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
    }
}

/**
 * Yields post views, newest first.
 * @param {object} o  q (query), max, sort ('latest' | 'top'; top = first 100 only), since/until (ISO), lang, author
 */
export async function* searchPosts({ q, max = 100, sort = 'latest', since, until, lang, author, fetchImpl } = {}) {
    const tags = [...String(q).matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1]);
    const text = tags.length ? String(q).replace(/#/g, '') : String(q);
    const seen = new Set();
    let count = 0;
    let before = until;
    while (count < max) {
        const qs = new URLSearchParams({ q: text, sort, limit: '100' });
        for (const t of tags) qs.append('tag', t);
        if (before) qs.set('until', before);
        if (since) qs.set('since', since);
        if (lang) qs.set('lang', lang);
        if (author) qs.set('author', author);
        const { posts = [] } = await getJson(`${BASE}?${qs}`, { fetchImpl });
        let fresh = 0;
        let oldest = null;
        for (const p of posts) {
            const ms = Date.parse(p.indexedAt || p.record?.createdAt);
            const t = Number.isNaN(ms) ? null : new Date(ms).toISOString();
            if (t && (!oldest || t < oldest)) oldest = t;
            if (seen.has(p.uri)) continue;
            seen.add(p.uri);
            fresh++;
            if (count++ >= max) return;
            yield p;
        }
        if (sort === 'top' || !fresh || !oldest || posts.length < 25) return;
        if (since && oldest <= since) return;
        before = oldest;
    }
}

/** Flattens a post view into one analysis-friendly record. */
export function toRecord(p) {
    const handle = p.author?.handle;
    const rkey = p.uri?.split('/').pop();
    return {
        url: handle && rkey ? `https://bsky.app/profile/${handle}/post/${rkey}` : null,
        uri: p.uri,
        text: p.record?.text ?? '',
        createdAt: p.record?.createdAt ?? null,
        langs: p.record?.langs ?? [],
        authorHandle: handle ?? null,
        authorName: p.author?.displayName ?? null,
        likes: p.likeCount ?? 0,
        reposts: p.repostCount ?? 0,
        replies: p.replyCount ?? 0,
        quotes: p.quoteCount ?? 0,
        isReply: Boolean(p.record?.reply),
        hashtags: (p.record?.facets || []).flatMap((f) => f.features || []).filter((x) => x.tag).map((x) => x.tag),
    };
}
