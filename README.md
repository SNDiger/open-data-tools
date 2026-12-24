# open-data-tools

Small, dependency-free Node.js tools for public data sources that changed or are awkward to use in 2026. Each tool is a plain ES module plus a command-line script that prints JSON Lines.

| Tool | What it does | Source |
|---|---|---|
| [steam-reviews](steam-reviews/) | Steam user reviews and game data through the **new** `IUserReviewsService/GetAppReviews` API (the old `store.steampowered.com/appreviews` endpoint was switched off on 22 October 2026) | Steam Web API |
| [steam-charts](steam-charts/) | Steam charts: top 100 most played (peak players, last week's rank), top sellers, specials, new releases and coming soon with prices and discounts | Steam Web API + store feed |
| [ats-jobs](ats-jobs/) | Open jobs of any company on Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee, Workable, Personio, Teamtailor or Breezy HR (title, location, department, URL, salary where published) | Public job-board APIs and feeds of those nine ATS |
| [workday-jobs](workday-jobs/) | Job postings from any Workday career site (`*.myworkdayjobs.com`), past the 2,000-result cap | Workday's public career-site JSON |
| [app-store-reviews](app-store-reviews/) | Apple App Store customer reviews (rating, title, text, version, date) per country, up to 500 per app and country | Apple customer-reviews RSS |
| [podcast-episodes](podcast-episodes/) | Apple Podcasts search, top charts by genre, and full episode lists from each podcast's RSS feed | iTunes Search API + podcast RSS |
| [bluesky-search](bluesky-search/) | Bluesky post search **without an account** (keywords, hashtags, date range, language, author), paging past 100 results | Bluesky AppView API |
| [hn-who-is-hiring](hn-who-is-hiring/) | Hacker News monthly "Who is hiring?" threads as structured job posts (company, roles, location, remote, salary, visa) | HN Algolia API |
| [ted-tenders](ted-tenders/) | EU public tenders and contract awards from TED by keyword, country, CPV code, deadline and value, paging past 250 results | TED Search API v3 |
| [uk-tenders](uk-tenders/) | UK public tenders and contract awards from Find a Tender by keyword, CPV code, region, value and open deadline, with winning suppliers | Find a Tender OCDS API |
| [rdap-domain-check](rdap-domain-check/) | Domain availability and registration data through RDAP, the IETF successor of WHOIS, with DNS-over-HTTPS fallback | IANA RDAP bootstrap + registries |

Also here: [nginx-location-tester](nginx-location-tester/), a JetBrains IDE plugin (Java) that shows which nginx `location` block handles a URL.

No API keys, no browser, no proxy. Requires Node.js 20 or newer.

```bash
git clone https://github.com/SNDiger/open-data-tools.git
cd open-data-tools
node steam-reviews/cli.js 620 --max 200 > portal2-reviews.jsonl
node steam-charts/cli.js specials --cc gb > uk-deals.jsonl
node ats-jobs/cli.js https://boards.greenhouse.io/stripe lever:palantir --title engineer > eng-jobs.jsonl
node workday-jobs/cli.js https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite --max 100 > nvidia-jobs.jsonl
node rdap-domain-check/cli.js mybrand.com mybrand.io mybrand.ai
node podcast-episodes/cli.js --chart technology --max 50 > tech-podcasts.jsonl
node bluesky-search/cli.js "#opendata" --max 300 > opendata-posts.jsonl
node hn-who-is-hiring/cli.js --months 3 --keyword rust --remote > rust-jobs.jsonl
node ted-tenders/cli.js cloud --country DE --since 2026-12-01 > de-cloud-tenders.jsonl
node uk-tenders/cli.js software --open --days 7 > uk-software-tenders.jsonl
node app-store-reviews/cli.js 310633997 --country us,gb --max 200 > whatsapp-reviews.jsonl
```

## Need it hosted?

Every tool here also runs as a hosted Apify Actor with scheduling, CSV/Excel export, webhooks, and an API, so you do not have to run or maintain anything. You pay per result and Apify gives new accounts free monthly credit:

- [Steam Reviews Scraper](https://apify.com/rotiro/steam-scraper)
- [Workday Jobs Scraper](https://apify.com/rotiro/workday-jobs-scraper)
- [Career Site Jobs Scraper (Greenhouse, Lever, Ashby and 12 more ATS)](https://apify.com/rotiro/ats-jobs-scraper)
- [Domain Availability Checker & WHOIS (RDAP) + DNS](https://apify.com/rotiro/domain-checker)
- [Bluesky Scraper](https://apify.com/rotiro/bluesky-scraper)
- [Apple Podcasts Scraper](https://apify.com/rotiro/apple-podcasts-scraper)
- [Hacker News Scraper](https://apify.com/rotiro/hacker-news-scraper)
- [App Store Scraper](https://apify.com/rotiro/app-store-scraper)
- [EU TED Tenders Scraper](https://apify.com/rotiro/eu-tenders-scraper)
- [UK Find a Tender Scraper](https://apify.com/rotiro/uk-tenders-scraper)

More hosted tools from the same author: [Company Hiring Signals](https://apify.com/rotiro/company-hiring-signals), [SEC EDGAR Scraper](https://apify.com/rotiro/sec-edgar-scraper), [OpenAlex Papers Scraper](https://apify.com/rotiro/openalex-papers-scraper).

## Notes

- Use these tools within each source's terms of use and rate limits. The clients already throttle and retry politely.
- This code was written and is maintained with the help of an AI assistant (Claude). Issues and pull requests are welcome.

## License

MIT
