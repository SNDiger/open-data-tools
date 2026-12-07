# Bluesky post search without an account

Most guides say Bluesky post search needs a login: `app.bsky.feed.searchPosts` on the public endpoint `public.api.bsky.app` answers **403**. Bluesky's main AppView, **`api.bsky.app`**, answers the same query without authentication. Two catches, both handled here:

1. **Cursors are refused without login** (403). So the client pages backwards in time: each request asks for posts older than the oldest one already seen (`until`), newest first, and drops duplicates.
2. **`#hashtag` queries combined with `until` are rejected** (`InvalidRequest`). The client sends hashtags through the `tag` parameter instead, which works.

With `--sort top` only the first page (100 posts) is available anonymously.

## Quick start

```bash
node bluesky-search/cli.js "open data" --max 500 > posts.jsonl
node bluesky-search/cli.js "#python" --lang en --since 2026-11-01 --max 1000 > python.jsonl
node bluesky-search/cli.js "release" --author bsky.app --max 50
```

Each line is one post: `url`, `uri`, `text`, `createdAt`, `langs`, `authorHandle`, `authorName`, `likes`, `reposts`, `replies`, `quotes`, `isReply`, `hashtags`.

Options: `--max N`, `--sort latest|top`, `--since` / `--until` (date or ISO time), `--lang` (e.g. `en`), `--author` (handle or DID).

## Use it from code

```js
import { searchPosts, toRecord } from './bluesky-search/bluesky.js';
for await (const p of searchPosts({ q: '#opendata', max: 300 })) console.log(toRecord(p));
```

Be polite: keep `--max` reasonable and do not run many searches in parallel. Only public posts are returned.

## Need it hosted?

[Bluesky Scraper](https://apify.com/rotiro/bluesky-scraper) on Apify runs the same search on a schedule, plus profiles, followers, follows and reply threads, with CSV/Excel export and an API.
