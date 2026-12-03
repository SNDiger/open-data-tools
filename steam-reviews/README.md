# Steam reviews with the new GetAppReviews API (2026)

Steam switched off the old public review endpoint, `https://store.steampowered.com/appreviews/<appid>?json=1`, on **22 October 2026**. Code that used it now gets nothing back. The replacement is the Steam Web API method **`IUserReviewsService/GetAppReviews/v1`**. It needs no API key either.

This folder has a small client for it (`steam.js`) and a command-line script (`cli.js`).

## Quick start

```bash
node steam-reviews/cli.js 620 --max 500 > reviews.jsonl                 # newest 500 reviews of Portal 2
node steam-reviews/cli.js https://store.steampowered.com/app/730/ --lang english,koreana --type negative --max 200
node steam-reviews/cli.js 620 --details --max 0                         # game data + review score + current players
```

Options: `--max N`, `--filter recent|updated|helpful|funny`, `--lang all|english,...`, `--type all|positive|negative`, `--details`, `--cc us` (store country for prices).

## Migrating from `appreviews`

The new method takes one URL parameter, `input_json`, holding a JSON object:

```
https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?input_json={"appid":620,"filter":1,"languages":["all"],"review_type":0,"purchase_type":1,"num_per_page":100,"cursor":"*"}
```

| Old `appreviews` parameter | New `input_json` field |
|---|---|
| `filter=recent` / `updated` / `all` | `filter`: `1` recent, `2` updated, `0` helpful (with `day_range`), `3` funny |
| `language=english` | `languages`: array, e.g. `["english","koreana"]` or `["all"]` |
| `review_type=all/positive/negative` | `review_type`: `0` / `1` / `2` |
| `purchase_type=steam/all/non_steam_purchase` | `purchase_type`: `0` / `1` / `2` |
| `num_per_page` (max 100) | `num_per_page` (max 100) |
| `cursor` | `cursor` (start with `"*"`; stop when it repeats or no reviews come back) |
| `day_range` | `day_range` (only with `filter: 0`) |
| `filter_offtopic_activity` | `filter_offtopic_activity` (boolean) |
| - | **new:** `date_range_start`, `date_range_end` (Unix seconds) |
| - | **new:** `playtime_min_hours`, `playtime_max_hours` |
| - | **new:** `primarily_steam_deck` |

The response is under `response`: `reviews`, `cursor` and, on the first page, `query_summary` (review score description, total, positive and negative counts). Review objects keep the familiar fields (`recommendationid`, `review`, `voted_up`, `votes_up`, `author.playtime_at_review`, ...) and add some, such as reviewer `hardware` when shared and `deck_playtime_at_review`.

## Use it in code

```js
import { SteamClient, toReviewItem } from './steam-reviews/steam.js';

const steam = new SteamClient();
for await (const r of steam.reviews(620, { max: 300, filter: 'recent', languages: ['english'] })) {
    console.log(toReviewItem(r, { appId: '620' }));
}
```

## Hosted version

Need scheduled runs, CSV or Excel export, or many games at once without running code? The same client powers the [Steam Reviews Scraper on Apify](https://apify.com/rotiro/steam-scraper), billed per review.
