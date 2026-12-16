// Apple Podcasts directory data via Apple's public iTunes Search/Lookup API and chart feeds,
// plus the podcasts' own public RSS feeds for full episode history.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (compatible; podcast-episodes/1.0)';

export class Client {
    constructor({ log = console, fetchImpl = fetch, itunesIntervalMs = 3100, maxRetries = 5 } = {}) {
        this.log = log;
        this.fetch = fetchImpl;
        this.maxRetries = maxRetries;
        this.itunesIntervalMs = itunesIntervalMs; // iTunes API: about 20 calls per minute per IP
        this.nextItunes = 0;
    }

    async throttleItunes() {
        const now = Date.now();
        const wait = Math.max(0, this.nextItunes - now);
        this.nextItunes = Math.max(now, this.nextItunes) + this.itunesIntervalMs;
        if (wait) await sleep(wait);
    }

    async request(url, { throttle = false, text = false, timeoutMs = 45000 } = {}) {
        let attempt = 0;
        for (;;) {
            if (throttle) await this.throttleItunes();
            let res;
            try {
                res = await this.fetch(url, { headers: { accept: text ? 'application/rss+xml, application/xml, text/xml, */*' : 'application/json', 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
            } catch (err) {
                if (attempt++ >= this.maxRetries) throw err;
                await sleep(2000 * attempt);
                continue;
            }
            if (res.ok) {
                const body = await res.text();
                if (text) return body;
                return body.trim() ? JSON.parse(body) : {};
            }
            if (res.status === 404 || res.status === 410) return null;
            if ((res.status === 403 || res.status === 429 || res.status >= 500) && attempt++ < this.maxRetries) {
                const wait = res.status === 403 || res.status === 429 ? 12000 * attempt : 2000 * attempt;
                this.log.error?.(`${new URL(url).hostname} returned ${res.status}, retrying in ${Math.round(wait / 1000)}s`);
                await sleep(wait);
                continue;
            }
            throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
        }
    }
}

/** Extracts the Apple Podcasts id from a URL ("https://podcasts.apple.com/us/podcast/x/id1200361736") or a bare id. */
export function parsePodcastRef(input) {
    const s = String(input || '').trim();
    if (!s) return null;
    if (/^\d{5,12}$/.test(s)) return { id: s };
    const m = s.match(/podcasts?\.apple\.com\/(?:([a-z]{2})\/)?podcast\/(?:[^/]*\/)?id(\d+)/i) || s.match(/itunes\.apple\.com\/(?:([a-z]{2})\/)?podcast\/(?:[^/]*\/)?id(\d+)/i);
    if (m) return { id: m[2], country: m[1]?.toLowerCase() };
    if (/^https?:\/\//i.test(s)) return { feedUrl: s };
    return { invalid: true, input: s };
}

export function toPodcast(r, extra = {}) {
    return {
        type: 'podcast',
        podcastId: r.collectionId ? String(r.collectionId) : null,
        title: r.collectionName || r.trackName || null,
        author: r.artistName || null,
        url: r.collectionViewUrl ? r.collectionViewUrl.replace(/[?&]uo=\d+/, '').replace('itunes.apple.com', 'podcasts.apple.com') : null,
        feedUrl: r.feedUrl || null,
        primaryGenre: r.primaryGenreName || null,
        genres: (r.genres || []).filter((g) => g !== 'Podcasts'),
        episodeCount: r.trackCount ?? null,
        latestEpisodeAt: r.releaseDate || null,
        contentRating: r.contentAdvisoryRating || r.collectionExplicitness || null,
        country: r.country || null,
        artworkUrl: r.artworkUrl600 || r.artworkUrl100 || null,
        ...extra,
    };
}

export function episodeFromLookup(r, podcast) {
    return {
        type: 'episode',
        podcastId: podcast.podcastId, podcastTitle: podcast.title,
        episodeId: r.trackId ? String(r.trackId) : null,
        title: r.trackName || null,
        description: r.description || r.shortDescription || null,
        releaseDate: r.releaseDate || null,
        durationSeconds: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : null,
        audioUrl: r.episodeUrl || null,
        url: r.trackViewUrl ? r.trackViewUrl.replace(/[?&]uo=\d+/, '') : null,
        guid: r.episodeGuid || null,
        explicit: r.contentAdvisoryRating ? r.contentAdvisoryRating !== 'Clean' : null,
        source: 'apple',
    };
}

const decode = (s) => s == null ? s : String(s)
    .replace(/^<!\[CDATA\[|\]\]>$/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .trim();

export function stripHtml(html) {
    if (!html) return null;
    return String(html).replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() || null;
}

function tag(block, name) {
    const esc = name.replace(':', '\\:');
    const m = block.match(new RegExp(`<${esc}(?:\\s[^>]*)?>([\\s\\S]*?)</${esc}>`, 'i'));
    return m ? decode(m[1]) : null;
}

function attr(block, name, a) {
    const esc = name.replace(':', '\\:');
    const m = block.match(new RegExp(`<${esc}\\s[^>]*${a}\\s*=\\s*["']([^"']*)["']`, 'i'));
    return m ? decode(m[1]) : null;
}

/** "1:02:03", "62:03" or "3723" -> seconds. */
export function parseDuration(v) {
    if (v == null || v === '') return null;
    const s = String(v).trim();
    if (/^\d+$/.test(s)) return Number(s);
    const parts = s.split(':').map(Number);
    if (parts.some(Number.isNaN)) return null;
    return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** Parses a podcast RSS feed into { channel, episodes }. */
export function parseFeed(xml, podcast = {}) {
    const firstItem = String(xml).search(/<item[\s>]/i);
    const head = firstItem >= 0 ? String(xml).slice(0, firstItem) : String(xml);
    const channel = {
        title: tag(head, 'title'),
        author: tag(head, 'itunes:author'),
        description: stripHtml(tag(head, 'description') || tag(head, 'itunes:summary')),
        language: tag(head, 'language'),
        website: tag(head, 'link'),
        ownerName: tag(head, 'itunes:name'),
        categories: [...head.matchAll(/<itunes:category\s[^>]*text\s*=\s*["']([^"']+)["']/gi)].map((m) => decode(m[1])),
        explicit: /^(yes|true|explicit)$/i.test(tag(head, 'itunes:explicit') || ''),
        podcastType: tag(head, 'itunes:type'),
    };
    const episodes = [...String(xml).matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)].map(([, b]) => {
        const desc = tag(b, 'content:encoded') || tag(b, 'description') || tag(b, 'itunes:summary');
        const pub = tag(b, 'pubDate');
        const d = pub ? new Date(pub) : null;
        return {
            type: 'episode',
            podcastId: podcast.podcastId || null, podcastTitle: podcast.title || channel.title,
            episodeId: null,
            title: tag(b, 'title') || tag(b, 'itunes:title'),
            description: stripHtml(desc),
            releaseDate: d && !Number.isNaN(d.getTime()) ? d.toISOString() : null,
            durationSeconds: parseDuration(tag(b, 'itunes:duration')),
            audioUrl: attr(b, 'enclosure', 'url'),
            url: tag(b, 'link'),
            guid: tag(b, 'guid'),
            explicit: tag(b, 'itunes:explicit') ? /^(yes|true|explicit)$/i.test(tag(b, 'itunes:explicit')) : null,
            season: tag(b, 'itunes:season') ? Number(tag(b, 'itunes:season')) : null,
            episodeNumber: tag(b, 'itunes:episode') ? Number(tag(b, 'itunes:episode')) : null,
            episodeType: tag(b, 'itunes:episodeType'),
            source: 'rss',
        };
    });
    return { channel, episodes };
}

export const GENRES = {
    arts: 1301, business: 1321, comedy: 1303, education: 1304, fiction: 1483, government: 1511, history: 1487,
    'health-fitness': 1512, 'kids-family': 1305, leisure: 1502, music: 1310, news: 1489, 'religion-spirituality': 1314,
    science: 1533, 'society-culture': 1324, sports: 1545, technology: 1318, 'true-crime': 1488, 'tv-film': 1309,
};

/** Top podcasts chart (Apple's public iTunes RSS chart feed, up to 200). */
export async function topChart(client, { country = 'us', genre, limit = 100 }) {
    const g = genre ? (GENRES[String(genre).toLowerCase()] || genre) : null;
    const url = `https://itunes.apple.com/${country}/rss/toppodcasts/limit=${Math.min(200, limit)}${g ? `/genre=${g}` : ''}/json`;
    const data = await client.request(url);
    return (data?.feed?.entry || []).map((e, i) => ({ id: e.id?.attributes?.['im:id'], rank: i + 1, title: e['im:name']?.label }));
}

/** Search Apple Podcasts by keyword (iTunes Search API). Returns podcast records. */
export async function searchPodcasts(client, term, { country = 'us', limit = 20 } = {}) {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=podcast&entity=podcast&limit=${Math.min(200, limit)}&country=${country}`;
    const res = await client.request(url, { throttle: true });
    return (res?.results || []).map((r, i) => toPodcast(r, { searchRank: i + 1 }));
}

/** Full episode list of one podcast (Apple URL, Apple id or RSS feed URL) from its public RSS feed. */
export async function podcastEpisodes(client, ref, { country = 'us' } = {}) {
    const p = parsePodcastRef(ref);
    if (!p || p.invalid) throw new Error(`Not a podcast URL, id or feed: ${ref}`);
    let podcast = {};
    let feedUrl = p.feedUrl;
    if (p.id) {
        const res = await client.request(`https://itunes.apple.com/lookup?id=${p.id}&entity=podcast&country=${p.country || country}`, { throttle: true });
        const r = (res?.results || [])[0];
        if (!r) throw new Error(`Podcast ${p.id} not found on Apple Podcasts`);
        podcast = toPodcast(r);
        feedUrl = r.feedUrl;
        if (!feedUrl) throw new Error(`Podcast ${p.id} has no public RSS feed`);
    }
    const xml = await client.request(feedUrl, { text: true, timeoutMs: 90000 });
    if (!xml) throw new Error(`Feed not found: ${feedUrl}`);
    const { channel, episodes } = parseFeed(xml, podcast);
    return { podcast: { ...podcast, title: podcast.title || channel.title, feedUrl, ...channel }, episodes };
}
