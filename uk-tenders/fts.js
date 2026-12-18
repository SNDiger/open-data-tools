// UK public procurement notices from Find a Tender (the UK's central digital platform under the
// Procurement Act 2023) via its official OCDS API. No key, no login. Open Government Licence v3.0.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const API = 'https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages';

// The API's `stages` parameter misses many notices, so the kind is matched on release tags instead.
const KIND_TAGS = { tenders: /^tender/, awards: /^(award|contract)/, planning: /^planning/, all: /./ };

async function getJson(url, tries = 6) {
    for (let a = 1; ; a++) {
        const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'open-data-tools/uk-tenders' } });
        if (res.ok) return res.json();
        if (a >= tries || (res.status !== 429 && res.status < 500)) throw new Error(`Find a Tender returned HTTP ${res.status}`);
        // The API allows short bursts, then asks clients to wait (Retry-After, up to a few minutes).
        const ra = Number(res.headers.get('retry-after'));
        const wait = ra && ra < 300 ? ra * 1000 : 5000 * a;
        console.error(`rate limited, waiting ${Math.round(wait / 1000)}s`);
        await sleep(wait);
    }
}

/** Notices updated in a date window (newest first), one per notice, filtered. */
export async function* searchNotices({ from, to, kind = 'tenders', includeUpdates = false, ...filters }, { max = 100 } = {}) {
    const p = new URLSearchParams({ updatedFrom: from, limit: '100' });
    if (to) p.set('updatedTo', to);
    let url = `${API}?${p}`;
    const keep = makeFilter(filters);
    const seen = new Set();
    let n = 0;
    while (url) {
        const d = await getJson(url);
        for (const r of d?.releases || []) {
            const tags = r.tag || [];
            if (!tags.some((t) => (KIND_TAGS[kind] || KIND_TAGS.all).test(t))) continue;
            if (!includeUpdates && tags.every((t) => /Update|Amendment/.test(t))) continue;
            const notice = toNotice(r);
            if (seen.has(notice.noticeId) || !keep(notice)) continue;
            seen.add(notice.noticeId);
            yield notice;
            if (++n >= max) return;
        }
        url = d?.releases?.length ? d?.links?.next : null;
    }
}

const uniq = (a) => [...new Set((a || []).filter((x) => x != null && x !== ''))];

export function toNotice(r) {
    const t = r.tender || {};
    const parties = r.parties || [];
    const buyerParty = parties.find((p) => (p.roles || []).includes('buyer')) || {};
    const addr = buyerParty.address || {};
    const lots = t.lots || [];
    const items = t.items || [];
    const cpvs = uniq([t.classification?.id, ...items.flatMap((i) => (i.additionalClassifications || []).filter((c) => c.scheme === 'CPV').map((c) => c.id)), ...lots.flatMap((l) => (l.classifications || []).map((c) => c.id))]);
    const regions = uniq([addr.region, ...items.flatMap((i) => (i.deliveryAddresses || []).map((a) => a.region))]);
    const value = t.value || lots.find((l) => l.value)?.value || null;
    const deadline = t.tenderPeriod?.endDate || lots.map((l) => l.tenderPeriod?.endDate).filter(Boolean).sort()[0] || null;
    const awards = r.awards || [];
    const supplierIds = new Set(awards.filter((a) => a.status !== 'unsuccessful').flatMap((a) => (a.suppliers || []).map((s) => s.id)));
    const suppliers = parties.filter((p) => supplierIds.has(p.id)).map((p) => p.name);
    const awardValue = awards.map((a) => a.value?.amount).filter((x) => typeof x === 'number').reduce((a, b) => a + b, 0) || null;
    const noticeId = String(r.id || '');
    return {
        noticeId,
        ocid: r.ocid || null,
        releaseTags: r.tag || [],
        releaseDate: r.date || null,
        title: t.title || null,
        description: t.description || r.description || null,
        status: t.status || null,
        buyerName: r.buyer?.name || buyerParty.name || null,
        buyerTown: addr.locality || null,
        buyerPostcode: addr.postalCode || null,
        buyerRegion: addr.region || null,
        buyerWebsite: buyerParty.details?.url || buyerParty.contactPoint?.url || null,
        category: t.mainProcurementCategory || null,
        procedure: t.procurementMethodDetails || t.procurementMethod || null,
        cpvCodes: cpvs,
        cpvDescription: t.classification?.description || null,
        regions,
        value: value?.amount ?? null,
        valueGross: value?.amountGross ?? null,
        currency: value?.currency || null,
        tenderDeadline: deadline,
        lotCount: lots.length || null,
        lotTitles: uniq(lots.map((l) => l.title)).slice(0, 50),
        suitableForSme: lots.some((l) => l.suitability?.sme) || Boolean(t.suitability?.sme) || null,
        suitableForVcse: lots.some((l) => l.suitability?.vcse) || Boolean(t.suitability?.vcse) || null,
        suppliers: uniq(suppliers),
        awardValue,
        url: `https://www.find-tender.service.gov.uk/Notice/${noticeId}`,
    };
}

export function makeFilter({ keywords = [], excludeKeywords = [], cpvCodes = [], regions = [], minValue, openOnly, now = Date.now() }) {
    // Whole-word, case-insensitive matching, so `IT` does not match "it" inside "with".
    const toRe = (k) => new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`, 'i');
    const kw = keywords.map((k) => String(k).trim()).filter(Boolean).map(toRe);
    const ex = excludeKeywords.map((k) => String(k).trim()).filter(Boolean).map(toRe);
    const cpv = cpvCodes.map((c) => String(c).replace(/\D/g, '')).filter(Boolean);
    const reg = regions.map((r) => String(r).toUpperCase().trim()).filter(Boolean);
    return (n) => {
        const hay = [n.title, n.description, ...(n.lotTitles || []), n.buyerName].join(' ');
        if (kw.length && !kw.some((k) => k.test(hay))) return false;
        if (ex.some((k) => k.test(hay))) return false;
        if (cpv.length && !n.cpvCodes.some((c) => cpv.some((p) => c.startsWith(p)))) return false;
        if (reg.length && !n.regions.some((r) => reg.some((p) => r.toUpperCase().startsWith(p)))) return false;
        if (minValue && !((n.value ?? n.awardValue ?? 0) >= minValue)) return false;
        if (openOnly && !(n.tenderDeadline && Date.parse(n.tenderDeadline) >= now)) return false;
        return true;
    };
}
