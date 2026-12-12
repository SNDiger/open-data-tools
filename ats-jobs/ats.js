// Open jobs of one company from the public job-board APIs of Greenhouse, Lever and Ashby (no key, no login).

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

/** "https://boards.greenhouse.io/stripe", "jobs.lever.co/spotify", "jobs.ashbyhq.com/openai" or "greenhouse:stripe". */
export function parseBoard(s) {
    const t = String(s).trim();
    let m = t.match(/greenhouse\.io\/(?:embed\/job_board\?for=)?([\w-]+)/i) || t.match(/^greenhouse:([\w-]+)$/i);
    if (m) return { ats: 'greenhouse', slug: m[1] };
    m = t.match(/lever\.co\/([\w.-]+)/i) || t.match(/^lever:([\w.-]+)$/i);
    if (m) return { ats: 'lever', slug: m[1] };
    m = t.match(/ashbyhq\.com\/([\w.%-]+)/i) || t.match(/^ashby:([\w.%-]+)$/i);
    if (m) return { ats: 'ashby', slug: decodeURIComponent(m[1]) };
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
    throw new Error(`Unsupported ATS: ${ats}`);
}
