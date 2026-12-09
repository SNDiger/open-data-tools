# hn-who-is-hiring

Turns Hacker News' monthly **"Ask HN: Who is hiring?"** threads into structured job posts (JSON Lines): company, roles, locations, remote / onsite / hybrid, salary, visa sponsorship, links and the full description.

Data comes from the public [HN Algolia API](https://hn.algolia.com/api). No key, no login, two requests per month of threads.

```bash
# latest month, every post
node hn-who-is-hiring/cli.js > jobs.jsonl

# last 3 months, remote Rust or Go jobs
node hn-who-is-hiring/cli.js --months 3 --keyword rust --keyword golang --remote > remote-jobs.jsonl
```

Options: `--months N` (1-24), `--keyword word` (repeatable, matches headline or description), `--remote` (only posts that say REMOTE in the first line).

Example record:

```json
{"type":"hiring-post","threadTitle":"Ask HN: Who is hiring? (December 2026)","company":"Qualcomm","roles":"Engineer","locations":"Canada | Remote(Canada)","remote":true,"onsite":false,"hybrid":false,"visaSponsorship":null,"salary":null,"headline":"Qualcomm | Canada | Full Time | Engineer | Remote(Canada)| QEMU","hnUrl":"https://news.ycombinator.com/item?id=50716653","urls":[]}
```

Posts are free text, so the field split follows the `Company | Role | Location | ...` convention and is best effort; `headline` and `description` always keep the original text.

Use as a module:

```js
import { hiringThreads, hiringPosts } from './hn.js';
const [thread] = await hiringThreads(1);
const posts = await hiringPosts(thread);
```

## Hosted version

[Hacker News Scraper](https://apify.com/rotiro/hacker-news-scraper) on Apify does the same on a schedule (up to 24 months, keyword and remote filters), plus HN search, comments and users, with CSV/Excel export, webhooks and an MCP endpoint for AI agents.
