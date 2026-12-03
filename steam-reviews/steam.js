// Client for Steam's public endpoints: Steam Web API (IUserReviewsService reviews,
// current players) and store API (appdetails, storesearch), plus pure parsers.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (compatible; steam-reviews/1.0)';

export class SteamClient {
    constructor({ log = console, fetchImpl = fetch, maxRetries = 5, detailsIntervalMs = 1600 } = {}) {
        this.log = log;
        this.fetch = fetchImpl;
        this.maxRetries = maxRetries;
        // appdetails allows about 200 requests per 5 minutes per IP.
        this.detailsIntervalMs = detailsIntervalMs;
        this.lastDetailsAt = 0;
    }

    async json(url, { throttle = false } = {}) {
        let attempt = 0;
        for (;;) {
            if (throttle) {
                const wait = this.lastDetailsAt + this.detailsIntervalMs - Date.now();
                if (wait > 0) await sleep(wait);
                this.lastDetailsAt = Date.now();
            }
            let res;
            try {
                res = await this.fetch(url, {
                    headers: { 'user-agent': UA, accept: 'application/json', cookie: 'birthtime=470682001; lastagecheckage=1-January-1985; wants_mature_content=1' },
                    redirect: 'manual',
                    signal: AbortSignal.timeout(30000),
                });
            } catch (err) {
                if (attempt++ >= this.maxRetries) throw err;
                await sleep(backoff(attempt));
                continue;
            }
            if (res.status >= 300 && res.status < 400) {
                throw new Error(`Steam redirected the request (HTTP ${res.status} to ${res.headers.get('location')}); the app may not exist`);
            }
            if (res.ok) {
                const text = await res.text();
                try { return JSON.parse(text); } catch { throw new Error('Steam returned a non-JSON response'); }
            }
            if ((res.status === 429 || res.status === 403 || res.status >= 500) && attempt++ < this.maxRetries) {
                const wait = res.status === 429 || res.status === 403 ? 20000 * attempt : backoff(attempt);
                this.log.warning?.(`Steam returned ${res.status}, retrying in ${Math.round(wait / 1000)}s`);
                await sleep(wait);
                continue;
            }
            throw new Error(`Steam returned HTTP ${res.status}`);
        }
    }

    async details(appId, { cc, lang }) {
        const res = await this.json(`https://store.steampowered.com/api/appdetails?appids=${appId}&cc=${cc}&l=${lang}`, { throttle: true });
        const entry = res?.[appId];
        return entry?.success ? entry.data : null;
    }

    async playerCount(appId) {
        try {
            const res = await this.json(`https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${appId}`);
            return res?.response?.result === 1 ? res.response.player_count : null;
        } catch {
            return null;
        }
    }

    async search(term, { cc, lang }) {
        const res = await this.json(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&cc=${cc}&l=${lang}`, { throttle: true });
        return (res?.items || []).filter((i) => i.type === 'app');
    }

    /** Calls IUserReviewsService/GetAppReviews (replaced store.steampowered.com/appreviews in Oct 2026). */
    async getAppReviews(params) {
        const url = `https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?input_json=${encodeURIComponent(JSON.stringify(params))}`;
        const res = await this.json(url);
        return res?.response || {};
    }

    async reviewSummary(appId) {
        const r = await this.getAppReviews({ appid: Number(appId), num_per_page: 1, languages: ['all'], purchase_type: 1, filter_offtopic_activity: false });
        return r.query_summary || {};
    }

    /** Pages through reviews with the cursor until `max` or the end. */
    async *reviews(appId, { filter = 'recent', languages = ['all'], reviewType = 'all', purchaseType = 'all', dayRange,
        dateFrom, dateTo, playtimeMinHours, playtimeMaxHours, steamDeckOnly, max = 100 }) {
        const params = {
            appid: Number(appId),
            filter: { all: 0, helpful: 0, recent: 1, updated: 2, funny: 3 }[filter] ?? 1,
            languages,
            review_type: { all: 0, positive: 1, negative: 2 }[reviewType] ?? 0,
            purchase_type: { steam: 0, all: 1, non_steam_purchase: 2 }[purchaseType] ?? 1,
            filter_offtopic_activity: false,
        };
        if (params.filter === 0) params.day_range = dayRange ?? 0;
        if (dateFrom || dateTo) {
            params.date_range_start = dateFrom ?? 0;
            params.date_range_end = dateTo ?? Math.floor(Date.now() / 1000);
        }
        if (playtimeMinHours) params.playtime_min_hours = playtimeMinHours;
        if (playtimeMaxHours) params.playtime_max_hours = playtimeMaxHours;
        if (steamDeckOnly) params.primarily_steam_deck = true;
        let cursor = '*';
        let count = 0;
        const seen = new Set();
        while (count < max) {
            const res = await this.getAppReviews({ ...params, num_per_page: Math.min(100, Math.max(20, max - count)), cursor });
            const list = res.reviews || [];
            for (const r of list) {
                if (count >= max) return;
                if (seen.has(r.recommendationid)) continue;
                seen.add(r.recommendationid);
                count++;
                yield r;
            }
            if (!list.length || !res.cursor || res.cursor === cursor) return;
            cursor = res.cursor;
            await sleep(300);
        }
    }
}

function backoff(attempt) {
    return Math.min(1000 * 2 ** (attempt - 1), 30000) + Math.floor(Math.random() * 500);
}

/** Accepts store URLs, "app/123" or bare numeric ids. */
export function parseAppIds(list = []) {
    const ids = new Set();
    const invalid = [];
    for (const raw of list) {
        const s = String(raw || '').trim();
        if (!s) continue;
        const m = s.match(/(?:^|\/)app\/(\d+)/) || s.match(/^(\d{1,9})$/);
        if (m) ids.add(m[1]);
        else invalid.push(s);
    }
    return { ids: [...ids], invalid };
}

const tsToIso = (t) => (t ? new Date(t * 1000).toISOString() : null);

export function toReviewItem(r, extra = {}) {
    const a = r.author || {};
    return {
        type: 'review',
        ...extra,
        reviewId: r.recommendationid,
        url: a.steamid ? `https://steamcommunity.com/profiles/${a.steamid}/recommended/${extra.appId}/` : null,
        recommended: !!r.voted_up,
        text: r.review ?? '',
        language: r.language ?? null,
        createdAt: tsToIso(r.timestamp_created),
        updatedAt: tsToIso(r.timestamp_updated),
        votesUp: r.votes_up ?? 0,
        votesFunny: r.votes_funny ?? 0,
        helpfulnessScore: r.weighted_vote_score != null ? Number(r.weighted_vote_score) : null,
        commentCount: r.comment_count ?? 0,
        steamPurchase: !!r.steam_purchase,
        refunded: !!r.refunded,
        receivedForFree: !!r.received_for_free,
        writtenDuringEarlyAccess: !!r.written_during_early_access,
        primarilySteamDeck: !!r.primarily_steam_deck,
        developerResponse: r.developer_response || null,
        hardware: r.hardware ? {
            os: r.hardware.os ?? null, cpu: r.hardware.cpu_name ?? null, gpu: r.hardware.adapter_description ?? null,
            ramMb: r.hardware.system_ram != null ? Number(r.hardware.system_ram) : null, vramMb: r.hardware.vram_size ?? null,
        } : null,
        developerResponseAt: tsToIso(r.timestamp_dev_responded),
        author: {
            steamId: a.steamid ?? null,
            profileUrl: a.steamid ? `https://steamcommunity.com/profiles/${a.steamid}` : null,
            reviewsWritten: a.num_reviews ?? null,
            playtimeHours: a.playtime_forever != null ? Math.round(a.playtime_forever / 6) / 10 : null,
            playtimeLastTwoWeeksHours: a.playtime_last_two_weeks != null ? Math.round(a.playtime_last_two_weeks / 6) / 10 : null,
            playtimeAtReviewHours: a.playtime_at_review != null ? Math.round(a.playtime_at_review / 6) / 10 : null,
            steamDeckPlaytimeAtReviewHours: a.deck_playtime_at_review != null ? Math.round(a.deck_playtime_at_review / 6) / 10 : null,
            lastPlayed: tsToIso(a.last_played),
        },
    };
}

const stripHtml = (s) => (s ? String(s).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim() : null);

export function toGameItem(d, extra = {}) {
    const price = d.price_overview;
    return {
        type: 'game',
        ...extra,
        appId: String(d.steam_appid),
        name: d.name,
        url: `https://store.steampowered.com/app/${d.steam_appid}/`,
        appType: d.type ?? null,
        isFree: !!d.is_free,
        price: price ? price.final / 100 : (d.is_free ? 0 : null),
        initialPrice: price ? price.initial / 100 : null,
        discountPercent: price?.discount_percent ?? 0,
        currency: price?.currency ?? null,
        formattedPrice: price?.final_formatted ?? (d.is_free ? 'Free' : null),
        developers: d.developers || [],
        publishers: d.publishers || [],
        releaseDate: d.release_date?.date ?? null,
        comingSoon: !!d.release_date?.coming_soon,
        genres: (d.genres || []).map((g) => g.description),
        categories: (d.categories || []).map((c) => c.description),
        platforms: Object.entries(d.platforms || {}).filter(([, v]) => v).map(([k]) => k),
        metacriticScore: d.metacritic?.score ?? null,
        recommendationsCount: d.recommendations?.total ?? null,
        achievementsCount: d.achievements?.total ?? null,
        requiredAge: Number(d.required_age) || 0,
        shortDescription: stripHtml(d.short_description),
        supportedLanguages: stripHtml(d.supported_languages),
        website: d.website || null,
        headerImage: d.header_image ?? null,
        screenshots: (d.screenshots || []).map((s) => s.path_full),
        dlcCount: (d.dlc || []).length,
    };
}

export function summaryFields(q = {}) {
    return {
        reviewScoreDescription: q.review_score_desc ?? null,
        reviewScore: q.review_score ?? null,
        totalReviews: q.total_reviews ?? null,
        totalPositive: q.total_positive ?? null,
        totalNegative: q.total_negative ?? null,
        positivePercent: q.total_reviews ? Math.round((q.total_positive / q.total_reviews) * 1000) / 10 : null,
    };
}
