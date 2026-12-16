# podcast-episodes

Apple Podcasts search, top charts and **full episode lists** as JSON Lines, with no key or login:

- `--search "term"`: podcasts from the iTunes Search API (title, author, genre, episode count, RSS feed URL).
- `--chart [genre]`: Apple's top podcasts chart per country, optionally by genre (up to 200).
- A podcast URL, Apple id or RSS feed URL: every episode in the podcast's own public RSS feed (title, description, release date, duration, audio URL, season and episode number).

```bash
node podcast-episodes/cli.js --search "true crime" --country gb --max 20 > podcasts.jsonl
node podcast-episodes/cli.js --chart technology --max 50 > tech-chart.jsonl
node podcast-episodes/cli.js https://podcasts.apple.com/us/podcast/acquired/id1050462261 > acquired-episodes.jsonl
```

Options: `--country us` (store country), `--max N` (podcasts for search/chart, episodes per podcast otherwise). Genres: arts, business, comedy, education, fiction, government, history, health-fitness, kids-family, leisure, music, news, religion-spirituality, science, society-culture, sports, technology, true-crime, tv-film.

Example episode (description shortened):

```json
{"type":"episode","podcastId":"1050462261","podcastTitle":"Acquired","episodeId":null,"title":"LEGO","description":"The LEGO Group has become the world’s biggest toy company with a single product…","releaseDate":"2026-12-07T03:09:48.000Z","durationSeconds":14484,"audioUrl":"https://pscrb.fm/rss/p/media.transistor.fm/4ee1874c/0e5413b4.mp3","url":"https://www.acquired.fm/episodes/lego","guid":"e64dae75-e910-4ac1-995d-d2766fcd27a2","explicit":false,"season":20,"episodeNumber":4,"episodeType":"full","source":"rss"}
```

How many episodes you get depends on the publisher's feed: most feeds carry the whole back catalogue (Acquired: 219), some only the latest few. The iTunes API allows about 20 calls a minute, so the client waits about 3 seconds between iTunes calls; feed downloads are not throttled.

Use as a module:

```js
import { Client, podcastEpisodes } from './podcasts.js';
const { podcast, episodes } = await podcastEpisodes(new Client(), '1050462261');
```

## Hosted version

[Apple Podcasts Scraper](https://apify.com/rotiro/apple-podcasts-scraper) runs searches, charts by genre and episode collection for many podcasts on a schedule, with CSV/Excel export, webhooks and an API.
