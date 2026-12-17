# ats-jobs

Open jobs of any company that hires through **Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee, Workable, Personio, Teamtailor or Breezy HR**, straight from their public job-board APIs, as JSON Lines: title, location, department, workplace type, URL, dates, salary range where Ashby publishes it, and optionally the plain-text description. No key, no login, one request per company.

```bash
# remote engineering roles at three companies
node ats-jobs/cli.js https://boards.greenhouse.io/stripe https://jobs.ashbyhq.com/openai lever:palantir \
  --title engineer --location remote > jobs.jsonl

# every open job with descriptions
node ats-jobs/cli.js greenhouse:stripe --descriptions > stripe.jsonl
```

Inputs: a board URL (`boards.greenhouse.io/<slug>`, `job-boards.greenhouse.io/<slug>`, `jobs.lever.co/<slug>`, `jobs.ashbyhq.com/<slug>`, `jobs.smartrecruiters.com/<slug>`, `<slug>.recruitee.com`, `apply.workable.com/<slug>`, `<slug>.jobs.personio.de`, `<slug>.teamtailor.com`, `<slug>.breezy.hr`) or the ATS name plus the slug (`greenhouse:stripe`, `recruitee:11bitstudios`, `workable:1000heads`, `personio:<slug>`, `teamtailor:<slug>`, `breezy:<slug>`). Filters: `--title word` and `--location word` (repeatable, case-insensitive). `--descriptions` adds the job text.

Example record:

```json
{"ats":"greenhouse","company":"stripe","id":"6042172","title":"Backend Engineer, Core Technology","location":"US-Remote, Chicago, Seattle, San Francisco","url":"https://stripe.com/jobs/search?gh_jid=6042172","updatedAt":"2026-11-19T12:12:18-05:00"}
```

Lever boards on the EU host (`jobs.eu.lever.co`) are tried automatically. SmartRecruiters needs one extra request per job for descriptions, so `--descriptions` is slower there. Personio boards are tried on `.de` and then `.com` when only the slug is given. Breezy's public feed has no descriptions.

## Hosted version

[Career Site Jobs Scraper](https://apify.com/rotiro/ats-jobs-scraper) on Apify covers 15 ATS (Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor and more), detects the ATS from a careers URL, can **search 8,000+ company job boards at once** by keyword, reports only new jobs between scheduled runs, and exports CSV/Excel. For hiring counts and trends per company, see [Company Hiring Signals](https://apify.com/rotiro/company-hiring-signals).
