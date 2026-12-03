#!/usr/bin/env node
// Usage: node workday-jobs/cli.js <Workday careers URL> [--search "data engineer"] [--max 100] [--details] > jobs.jsonl
import { HttpClient, WorkdaySite, parseSite, toJob } from './workday.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const url = args.find((a, i) => !a.startsWith('--') && !(i > 0 && ['--search', '--max'].includes(args[i - 1])));
const ref = parseSite(url);
if (!ref || ref.invalid) {
    console.error('Usage: node workday-jobs/cli.js https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite [--search text] [--max 100] [--details]');
    process.exit(1);
}
const log = { info: (m) => console.error(m), warning: (m) => console.error(m) };
const site = new WorkdaySite(new HttpClient({ log }), ref, { log });
const res = await site.list({ searchText: opt('search', ref.searchText), facets: ref.facets, maxJobs: Number(opt('max', 100)) });
if (!res) { console.error('No response from this Workday site'); process.exit(2); }
const now = new Date();
for (const stub of res.jobs) {
    const detail = args.includes('--details') ? await site.detail(stub.externalPath).catch(() => null) : null;
    console.log(JSON.stringify(toJob(ref, stub, detail, { now })));
}
console.error(`${ref.tenant}: ${res.jobs.length} of ${res.total} jobs`);
