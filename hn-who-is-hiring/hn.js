// Parses Hacker News "Ask HN: Who is hiring?" threads into structured job posts.
// Data: HN Algolia API (https://hn.algolia.com/api), no key needed.
const ALGOLIA = 'https://hn.algolia.com/api/v1';

async function getJson(url, tries = 4) {
    for (let a = 1; ; a++) {
        const res = await fetch(url, { headers: { 'user-agent': 'open-data-tools/hn-who-is-hiring' } });
        if (res.ok) return res.json();
        if (a >= tries || (res.status < 500 && res.status !== 429)) throw new Error(`${res.status} ${url}`);
        await new Promise((r) => setTimeout(r, 1000 * 2 ** a));
    }
}

/** Latest monthly "Who is hiring?" threads, newest first. */
export async function hiringThreads(months = 1) {
    const url = `${ALGOLIA}/search_by_date?tags=story,author_whoishiring&query=${encodeURIComponent('who is hiring')}&hitsPerPage=${Math.max(months * 3, 10)}`;
    const { hits = [] } = await getJson(url);
    return hits.filter((h) => /who is hiring/i.test(h.title || '')).slice(0, months)
        .map((h) => ({ id: h.objectID, title: h.title, createdAt: h.created_at }));
}

/** All top-level job posts of one thread, parsed. */
export async function hiringPosts(thread) {
    const tree = await getJson(`${ALGOLIA}/items/${thread.id}`);
    return (tree.children || []).filter((c) => c.text).map((c) => parseHiringPost(c, thread));
}

export function htmlToText(html) {
    if (!html) return null;
    return String(html)
        .replace(/<p>/gi, '\n\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<a\s+[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, (m, href, txt) => (decode(txt) === decode(href) ? href : `${txt} (${href})`))
        .replace(/<[^>]+>/g, '')
        .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)))
        .replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&')
        .trim();
}

function decode(s) {
    return String(s).replace(/&#x2F;/gi, '/').replace(/&amp;/g, '&');
}

export function hnUrl(id) {
    return `https://news.ycombinator.com/item?id=${id}`;
}

export function parseHiringPost(c, thread = {}) {
    const text = htmlToText(c.text) || '';
    const [first = '', ...rest] = text.split(/\n+/);
    const parts = first.split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
    const lower = text.toLowerCase();
    const head = first.toLowerCase();
    const urls = [...text.matchAll(/https?:\/\/[^\s)<>"]+/g)].map((m) => m[0].replace(/[.,;]+$/, ''));
    const salary = parts.find((p) => /[$€£]\s?\d|\d+\s?k\b|\bsalary\b|\bequity\b/i.test(p)) || null;
    const isLoc = (p) => /remote|onsite|on-site|hybrid|\b[A-Z]{2}\b|,|london|berlin|new york|nyc|san francisco|sf\b|usa|\bus\b|uk\b|europe|canada|india|anywhere|worldwide/i.test(p);
    const roleRe = /engineer|developer|designer|manager|scientist|analyst|lead|head of|founding|director|architect|sre|devops|researcher|intern|roles|positions|marketing|sales|product/i;
    const company = parts[0] || null;
    const roles = parts.slice(1).filter((p) => roleRe.test(p) && p !== salary).join(' | ') || null;
    const locations = parts.slice(1).filter((p) => isLoc(p) && p !== salary && !roleRe.test(p)).join(' | ') || null;
    return {
        type: 'hiring-post',
        source: 'whoIsHiring',
        threadId: String(thread.id ?? ''),
        threadTitle: thread.title ?? null,
        id: String(c.id),
        hnUrl: hnUrl(c.id),
        createdAt: c.created_at ?? null,
        company,
        roles,
        locations,
        remote: /\bremote\b/.test(head) ? (/\bno remote\b|\bnot remote\b/.test(head) ? false : true) : (/\bonsite\b|\bon-site\b/.test(head) ? false : null),
        onsite: /\bonsite\b|\bon-site\b|\bin[- ]office\b/.test(head),
        hybrid: /\bhybrid\b/.test(head),
        visaSponsorship: /\bvisa\b/.test(lower) ? !/\bno visa\b|\bnot sponsor|\bunable to sponsor|\bcannot sponsor/.test(lower) : null,
        salary,
        headline: first,
        description: rest.join('\n').trim() || null,
        urls,
        replies: (c.children || []).length,
    };
}
