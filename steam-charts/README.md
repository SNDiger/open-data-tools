# steam-charts

Steam's ranked charts as JSON Lines, from public endpoints with no API key:

| Chart | Source | Rows |
|---|---|---|
| `mostPlayed` | Steam Web API `ISteamChartsService/GetMostPlayedGames` | top 100 by today's peak concurrent players, with last week's rank |
| `topSellers`, `specials`, `newReleases`, `comingSoon` | Store `featuredcategories` feed for one country | name, price, original price, discount %, discount end, platforms |

```bash
node steam-charts/cli.js mostPlayed > most-played.jsonl              # ranks, app ids, peak players
node steam-charts/cli.js mostPlayed --top 20 --names                  # add name and price (about 1.6 s per game)
node steam-charts/cli.js specials topSellers --cc gb > uk-deals.jsonl # prices in GBP
```

Options: `--cc us` (store country for prices), `--top N` (1-100), `--names` (look up name and price for `mostPlayed` rows via `appdetails`).

Example records:

```json
{"chart":"mostPlayed","rank":1,"appId":730,"name":"Counter-Strike 2","peakPlayersToday":1314847,"lastWeekRank":1,"url":"https://store.steampowered.com/app/730/","isFree":true,"price":null,"currency":null}
{"chart":"specials","rank":1,"appId":996580,"name":"Spyro™ Reignited Trilogy","price":3.49,"originalPrice":34.99,"discountPercent":90,"currency":"GBP","discountEndsAt":"2026-12-17T18:00:00.000Z","windows":true,"mac":false,"linux":false,"url":"https://store.steampowered.com/app/996580/"}
```

The store feeds are short lists (about 10 to 30 items) and can include Valve hardware such as Steam Deck in `topSellers`. The client is shared with [steam-reviews](../steam-reviews/), so you can take any `appId` from a chart and pull its reviews.

Use as a module:

```js
import { steamChart } from './charts.js';
const top = await steamChart('mostPlayed', { top: 10, names: true });
```

## Hosted version

[Steam Reviews Scraper](https://apify.com/rotiro/steam-scraper) on Apify reads the same charts on a schedule and can add each charted game's details, current players and reviews in one run, with CSV/Excel export, webhooks and an API.
