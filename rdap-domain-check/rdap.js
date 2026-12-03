// Domain registration data via RDAP (the IETF successor of WHOIS, RFC 9082/9083) using the
// IANA bootstrap registry, plus DNS records via DNS-over-HTTPS. No scraping, no API keys.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'rdap-domain-check/1.0';

export class Http {
    constructor({ log = console, fetchImpl = fetch, maxRetries = 5 } = {}) {
        this.log = log;
        this.fetch = fetchImpl;
        this.maxRetries = maxRetries;
        this.throttled = 0;
    }

    /** Returns { status, json } (json null when not JSON). Retries 429/5xx and network errors. */
    async get(url, accept = 'application/rdap+json, application/json', { retries = this.maxRetries, timeoutMs = 30000 } = {}) {
        let attempt = 0;
        for (;;) {
            try {
                const res = await this.fetch(url, { headers: { accept, 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
                if (res.status === 429) this.throttled++;
                if ((res.status === 429 || res.status >= 500) && attempt++ < retries) {
                    const ra = Number(res.headers.get('retry-after'));
                    await sleep(ra ? Math.min(ra * 1000, 30000) : 2000 * attempt + Math.random() * 500);
                    continue;
                }
                let json = null;
                const text = await res.text();
                try { json = text ? JSON.parse(text) : null; } catch { json = null; }
                return { status: res.status, json };
            } catch (err) {
                if (attempt++ >= retries) throw err;
                await sleep(1500 * attempt);
            }
        }
    }
}

/** Normalizes "https://www.Example.co.uk/path", "mail@example.com" or "example.com." to "example.co.uk". */
export function normalizeDomain(input) {
    let s = String(input || '').trim().toLowerCase();
    if (!s) return null;
    if (s.includes('@') && !s.includes('/')) s = s.split('@').pop();
    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/\.$/, '');
    if (s.startsWith('www.')) s = s.slice(4);
    try {
        s = new URL(`http://${s}`).hostname; // punycode for IDNs
    } catch {
        return null;
    }
    if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(s)) return null;
    return s;
}

/** Builds name x TLD combinations: ("acme", ["com", ".io"]) -> ["acme.com", "acme.io"]. */
export function combine(names = [], tlds = []) {
    const out = [];
    for (const n of names) {
        const base = String(n || '').trim().toLowerCase().replace(/\s+/g, '').replace(/\.$/, '');
        if (!base) continue;
        for (const t of tlds) {
            const tld = String(t || '').trim().toLowerCase().replace(/^\./, '');
            if (tld) out.push(`${base}.${tld}`);
        }
    }
    return out;
}

export class Bootstrap {
    constructor(http) {
        this.http = http;
        this.map = null;
    }

    async load() {
        if (this.map) return;
        const { json } = await this.http.get('https://data.iana.org/rdap/dns.json', 'application/json');
        if (!json?.services) throw new Error('Could not load the IANA RDAP bootstrap file');
        this.map = new Map();
        for (const [tlds, urls] of json.services) {
            const url = urls.find((u) => u.startsWith('https://')) || urls[0];
            for (const t of tlds) this.map.set(t.toLowerCase(), url.endsWith('/') ? url : `${url}/`);
        }
    }

    /** RDAP base URL for the longest matching suffix (e.g. "co.uk" before "uk"). */
    baseFor(domain) {
        const labels = domain.split('.');
        for (let i = 1; i < labels.length; i++) {
            const suffix = labels.slice(i).join('.');
            if (this.map.has(suffix)) return { base: this.map.get(suffix), tld: suffix };
        }
        return { base: null, tld: labels.slice(1).join('.') };
    }
}

const eventDate = (events, action) => (events || []).find((e) => e.eventAction === action)?.eventDate || null;

function vcardField(entity, field) {
    const arr = entity?.vcardArray?.[1] || [];
    const f = arr.find((x) => x[0] === field);
    if (!f) return null;
    const v = f[3];
    return Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
}

function findEntity(entities, role) {
    for (const e of entities || []) {
        if ((e.roles || []).includes(role)) return e;
        const nested = findEntity(e.entities, role);
        if (nested) return nested;
    }
    return null;
}

/**
 * Parses an RDAP domain response. Personal contact data is deliberately left out:
 * only the registrar, its abuse contact, and an organization-type registrant name/country.
 */
export function parseRdap(json, now = Date.now()) {
    const registrar = findEntity(json.entities, 'registrar');
    const abuse = findEntity(registrar?.entities || json.entities, 'abuse');
    const registrant = findEntity(json.entities, 'registrant');
    const regKind = vcardField(registrant, 'kind');
    const regOrg = vcardField(registrant, 'org');
    const adr = (registrant?.vcardArray?.[1] || []).find((x) => x[0] === 'adr');
    const regCountry = adr ? (adr[1]?.cc || (Array.isArray(adr[3]) ? adr[3][6] : null) || null) : null;
    const expiresAt = eventDate(json.events, 'expiration');
    const redacted = (json.redacted || []).length > 0 || /redact|privacy|withheld/i.test(JSON.stringify(registrant || {}));
    const ianaId = (registrar?.publicIds || []).find((p) => /iana/i.test(p.type))?.identifier || null;
    const related = (json.links || []).find((l) => l.rel === 'related' && /rdap/.test(l.type || l.href || ''))?.href || null;
    return {
        registrar: vcardField(registrar, 'fn') || registrar?.handle || null,
        registrarIanaId: ianaId ? String(ianaId) : null,
        registrarUrl: (registrar?.links || []).find((l) => l.rel === 'about' || l.rel === 'self')?.href || null,
        abuseEmail: vcardField(abuse, 'email'),
        abusePhone: vcardField(abuse, 'tel'),
        registrantOrganization: regOrg || (regKind === 'org' ? vcardField(registrant, 'fn') : null) || null,
        registrantCountry: regCountry ? String(regCountry).toUpperCase().slice(0, 2) : null,
        contactsRedacted: redacted,
        createdAt: eventDate(json.events, 'registration'),
        updatedAt: eventDate(json.events, 'last changed'),
        expiresAt,
        daysToExpiry: expiresAt ? Math.floor((Date.parse(expiresAt) - now) / 86400000) : null,
        status: json.status || [],
        nameservers: (json.nameservers || []).map((n) => String(n.ldhName || '').toLowerCase()).filter(Boolean),
        dnssec: json.secureDNS ? Boolean(json.secureDNS.delegationSigned) : null,
        registrarRdapUrl: related,
    };
}

const DNS_TYPES = { A: 1, NS: 2, CNAME: 5, SOA: 6, MX: 15, TXT: 16, AAAA: 28, CAA: 257 };

/** DNS over HTTPS (Cloudflare, Google as fallback). Returns { status, answers }. */
export async function doh(http, name, type) {
    for (const base of ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve']) {
        try {
            const { status, json } = await http.get(`${base}?name=${encodeURIComponent(name)}&type=${type}`, 'application/dns-json');
            if (status === 200 && json) {
                const want = DNS_TYPES[type];
                return { status: json.Status, answers: (json.Answer || []).filter((a) => a.type === want).map((a) => String(a.data)) };
            }
        } catch { /* try next resolver */ }
    }
    return { status: null, answers: [] };
}

const unq = (s) => s.replace(/^"|"$/g, '').replace(/"\s+"/g, '');

/** Collects common DNS records for a domain. */
export async function dnsRecords(http, domain) {
    const [a, aaaa, mx, ns, txt, dmarc] = await Promise.all([
        doh(http, domain, 'A'), doh(http, domain, 'AAAA'), doh(http, domain, 'MX'),
        doh(http, domain, 'NS'), doh(http, domain, 'TXT'), doh(http, `_dmarc.${domain}`, 'TXT'),
    ]);
    const txts = txt.answers.map(unq);
    const mxs = mx.answers.map((m) => {
        const [prio, host] = m.split(/\s+/);
        return { priority: Number(prio), host: String(host || '').replace(/\.$/, '').toLowerCase() };
    }).sort((x, y) => x.priority - y.priority);
    return {
        dnsStatus: a.status === 3 && ns.status === 3 ? 'NXDOMAIN' : (a.status === 0 || ns.status === 0 ? 'OK' : a.status == null ? null : `RCODE_${a.status}`),
        a: a.answers, aaaa: aaaa.answers, mx: mxs,
        ns: ns.answers.map((n) => n.replace(/\.$/, '').toLowerCase()),
        txt: txts,
        spf: txts.find((t) => /^v=spf1/i.test(t)) || null,
        dmarc: dmarc.answers.map(unq).find((t) => /^v=dmarc1/i.test(t)) || null,
        emailProvider: guessEmailProvider(mxs.map((m) => m.host)),
        hasWebsite: a.answers.length > 0 || aaaa.answers.length > 0,
    };
}

export function guessEmailProvider(hosts) {
    const h = hosts.join(' ');
    const rules = [
        [/google\.com|googlemail\.com/, 'Google Workspace'], [/outlook\.com|office365|protection\.outlook/, 'Microsoft 365'],
        [/zoho\./, 'Zoho Mail'], [/pphosted\.com/, 'Proofpoint'], [/mimecast/, 'Mimecast'], [/messagingengine\.com/, 'Fastmail'],
        [/protonmail|proton\.me/, 'Proton Mail'], [/secureserver\.net/, 'GoDaddy'], [/yandex/, 'Yandex'], [/icloud\.com/, 'iCloud'],
        [/amazonaws\.com|awsapps/, 'Amazon SES/WorkMail'], [/mailgun/, 'Mailgun'], [/barracuda/, 'Barracuda'], [/ovh\./, 'OVH'],
        [/ionos|1and1/, 'IONOS'], [/naver\.com/, 'Naver Works'], [/daum|kakao/, 'Kakao/Daum'],
    ];
    for (const [re, name] of rules) if (re.test(h)) return name;
    return hosts.length ? 'Other' : null;
}

/** Looks a domain up: RDAP first, DNS as fallback for TLDs without RDAP. */
export async function checkDomain(http, boot, domain, { withDns = false, followRegistrar = true } = {}) {
    const { base, tld } = boot.baseFor(domain);
    const rec = { domain, tld, availability: 'unknown', checkMethod: null, rdapServer: base };
    let rdap = null;
    if (base) {
        const { status, json } = await http.get(`${base}domain/${encodeURIComponent(domain)}`);
        rec.checkMethod = 'rdap';
        if (status === 404) rec.availability = 'available';
        else if (status === 200 && json?.objectClassName === 'domain') {
            rec.availability = 'registered';
            rdap = parseRdap(json);
            if (followRegistrar && rdap.registrarRdapUrl && (!rdap.registrar || !rdap.abuseEmail || !rdap.registrantOrganization)) {
                try {
                    const r2 = await http.get(rdap.registrarRdapUrl, undefined, { retries: 0, timeoutMs: 10000 });
                    if (r2.status === 200 && r2.json) {
                        const extra = parseRdap(r2.json);
                        for (const k of ['registrar', 'registrarIanaId', 'abuseEmail', 'abusePhone', 'registrantOrganization', 'registrantCountry']) rdap[k] = rdap[k] || extra[k];
                    }
                } catch { /* registry data is enough */ }
            }
        } else rec.rdapHttpStatus = status;
    }
    let dns = null;
    if (withDns || rec.availability === 'unknown') {
        dns = await dnsRecords(http, domain);
        if (rec.availability === 'unknown') {
            rec.checkMethod = 'dns';
            if (dns.dnsStatus === 'NXDOMAIN') rec.availability = 'likely available';
            else if (dns.ns.length || dns.dnsStatus === 'OK') rec.availability = 'registered';
        }
    }
    return { ...rec, ...(rdap || {}), ...(withDns && dns ? dns : {}) };
}
