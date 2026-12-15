// EU public procurement notices from TED (Tenders Electronic Daily) via the official TED Search API v3.
// No key needed. TED data is free to reuse with attribution (Commission Decision 2011/833/EU).

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const API = 'https://api.ted.europa.eu/v3/notices/search';

export const FIELDS = [
    'publication-number', 'publication-date', 'notice-type', 'form-type', 'notice-title', 'buyer-name', 'buyer-country', 'buyer-city',
    'contract-nature', 'procedure-type', 'classification-cpv', 'place-of-performance', 'estimated-value-lot', 'estimated-value-cur-lot',
    'total-value', 'total-value-cur', 'deadline-receipt-tender-date-lot', 'title-lot', 'description-lot', 'winner-name', 'winner-country',
    'framework-agreement-lot', 'links',
];

const ISO2TO3 = {
    AT: 'AUT', BE: 'BEL', BG: 'BGR', HR: 'HRV', CY: 'CYP', CZ: 'CZE', DK: 'DNK', EE: 'EST', FI: 'FIN', FR: 'FRA', DE: 'DEU', GR: 'GRC', EL: 'GRC',
    HU: 'HUN', IE: 'IRL', IT: 'ITA', LV: 'LVA', LT: 'LTU', LU: 'LUX', MT: 'MLT', NL: 'NLD', PL: 'POL', PT: 'PRT', RO: 'ROU', SK: 'SVK',
    SI: 'SVN', ES: 'ESP', SE: 'SWE', NO: 'NOR', IS: 'ISL', LI: 'LIE', CH: 'CHE', GB: 'GBR', UK: 'GBR', UA: 'UKR', MK: 'MKD', RS: 'SRB',
    AL: 'ALB', ME: 'MNE', MD: 'MDA', GE: 'GEO', AM: 'ARM', TR: 'TUR', BA: 'BIH', XK: 'XKX',
};
const ISO3TO2 = Object.fromEntries(Object.entries(ISO2TO3).filter(([k]) => !['EL', 'UK'].includes(k)).map(([k, v]) => [v, k]));

export function toIso3(c) {
    const s = String(c || '').trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(s)) return s;
    return ISO2TO3[s] || null;
}

const ymd = (s) => String(s).replace(/-/g, '').slice(0, 8);
const quote = (s) => `"${String(s).replace(/["\\]/g, ' ').trim()}"`;

/** Builds a TED expert query from simple filters. */
export function buildQuery({ keywords = [], cpvCodes = [], countries = [], noticeKind = 'tenders', publishedFrom, publishedTo, deadlineFrom, minValue, expertQuery }) {
    const parts = [];
    const kws = keywords.map((k) => String(k).trim()).filter(Boolean);
    if (kws.length) parts.push(`(${kws.map((k) => `FT~${quote(k)}`).join(' OR ')})`);
    const cpvs = cpvCodes.map((c) => String(c).replace(/[^\d*]/g, '')).filter(Boolean);
    if (cpvs.length) parts.push(`(${cpvs.map((c) => (c.endsWith('*') || c.length < 8 ? `classification-cpv=${c.replace(/\*$/, '')}*` : `classification-cpv=${c}`)).join(' OR ')})`);
    const ccs = countries.map(toIso3).filter(Boolean);
    if (ccs.length) parts.push(`buyer-country IN (${ccs.join(' ')})`);
    if (noticeKind === 'tenders') parts.push('form-type IN (competition)');
    else if (noticeKind === 'awards') parts.push('form-type IN (result)');
    else if (noticeKind === 'planning') parts.push('form-type IN (planning)');
    if (publishedFrom) parts.push(`publication-date>=${ymd(publishedFrom)}`);
    if (publishedTo) parts.push(`publication-date<=${ymd(publishedTo)}`);
    if (deadlineFrom) parts.push(`deadline-receipt-tender-date-lot>=${ymd(deadlineFrom)}`);
    if (minValue) parts.push(`total-value>=${Number(minValue)}`);
    if (expertQuery && String(expertQuery).trim()) parts.push(`(${String(expertQuery).trim()})`);
    return parts.join(' AND ') || 'publication-date>=19900101';
}

const LANG3 = { en: 'eng', de: 'deu', fr: 'fra', es: 'spa', it: 'ita', nl: 'nld', pl: 'pol', pt: 'por', ro: 'ron', sv: 'swe', cs: 'ces', da: 'dan', fi: 'fin', el: 'ell', hu: 'hun', bg: 'bul', sk: 'slk', sl: 'slv', hr: 'hrv', lt: 'lit', lv: 'lav', et: 'est', ga: 'gle', mt: 'mlt' };

/** Picks a language version from TED's {lang: value} objects: preferred, then English, then any. */
export function pick(v, lang = 'eng') {
    if (v == null) return null;
    if (typeof v !== 'object' || Array.isArray(v)) return Array.isArray(v) ? v : v;
    const l = LANG3[lang] || lang;
    return v[l] ?? v.eng ?? v[Object.keys(v)[0]] ?? null;
}

const first = (v) => (Array.isArray(v) ? v[0] : v) ?? null;
const uniq = (a) => [...new Set((a || []).filter((x) => x != null && x !== ''))];
const tz = (d) => (d ? String(d).replace(/([+-]\d{2}:\d{2}|Z)$/, '') : null);

export function toNotice(n, { lang = 'eng' } = {}) {
    const pubNo = n['publication-number'];
    const titleLots = pick(n['title-lot'], lang);
    const descLots = pick(n['description-lot'], lang);
    const est = (n['estimated-value-lot'] || []).map(Number).filter((x) => !Number.isNaN(x));
    const deadlines = uniq(n['deadline-receipt-tender-date-lot']).map(tz).sort();
    const buyerCountry = first(n['buyer-country']);
    const linkLang = (LANG3[lang] || lang).toUpperCase();
    const html = n.links?.html || {};
    const pdf = n.links?.pdf || {};
    return {
        publicationNumber: pubNo,
        publicationDate: tz(n['publication-date']),
        noticeType: n['notice-type'] || null,
        formType: n['form-type'] || null,
        title: pick(n['notice-title'], lang),
        buyerName: first(pick(n['buyer-name'], lang)),
        buyerCity: first(pick(n['buyer-city'], lang)),
        buyerCountry: buyerCountry ? (ISO3TO2[buyerCountry] || buyerCountry) : null,
        contractNature: uniq(n['contract-nature']),
        procedureType: n['procedure-type'] || null,
        cpvCodes: uniq(n['classification-cpv']),
        placeOfPerformance: uniq(n['place-of-performance']),
        estimatedValue: est.length ? est.reduce((a, b) => a + b, 0) : null,
        totalValue: n['total-value'] ?? null,
        currency: first(n['total-value-cur']) || first(n['estimated-value-cur-lot']) || null,
        tenderDeadline: deadlines[0] || null,
        lotCount: Array.isArray(titleLots) ? titleLots.length : null,
        lotTitles: Array.isArray(titleLots) ? uniq(titleLots).slice(0, 50) : [],
        description: Array.isArray(descLots) ? uniq(descLots).join('\n\n') : (descLots || null),
        frameworkAgreement: (n['framework-agreement-lot'] || []).some((x) => x && x !== 'none'),
        winners: uniq(pick(n['winner-name'], lang) || []),
        winnerCountries: uniq(n['winner-country']).map((c) => ISO3TO2[c] || c),
        url: html[linkLang] || html.ENG || `https://ted.europa.eu/en/notice/-/detail/${pubNo}`,
        pdfUrl: pdf[linkLang] || pdf.ENG || null,
        xmlUrl: n.links?.xml?.MUL || null,
    };
}

export class TedClient {
    constructor({ log = console, fetchImpl = fetch, maxRetries = 4 } = {}) {
        this.log = log;
        this.fetch = fetchImpl;
        this.maxRetries = maxRetries;
    }

    async search(body) {
        let attempt = 0;
        for (;;) {
            let res;
            try {
                res = await this.fetch(API, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) });
            } catch (err) {
                if (attempt++ >= this.maxRetries) throw err;
                await sleep(3000 * attempt);
                continue;
            }
            const text = await res.text();
            let data = null;
            try { data = JSON.parse(text); } catch { /* not JSON */ }
            if (res.ok && data) return data;
            if (res.status === 400) throw new Error(`TED rejected the query: ${data?.message || text.slice(0, 300)}`);
            if (attempt++ < this.maxRetries) {
                await sleep((res.status === 429 ? 10000 : 3000) * attempt);
                continue;
            }
            throw new Error(`TED API returned HTTP ${res.status}`);
        }
    }
}

/**
 * Async generator over matching notices, newest first. Options are the buildQuery filters plus
 * max (stop after N notices, default 100) and lang (en, de, fr, ...; falls back to English).
 */
export async function* searchTenders(filters = {}, { max = 100, lang = 'en', client = new TedClient() } = {}) {
    const query = buildQuery(filters);
    let token = null;
    let n = 0;
    for (;;) {
        const body = { query: `${query} SORT BY publication-date DESC`, fields: FIELDS, limit: Math.min(250, Math.max(max - n, 1)), paginationMode: 'ITERATION', ...(token ? { iterationNextToken: token } : {}) };
        const res = await client.search(body);
        const notices = res.notices || [];
        for (const raw of notices) {
            yield toNotice(raw, { lang });
            if (++n >= max) return;
        }
        token = res.iterationNextToken;
        if (!token || !notices.length) return;
    }
}
