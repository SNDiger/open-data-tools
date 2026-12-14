// Steam charts from public endpoints, no API key:
// - mostPlayed: Steam Web API ISteamChartsService/GetMostPlayedGames (top 100 by daily peak players)
// - topSellers / specials / newReleases / comingSoon: the store's featuredcategories feed for one country
import { SteamClient } from '../steam-reviews/steam.js';

export const CHARTS = ['mostPlayed', 'topSellers', 'specials', 'newReleases', 'comingSoon'];
const FEATURED = { topSellers: 'top_sellers', specials: 'specials', newReleases: 'new_releases', comingSoon: 'coming_soon' };

/** Returns ranked rows for one chart. With names: true, mostPlayed rows get name and price from appdetails (~1.6 s per game). */
export async function steamChart(chart, { cc = 'us', lang = 'english', names = false, top = 100, client = new SteamClient() } = {}) {
    if (chart === 'mostPlayed') {
        const res = await client.json('https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/');
        const rows = (res?.response?.ranks || []).map((r) => ({
            chart, rank: r.rank, appId: r.appid, name: null,
            peakPlayersToday: r.peak_in_game ?? null, lastWeekRank: r.last_week_rank ?? null,
            url: `https://store.steampowered.com/app/${r.appid}/`,
        })).slice(0, top);
        if (names) {
            for (const row of rows) {
                const d = await client.details(row.appId, { cc, lang }).catch(() => null);
                row.name = d?.name || null;
                row.isFree = d?.is_free ?? null;
                row.price = d?.price_overview ? d.price_overview.final / 100 : null;
                row.currency = d?.price_overview?.currency || null;
            }
        }
        return rows;
    }
    const key = FEATURED[chart];
    if (!key) throw new Error(`Unknown chart "${chart}". Use one of: ${CHARTS.join(', ')}`);
    const res = await client.json(`https://store.steampowered.com/api/featuredcategories?cc=${cc}&l=${lang}`, { throttle: true });
    const seen = new Set();
    const rows = [];
    for (const it of res?.[key]?.items || []) {
        if (it.type !== 0 || seen.has(it.id)) continue; // type 0 = game; skip bundles and packages
        seen.add(it.id);
        rows.push({
            chart, rank: rows.length + 1, appId: it.id, name: it.name || null,
            price: it.final_price != null ? it.final_price / 100 : null,
            originalPrice: it.original_price != null ? it.original_price / 100 : null,
            discountPercent: it.discount_percent ?? null, currency: it.currency || null,
            discountEndsAt: it.discount_expiration ? new Date(it.discount_expiration * 1000).toISOString() : null,
            windows: it.windows_available ?? null, mac: it.mac_available ?? null, linux: it.linux_available ?? null,
            url: `https://store.steampowered.com/app/${it.id}/`,
        });
    }
    return rows.slice(0, top);
}
