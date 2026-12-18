# ted-tenders

Search EU public tenders and contract awards on **TED (Tenders Electronic Daily)**, the EU's official procurement journal, through the official **TED Search API v3**. No key, no login. Output is JSON Lines, one notice per line, newest first.

```bash
# open tenders mentioning "cloud" from German buyers, published since 1 December
node ted-tenders/cli.js cloud --country DE --since 2026-12-01 > de-cloud.jsonl

# IT services (CPV 72*) contract awards across the EU, with winners
node ted-tenders/cli.js --cpv 72* --kind awards --max 500 > it-awards.jsonl

# tenders still open in January, worth 1M+, in French where available
node ted-tenders/cli.js --country FR --country BE --deadline-after 2027-01-01 --min-value 1000000 --lang fr
```

Options: keywords (full text, OR-ed), `--country` (ISO-2 or ISO-3, repeatable), `--cpv` (code or prefix like `72*`, repeatable), `--kind tenders|awards|planning|all` (default `tenders`), `--since` / `--until` (publication date), `--deadline-after`, `--min-value`, `--lang en|de|fr|...`, `--max N` (default 100). Paging past 250 results uses TED's iteration tokens.

Example record (shortened):

```json
{"publicationNumber":"865596-2026","publicationDate":"2026-12-14","noticeType":"cn-standard","formType":"competition","title":"Germany – Software implementation services – Beschaffung von Oracle Primavera Cloud inkl. Implementierungsleistungen","buyerName":"HafenCity Hamburg GmbH","buyerCity":"Hamburg","buyerCountry":"DE","contractNature":["services"],"procedureType":"open","cpvCodes":["72263000","48000000","72227000","72265000","72311100"],"tenderDeadline":"2027-01-15","url":"https://ted.europa.eu/en/notice/-/detail/865596-2026"}
```

Records also carry estimated and total value with currency, lot titles, description, framework-agreement flag, winners (for awards), and PDF/XML links. Language-dependent fields pick `--lang`, then English, then any language TED has.

Use as a module:

```js
import { searchTenders } from './ted.js';
for await (const t of searchTenders({ keywords: ['cybersecurity'], countries: ['NL'] }, { max: 50 })) console.log(t.title);
```

Source: TED, © European Union. Reuse is allowed with attribution (Commission Decision 2011/833/EU).

## Hosted version

[EU TED Tenders Scraper](https://apify.com/rotiro/eu-tenders-scraper) on Apify runs the same search on a schedule, can return only notices that are new since the last run (tender alerts), and exports to CSV/Excel, webhooks or an API. For UK tenders see [uk-tenders](../uk-tenders/) or the hosted [UK Find a Tender Scraper](https://apify.com/rotiro/uk-tenders-scraper).
