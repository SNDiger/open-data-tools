// Open jobs of one company from the public job-board APIs of Greenhouse, Lever, Ashby,
// SmartRecruiters, Recruitee and Workable (no key, no login).

const UA = { 'user-agent': 'open-data-tools/ats-jobs' };

async function getJson(url, tries = 4) {
    for (let a = 1; ; a++) {
        const res = await fetch(url, { headers: UA });
        if (res.ok) return res.json();
        if (res.status === 404) return null;
        if (a >= tries || (res.status < 500 && res.status !== 429)) throw new Error(`${res.status} ${url}`);
        await new Promise((r) => setTimeout(r, 1000 * 2 ** a));
    }
}

const text = (html) => (html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const unescape = (s) => (s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** A board URL (boards.greenhouse.io/stripe, jobs.lever.co/x, jobs.ashbyhq.com/openai, jobs.smartrecruiters.com/x,
 *  x.recruitee.com, apply.workable.com/x) or "ats:slug". */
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
    return null;
}

/** Returns an array of jobs, or null when the board does not exist. */
export async function fetchJobs({ ats, slug }, { descriptions = false } = {}) {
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
    throw new Error(`Unsupported ATS: ${ats}`);
}
