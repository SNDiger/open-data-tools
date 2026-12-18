# uk-tenders

Search UK public sector tenders and contract awards on **Find a Tender**, the UK government's central procurement platform (all notices under the Procurement Act 2023 and above-threshold contracts), through its official **OCDS API**. No key, no login. Output is JSON Lines, one notice per line, newest first.

```bash
# open software tenders published in the last 2 days
node uk-tenders/cli.js software --open > software.jsonl

# IT services (CPV 72...) contract awards in London (NUTS UKI) since 1 December, with winning suppliers
node uk-tenders/cli.js --kind awards --cpv 72 --region UKI --since 2026-12-01 > london-it-awards.jsonl

# cleaning or catering tenders worth 100k+, excluding "school"
node uk-tenders/cli.js cleaning catering --min-value 100000 --exclude school --days 7
```

Options: keywords (whole-word, OR-ed, matched in title, description, lot titles and buyer), `--exclude word`, `--cpv` (code or prefix, repeatable), `--region` (NUTS/ITL prefix such as `UKI` London or `UKM` Scotland, repeatable), `--kind tenders|awards|planning|all` (default `tenders`), `--days N` (default 2) or `--since` / `--until` dates, `--min-value`, `--open` (deadline still ahead), `--max N` (default 100). Updates and amendments of a notice are skipped; each notice appears once.

Example record (shortened):

```json
{"noticeId":"119877-2026","releaseDate":"2026-12-17T15:06:56Z","title":"Supply and Delivery of Laser Scanners and Maintenance","buyerName":"Scottish Police Authority","buyerTown":"Glasgow","buyerRegion":"UKM","category":"goods","cpvCodes":["38296000"],"cpvDescription":"Surveying instruments","regions":["UKM"],"value":null,"currency":null,"tenderDeadline":"2027-02-01T12:00:00Z","url":"https://www.find-tender.service.gov.uk/Notice/119877-2026"}
```

Records also carry the description, status, procedure, buyer postcode and website, lot titles, SME/VCSE suitability, net and gross value, and winning suppliers with the award value (for awards).

The API is filtered by date only, so keyword and CPV filters are applied locally while paging (100 notices per request). It allows short bursts and then asks clients to wait a few minutes; the tool waits automatically, so a window of several weeks can take 15 minutes or more.

Use as a module:

```js
import { searchNotices } from './fts.js';
for await (const t of searchNotices({ from: '2026-12-15T00:00:00', keywords: ['cyber'], openOnly: true }, { max: 50 })) console.log(t.title);
```

Source: Find a Tender, Cabinet Office. Contains public sector information licensed under the Open Government Licence v3.0.

## Hosted version

[UK Find a Tender Scraper](https://apify.com/rotiro/uk-tenders-scraper) on Apify runs the same search on a schedule, returns only notices that are new since the last run (tender alerts by email, Slack or webhook), and exports to CSV/Excel or an API. For EU tenders see [EU TED Tenders Scraper](https://apify.com/rotiro/eu-tenders-scraper).
