#!/usr/bin/env node
// Usage: node ats-jobs/cli.js <board URL or ats:slug> [...more] [--title engineer] [--location remote] [--descriptions] > jobs.jsonl
import { parseBoard, fetchJobs } from './ats.js';

const args = process.argv.slice(2);
const values = (name) => args.flatMap((a, i) => (args[i - 1] === `--${name}` ? [a.toLowerCase()] : []));
const titles = values('title');
const locations = values('location');
const boards = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && args[i - 1] !== '--descriptions'));
if (!boards.length) {
    console.error('Usage: node ats-jobs/cli.js <job board URL or ats:slug> [...] [--title word] [--location word] [--descriptions]');
    process.exit(1);
}
let n = 0;
for (const b of boards) {
    const ref = parseBoard(b);
    if (!ref) { console.error(`Not a supported job board (greenhouse, lever, ashby, smartrecruiters, recruitee, workable, personio, teamtailor, breezy): ${b}`); continue; }
    const jobs = await fetchJobs(ref, { descriptions: args.includes('--descriptions') });
    if (!jobs) { console.error(`${b}: board not found`); continue; }
    let kept = 0;
    for (const j of jobs) {
        if (titles.length && !titles.some((t) => j.title.toLowerCase().includes(t))) continue;
        if (locations.length && !locations.some((l) => `${j.location} ${j.workplaceType ?? ''}`.toLowerCase().includes(l))) continue;
        console.log(JSON.stringify(j));
        kept++;
    }
    n += kept;
    console.error(`${ref.ats}:${ref.slug}: ${jobs.length} open jobs, ${kept} matching`);
}
console.error(`${n} jobs`);
