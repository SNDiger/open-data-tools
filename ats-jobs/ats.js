// Open jobs of one company from the public job-board APIs of Greenhouse, Lever, Ashby,
// SmartRecruiters, Recruitee, Workable, Personio, Teamtailor and Breezy HR (no key, no login).

const UA = { 'user-agent': 'open-data-tools/ats-jobs' };

async function getJson(url, tries = 4, asText = false) {
    for (let a = 1; ; a++) {
        const res = await fetch(url, { headers: UA });
        if (res.ok) return asText ? res.text() : res.json();
        if (res.status === 404) return null;
        if (a >= tries || (res.status < 500 && res.status !== 429)) throw new Error(`${res.status} ${url}`);
        await new Promise((r) => setTimeout(r, 1000 * 2 ** a));
    }
}

const text = (html) => (html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const unescape = (s) => (s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** A board URL (boards.greenhouse.io/stripe, jobs.lever.co/x, jobs.ashbyhq.com/openai, jobs.smartrecruiters.com/x,
 *  x.recruitee.com, apply.workable.com/x, x.jobs.personio.de, x.teamtailor.com, x.breezy.hr) or "ats:slug". */
export function parseBoard(s) {
    const t = String(s).trim();
    let m = t.match(/greenhouse\.io\/(?:embed\/job_board\?for=)?([\w-]+)/i) || t.match(/^greenhouse:([\w-]+)$/i);
    if (m) return { ats: 'greenhouse', slug: m[1] };
    m = t.match(/lever\.co\/([\w.-]+)/i) || t.match(/^lever:([\w.-]+)$/i);
    if (m) return { ats: 'lever', slug: m[1] };
    m = t.match(/ashbyhq\.com\/([\w.%-]+)/i) || t.match(/^ashby:([\w.%-]+)$/i);
    if (m) return { ats: 'ashby', slug: decodeURIComponent(m[1]) };
    m = t.match(/(?:careers|jobs)\.smartrecruiters\.com\/([\w-]+)/i) || t.match(/^smartrecruiters:([\w-]+)$/i);
    if (m) return { ats: 'smartrecruiters', slug: m[1] };
    m = t.match(/^(?:https?:\/\/)?([a-z0-9-]+)\.recruitee\.com/i) || t.match(/^recruitee:([\w-]+)$/i);
    if (m) return { ats: 'recruitee', slug: m[1].toLowerCase() };
    m = t.match(/apply\.workable\.com\/([\w-]+)/i) || t.match(/^workable:([\w-]+)$/i);
    if (m) return { ats: 'workable', slug: m[1] };
    m = t.match(/^(?:https?:\/\/)?([a-z0-9-]+)\.jobs\.personio\.(de|com)/i);
    if (m) return { ats: 'personio', slug: m[1].toLowerCase(), tld: m[2].toLowerCase() };
    m = t.match(/^personio:([\w-]+)$/i);
    if (m) return { ats: 'personio', slug: m[1].toLowerCase() };
    m = t.match(/^(?:https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)*)\.teamtailor\.com/i) || t.match(/^teamtailor:([\w.-]+)$/i);
    if (m) return { ats: 'teamtailor', slug: m[1].toLowerCase() };
    m = t.match(/^(?:https?:\/\/)?([a-z0-9-]+)\.breezy\.hr/i) || t.match(/^breezy:([\w-]+)$/i);
    if (m) return { ats: 'breezy', slug: m[1].toLowerCase() };
    return null;
}

/** Returns an array of jobs, or null when the board does not exist. */
export async function fetchJobs({ ats, slug, tld }, { descriptions = false } = {}) {
    if (ats === 'greenhouse') {
        const d = await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs${descriptions ? '?content=true' : ''}`);
        return d && d.jobs.map((j) => ({
            ats, company: slug, id: String(j.id), title: j.title, location: j.location?.name ?? null,
            department: j.departments?.map((x) => x.name).join(', ') || null,
            url: j.absolute_url, updatedAt: j.updated_at ?? null,
            description: descriptions ? text(unescape(j.content)) : undefined,
        }));
    }
    if (ats === 'lever') {
        let d = await getJson(`https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`);
        if (!d) d = await getJson(`https://api.eu.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`);
        return d && d.map((j) => ({
            ats, company: slug, id: j.id, title: j.text, location: j.categories?.location ?? null,
            department: j.categories?.department || j.categories?.team || null, workplaceType: j.workplaceType ?? null,
            url: j.hostedUrl, createdAt: j.createdAt ? new Date(j.createdAt).toISOString() : null,
            description: descriptions ? j.descriptionPlain ?? text(j.description) : undefined,
        }));
    }
    if (ats === 'ashby') {
        const d = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`);
        return d && d.jobs.map((j) => ({
            ats, company: slug, id: j.id, title: j.title, location: j.location ?? null,
            department: j.department ?? null, workplaceType: j.workplaceType ?? null, remote: j.isRemote ?? null,
            url: j.jobUrl, publishedAt: j.publishedAt ?? null,
            salary: j.compensation?.compensationTierSummary ?? null,
            description: descriptions ? j.descriptionPlain ?? text(j.descriptionHtml) : undefined,
        }));
    }
    if (ats === 'smartrecruiters') {
        // Lists postings 100 at a time; descriptions need one extra request per job.
        const out = [];
        for (let offset = 0; ; offset += 100) {
            const d = await getJson(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings?limit=100&offset=${offset}`);
            if (!d) return null;
            for (const p of d.content || []) {
                const detail = descriptions ? await getJson(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings/${p.id}`) : null;
                const sec = detail?.jobAd?.sections || {};
                out.push({
                    ats, company: p.company?.name || slug, id: String(p.id), title: p.name?.trim(),
                    location: p.location?.fullLocation || [p.location?.city, p.location?.country?.toUpperCase()].filter(Boolean).join(', ') || null,
                    department: p.department?.label || null, remote: p.location?.remote ?? null,
                    url: detail?.postingUrl || `https://jobs.smartrecruiters.com/${slug}/${p.id}`, postedAt: p.releasedDate ?? null,
                    description: descriptions ? text(['jobDescription', 'qualifications', 'additionalInformation'].map((k) => sec[k]?.text || '').join(' ')) : undefined,
                });
            }
            if (!d.content?.length || offset + 100 >= (d.totalFound || 0)) return out;
        }
    }
    if (ats === 'recruitee') {
        const d = await getJson(`https://${encodeURIComponent(slug)}.recruitee.com/api/offers/`);
        return d && (d.offers || []).map((o) => ({
            ats, company: o.company_name || slug, id: String(o.id), title: o.title?.trim(), location: o.location || null,
            department: o.department || null, remote: o.remote ?? null, url: o.careers_url, postedAt: o.published_at || o.created_at || null,
            salary: o.salary && (o.salary.min || o.salary.max) ? `${o.salary.min ?? ''}-${o.salary.max ?? ''} ${o.salary.currency ?? ''} ${o.salary.period ?? ''}`.trim() : null,
            description: descriptions ? text([o.description, o.requirements].filter(Boolean).join(' ')) : undefined,
        }));
    }
    if (ats === 'workable') {
        const d = await getJson(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(slug)}?details=${descriptions}`);
        return d && (d.jobs || []).map((j) => ({
            ats, company: d.name || slug, id: j.shortcode, title: j.title?.trim(),
            location: [j.city, j.state, j.country].filter(Boolean).join(', ') || null,
            department: j.department || null, remote: j.telecommuting ?? null, url: j.url || j.shortlink,
            postedAt: j.published_on || j.created_at || null,
            description: descriptions ? text(j.description) : undefined,
        }));
    }
    if (ats === 'personio') {
        // XML feed on <slug>.jobs.personio.de (or .com).
        for (const t of tld ? [tld] : ['de', 'com']) {
            const xml = await getJson(`https://${encodeURIComponent(slug)}.jobs.personio.${t}/xml`, 4, true);
            if (!xml || !xml.includes('<workzag-jobs')) continue;
            const tag = (b, name) => {
                const m = b.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
                return m ? unescape(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').trim()) : null;
            };
            return [...xml.matchAll(/<position>([\s\S]*?)<\/position>/g)].map(([, b]) => {
                const id = tag(b, 'id');
                return {
                    ats, company: tag(b, 'subcompany') || slug, id, title: tag(b, 'name'), location: tag(b, 'office'),
                    department: tag(b, 'department'), url: `https://${slug}.jobs.personio.${t}/job/${id}`,
                    employmentType: [tag(b, 'employmentType'), tag(b, 'schedule')].filter(Boolean).join(', ') || null,
                    createdAt: tag(b, 'createdAt'),
                    description: descriptions ? text([...b.matchAll(/<jobDescription>([\s\S]*?)<\/jobDescription>/g)].map(([, d]) => `${tag(d, 'name') || ''} ${tag(d, 'value') || ''}`).join(' ')) : undefined,
                };
            });
        }
        return null;
    }
    if (ats === 'teamtailor') {
        // RSS feed on <slug>.teamtailor.com/jobs.rss.
        const xml = await getJson(`https://${slug}.teamtailor.com/jobs.rss`, 4, true);
        if (!xml || !xml.includes('<rss')) return null;
        const tag = (b, name) => {
            const m = b.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
            return m ? unescape(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').trim()) : null;
        };
        const company = tag(xml.split('<item>')[0], 'title') || slug;
        return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, b]) => {
            const link = tag(b, 'link');
            const locs = [...b.matchAll(/<tt:location>([\s\S]*?)<\/tt:location>/g)].map(([, l]) => [tag(l, 'tt:city') || tag(l, 'tt:name'), tag(l, 'tt:country')].filter(Boolean).join(', '));
            return {
                ats, company, id: (link || '').match(/\/jobs\/(\d+)/)?.[1] || tag(b, 'guid'), title: tag(b, 'title'),
                location: locs.filter(Boolean).join(' / ') || null, department: tag(b, 'tt:department'),
                remote: tag(b, 'remoteStatus'), url: link, publishedAt: tag(b, 'pubDate') ? new Date(tag(b, 'pubDate')).toISOString() : null,
                description: descriptions ? text(tag(b, 'description')) : undefined,
            };
        });
    }
    if (ats === 'breezy') {
        // JSON list on <slug>.breezy.hr/json (no descriptions in the feed).
        const d = await getJson(`https://${encodeURIComponent(slug)}.breezy.hr/json`);
        return Array.isArray(d) ? d.map((j) => ({
            ats, company: j.company?.name || slug, id: j.id, title: j.name?.trim(), location: j.location?.name ?? null,
            department: j.department || null, remote: (j.locations || [j.location]).some((l) => l?.is_remote) || null,
            employmentType: j.type?.name ?? null, url: j.url, publishedAt: j.published_date ?? null,
            salary: j.salary ? String(j.salary) : null,
        })) : null;
    }
    throw new Error(`Unsupported ATS: ${ats}`);
}
