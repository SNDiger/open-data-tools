// Workday career sites (*.myworkdayjobs.com, *.myworkdaysite.com) through the same public JSON
// endpoints the career site itself uses (/wday/cxs/{tenant}/{site}/jobs). No login, no browser.

import https from 'node:https';
import zlib from 'node:zlib';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Minimal fetch-like wrapper over node:https (plain HTTP/1.1 client). */
export function httpsFetch(url, { method = 'GET', headers = {}, body, timeoutMs = 45000 } = {}) {
    return new Promise((resolve, reject) => {
        const h = { 'accept-encoding': 'gzip, deflate', ...headers };
        if (body != null) h['content-length'] = Buffer.byteLength(body);
        const req = https.request(url, { method, headers: h, timeout: timeoutMs }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('error', reject);
            res.on('end', () => {
                let buf = Buffer.concat(chunks);
                try {
                    const enc = res.headers['content-encoding'];
                    if (enc === 'gzip') buf = zlib.gunzipSync(buf);
                    else if (enc === 'deflate') buf = zlib.inflateSync(buf);
                } catch (e) { reject(e); return; }
                const text = buf.toString('utf8');
                resolve({
                    ok: res.statusCode >= 200 && res.statusCode < 300,
                    status: res.statusCode,
                    headers: { get: (k) => res.headers[String(k).toLowerCase()] ?? null },
                    text: async () => text,
                    json: async () => JSON.parse(text),
                });
            });
        });
        req.on('timeout', () => req.destroy(new Error(`timeout after ${timeoutMs} ms`)));
        req.on('error', reject);
        if (body != null) req.write(body);
        req.end();
    });
}
const PAGE = 20; // Workday rejects larger pages
const OFFSET_CAP = 2000; // Workday stops paging around 2000 results per query

export class HttpClient {
    constructor({ log = console, fetchImpl = httpsFetch, maxRetries = 4 } = {}) {
        this.log = log;
        this.fetch = fetchImpl;
        this.maxRetries = maxRetries;
    }

    async json(url, body) {
        let attempt = 0;
        for (;;) {
            let res;
            try {
                res = await this.fetch(url, {
                    method: body ? 'POST' : 'GET',
                    body: body ? JSON.stringify(body) : undefined,
                    headers: {
                        accept: 'application/json',
                        'accept-language': 'en-US',
                        'user-agent': 'Mozilla/5.0 (compatible; workday-jobs-scraper/1.0)',
                        ...(body ? { 'content-type': 'application/json' } : {}),
                    },
                });
            } catch (err) {
                if (attempt++ >= this.maxRetries) throw err;
                await sleep(backoff(attempt));
                continue;
            }
            if (res.ok) return res.json();
            if (res.status === 404 || res.status === 410) return null;
            if ((res.status === 429 || res.status >= 500) && attempt++ < this.maxRetries) {
                const ra = Number(res.headers.get('retry-after'));
                const wait = ra ? Math.min(ra * 1000, 60000) : (res.status === 429 ? 8000 * attempt : backoff(attempt));
                this.log.warning?.(`${new URL(url).hostname} returned ${res.status}, retrying in ${Math.round(wait / 1000)}s`);
                await sleep(wait);
                continue;
            }
            throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
        }
    }
}

function backoff(attempt) {
    return Math.min(1000 * 2 ** (attempt - 1), 30000) + Math.floor(Math.random() * 500);
}

/**
 * Parses a Workday careers URL into { origin, tenant, site, facets, searchText }.
 * Accepts https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite,
 * .../en-US/Site/details/..., https://wd3.myworkdaysite.com/recruiting/tenant/site and "tenant.wd5/site".
 */
export function parseSite(input) {
    const s = String(input || '').trim();
    if (!s) return null;
    let url;
    try {
        url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    } catch {
        return { invalid: true, input: s };
    }
    let host = url.hostname.toLowerCase();
    if (/^[a-z0-9-]+\.wd\d+$/.test(host)) host += '.myworkdayjobs.com';
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const isLocale = (p) => /^[a-z]{2}(-[A-Z]{2})?$/.test(p || '');
    let tenant;
    let site;
    if (/\.myworkdayjobs\.com$/.test(host)) {
        tenant = host.split('.')[0];
        const p = isLocale(parts[0]) ? parts.slice(1) : parts;
        if (p[0] === 'wday' && p[1] === 'cxs') { tenant = p[2]; site = p[3]; } else site = p[0];
    } else if (/\.myworkdaysite\.com$/.test(host)) {
        const p = isLocale(parts[0]) ? parts.slice(1) : parts;
        if (p[0] === 'recruiting') { tenant = p[1]; site = p[2]; } else if (p[0] === 'wday' && p[1] === 'cxs') { tenant = p[2]; site = p[3]; }
    }
    if (!tenant || !site || ['job', 'details', 'login'].includes(site)) return { invalid: true, input: s };
    const facets = {};
    let searchText = '';
    for (const [k, v] of url.searchParams) {
        if (k === 'q') { searchText = v; continue; }
        if (['source', 'lang', 'locale', 'redirect'].includes(k)) continue;
        for (const val of v.split(',').filter(Boolean)) (facets[k] ||= []).push(val);
    }
    return { origin: `https://${host}`, tenant, site, facets, searchText, careersUrl: `https://${host}/${site}` };
}

export function htmlToText(html) {
    if (!html) return null;
    return String(html)
        .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6])\s*\/?>/gi, '\n')
        .replace(/<li[^>]*>/gi, '• ')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;|&#xa0;|&#160;/gi, ' ')
        .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)))
        .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
        .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
        .trim();
}

/** "Posted 6 Days Ago" -> ISO date (approximate, day precision). */
export function parsePostedOn(text, now = new Date()) {
    if (!text) return null;
    const t = String(text).toLowerCase();
    const day = 86400000;
    let days = null;
    if (/today/.test(t)) days = 0;
    else if (/yesterday/.test(t)) days = 1;
    else {
        const m = t.match(/(\d+)\+?\s*day/);
        if (m) days = Number(m[1]);
    }
    if (days == null) return null;
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - days * day).toISOString();
}

const CUR = '(?:USD|CAD|EUR|GBP|AUD|CHF|INR|JPY|SGD|NZD|MXN|BRL|PLN|SEK|DKK|NOK)';
const NUM = '\\d{1,3}(?:[,.]\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?\\s?[kK]?';
const MONEY = new RegExp(`(?:${CUR}|[$€£])\\s?(?:${NUM})(?:\\s*${CUR})?\\s*(?:-|–|—|to)\\s*(?:${CUR}|[$€£])?\\s?(?:${NUM})(?:\\s*${CUR})?`
    + `|(?:${NUM})\\s*${CUR}\\s*(?:-|–|—|to)\\s*(?:${NUM})\\s*${CUR}`);

/** Pulls a published pay range ("$120,000 - $180,000", "232,500 USD – 442,000 USD") out of a description. */
export function extractSalary(text) {
    if (!text) return null;
    const m = String(text).match(MONEY);
    if (!m) return null;
    const raw = m[0].trim();
    const nums = [...raw.matchAll(/(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?([kK])?/g)].map(([, n, k]) => Number(n.replace(/,/g, '')) * (k ? 1000 : 1));
    if (nums.length < 2 || !(nums[0] > 0) || nums[1] < nums[0]) return null;
    const cur = (raw.match(new RegExp(CUR)) || [])[0] || { $: 'USD', '€': 'EUR', '£': 'GBP' }[(raw.match(/[$€£]/) || [])[0]] || null;
    const ctx = String(text).slice(Math.max(0, m.index - 80), m.index + raw.length + 40).toLowerCase();
    const interval = /hour|hr\b/.test(ctx) || nums[1] < 1000 ? 'hour' : 'year';
    return { min: nums[0], max: nums[1], currency: cur, interval, text: raw };
}

export function isRemote(...texts) {
    return texts.flat().some((t) => /\bremote\b|home.?based|work from home|telecommut/i.test(String(t || '')));
}

export class WorkdaySite {
    constructor(http, ref, { log = console, concurrency = 4 } = {}) {
        this.http = http;
        this.concurrency = concurrency;
        this.ref = ref;
        this.log = log;
        this.api = `${ref.origin}/wday/cxs/${encodeURIComponent(ref.tenant)}/${encodeURIComponent(ref.site)}`;
    }

    page(offset, { searchText = '', facets = {} } = {}) {
        return this.http.json(`${this.api}/jobs`, { appliedFacets: facets, limit: PAGE, offset, searchText });
    }

    /** Lists job stubs (title, externalPath, locationsText, postedOn). Splits by facet past the 2000 cap. */
    async list({ searchText = '', facets = {}, maxJobs = Infinity } = {}) {
        const first = await this.page(0, { searchText, facets });
        if (!first) return null;
        const total = first.total || 0;
        const out = new Map();
        let nextLog = 500;
        const add = (arr) => {
            for (const j of arr || []) if (j?.externalPath && !out.has(j.externalPath)) out.set(j.externalPath, j);
            if (out.size >= nextLog) { this.log.info?.(`${this.ref.tenant}: ${out.size} jobs listed so far`); nextLog += 500; }
        };
        if (total >= OFFSET_CAP && maxJobs > OFFSET_CAP - PAGE) {
            const split = pickSplitFacet(first.facets, facets);
            if (split) {
                this.log.info?.(`${this.ref.tenant}: ${total}+ jobs, splitting the search by "${split.descriptor}" (${split.values.length} values)`);
                const values = [...split.values];
                await Promise.all(Array.from({ length: Math.min(this.concurrency, values.length) }, async () => {
                    while (values.length && out.size < maxJobs) {
                        const v = values.shift();
                        const sub = { ...facets, [split.facetParameter]: [v.id] };
                        await this.collect(sub, searchText, out, add, maxJobs);
                    }
                }));
                return { total: Math.max(total, out.size), jobs: [...out.values()].slice(0, maxJobs), facets: first.facets };
            }
        }
        add(first.jobPostings);
        await this.collect(facets, searchText, out, add, maxJobs, PAGE, total);
        return { total, jobs: [...out.values()].slice(0, maxJobs), facets: first.facets };
    }

    async collect(facets, searchText, out, add, maxJobs, start = 0, knownTotal = null) {
        let total = knownTotal;
        for (let offset = start; offset < OFFSET_CAP && out.size < maxJobs; offset += PAGE) {
            if (total != null && offset >= total) break;
            const res = await this.page(offset, { searchText, facets });
            if (!res) break;
            if (total == null || (offset === 0 && res.total)) total = res.total || 0;
            const arr = res.jobPostings || [];
            add(arr);
            if (arr.length < PAGE) break;
        }
    }

    async detail(externalPath) {
        const res = await this.http.json(`${this.api}${externalPath}`);
        return res;
    }
}

/** Chooses a facet whose values each stay under the cap (locations first, then job category). */
export function pickSplitFacet(facetList, applied = {}) {
    const flat = [];
    const walk = (fs) => {
        for (const f of fs || []) {
            if (Array.isArray(f.values) && f.values.length && f.values[0]?.values) walk(f.values);
            else if (Array.isArray(f.values)) flat.push(f);
        }
    };
    walk(facetList);
    const prefer = ['locationCountry', 'locationMainGroup', 'locations', 'jobFamilyGroup', 'jobFamily', 'timeType', 'workerSubType'];
    const usable = flat.filter((f) => !applied[f.facetParameter] && f.values.length > 1 && f.values.every((v) => (v.count || 0) < OFFSET_CAP));
    usable.sort((a, b) => {
        const ia = prefer.indexOf(a.facetParameter); const ib = prefer.indexOf(b.facetParameter);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    return usable[0] || null;
}

/** Normalizes a Workday posting (stub + optional detail) to the shared job schema. */
export function toJob(ref, stub, detail, { now = new Date() } = {}) {
    const info = detail?.jobPostingInfo || {};
    const locations = [info.location, ...(info.additionalLocations || [])].filter(Boolean);
    if (!locations.length && stub?.locationsText) locations.push(stub.locationsText);
    const descriptionHtml = info.jobDescription || null;
    const descriptionText = htmlToText(descriptionHtml);
    const url = info.externalUrl || `${ref.careersUrl}${stub.externalPath}`;
    const remoteType = info.remoteType || null;
    return {
        ats: 'workday',
        companySlug: `${ref.tenant}/${ref.site}`,
        company: ref.companyName || ref.tenant,
        jobId: info.jobReqId || (stub?.bulletFields || [])[0] || stub?.externalPath?.split('_').pop() || null,
        title: info.title || stub?.title || null,
        url,
        applyUrl: `${url.replace(/\/$/, '')}/apply`,
        department: null,
        team: null,
        location: locations[0] || null,
        locations,
        country: info.jobRequisitionLocation?.country?.alpha2Code || info.country?.descriptor || null,
        remote: isRemote(locations, remoteType, info.title || stub?.title),
        workplaceType: remoteType,
        employmentType: info.timeType || null,
        seniority: null,
        postedAt: info.startDate ? new Date(`${info.startDate}T00:00:00Z`).toISOString() : parsePostedOn(info.postedOn || stub?.postedOn, now),
        postedOnText: info.postedOn || stub?.postedOn || null,
        validThrough: info.endDate || null,
        updatedAt: null,
        salary: extractSalary(descriptionText),
        legalEntity: detail?.hiringOrganization?.name || null,
        descriptionText,
        descriptionHtml,
        externalPath: stub?.externalPath || null,
    };
}
