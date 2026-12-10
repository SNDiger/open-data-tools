# app-store-reviews

Apple **App Store customer reviews** as JSON Lines: rating, title, text, app version, date and helpful votes, per country. Uses Apple's public customer-reviews RSS feed, so there is no API key, login or browser. Reviewer names are left out on purpose.

```bash
# newest 500 US reviews of WhatsApp
node app-store-reviews/cli.js https://apps.apple.com/us/app/whatsapp-messenger/id310633997 > whatsapp-us.jsonl

# most helpful reviews in three countries
node app-store-reviews/cli.js 310633997 --country us,gb,de --sort mosthelpful --max 200 > helpful.jsonl
```

Options: `--country` (two-letter codes, comma separated), `--sort mostrecent|mosthelpful`, `--max` (up to 500, Apple's limit per app and country).

Example record:

```json
{"appId":"310633997","country":"us","reviewId":"14890193417","rating":1,"title":"Can't receive verification code","text":"Can't receive verification code","appVersion":"26.47.74","date":"2026-12-09T05:57:34.000Z","helpfulVotes":0,"totalVotes":0}
```

Limits: Apple returns at most 10 pages of 50 reviews per app and country, and rate-limits at roughly 20 requests per minute; the client waits between pages and retries on 429/5xx.

## Hosted version

[App Store Scraper](https://apify.com/rotiro/app-store-scraper) on Apify collects the same reviews for many apps and countries at once, plus app details, keyword search rankings, top charts and every app of a developer, on a schedule, with CSV/Excel export and an API.
