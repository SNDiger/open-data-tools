# Workday jobs API: scrape any myworkdayjobs.com career site

Thousands of companies (NVIDIA, Salesforce, Walmart, Adobe, ...) publish jobs on Workday career sites such as `https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite`. The page itself loads jobs from a public JSON endpoint:

```
POST https://{tenant}.wd{N}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs
{"appliedFacets": {}, "limit": 20, "offset": 0, "searchText": ""}
```

This folder has a client for it (`workday.js`) and a command-line script (`cli.js`).

## Quick start

```bash
node workday-jobs/cli.js https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite --max 200 > jobs.jsonl
node workday-jobs/cli.js "https://salesforce.wd12.myworkdayjobs.com/External_Career_Site?q=data" --details
```

`--details` also fetches each job's full description (one extra request per job).

## Things that trip people up

- **Page size is 20.** Larger `limit` values are rejected.
- **Paging stops around 2,000 results.** For bigger sites the client splits the search by a facet (locations first, then job category) so every job is reached.
- **Node's built-in `fetch` (undici) often gets a Cloudflare 429 challenge** on Workday hosts, while plain `node:https` works. The client uses `node:https` for that reason.
- `postedOn` is relative text ("Posted 3 Days Ago"); the client converts it to a date.
- URLs on `*.myworkdaysite.com/recruiting/{tenant}/{site}` work too.

## Hosted version

For scheduled monitoring of many companies, "only new jobs since last run", and CSV/Excel export, use the [Workday Jobs Scraper on Apify](https://apify.com/rotiro/workday-jobs-scraper). For Greenhouse, Lever, Ashby, SmartRecruiters and 11 more ATS in one run, see the [Career Site Jobs Scraper](https://apify.com/rotiro/ats-jobs-scraper).
