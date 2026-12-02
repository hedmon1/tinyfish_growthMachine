# tinyfish_growthMachine

**Growth Kit for TinyFish**: two growth tools built entirely on TinyFish's own APIs.

- **Creator Finder** finds TikTok and Instagram creators (200 to 100k followers) who build with AI, agents, automation or code. It scores each one for fit with TinyFish's Ambassador and Student programs and drafts outreach when you ask.
- **Competitor Watch** checks Browserbase, Firecrawl, Apify, Browser Use and Exa pricing pages every day. When a price, free tier or limit changes, it says which TinyFish comparison post is now out of date.

Built on TinyFish APIs. Not an official TinyFish product.

## Why these two

TinyFish grows through developers. Free Search and Fetch, the Ambassador and Student programs, hackathons, the accelerator and a large set of comparison posts ("TinyFish vs Firecrawl", "Apify alternatives") all bring people in. Two gaps stand out:

1. **Creator sourcing.** The programs reward people who already joined, but nothing finds the creators who already teach agents, automation and AI building to an audience. That's especially true on TikTok and Instagram, where TinyFish has little presence.
2. **Stale comparisons.** Comparison posts rank well and convert, but they go out of date the day a competitor changes pricing.

Both tools run on TinyFish itself (TinySearch, TinyFetch, TinyMonitor), so the tool doubles as a demo of the product.

## What it costs

| Action | TinyFish | AI (OpenRouter) |
| --- | --- | --- |
| One creator search (up to 15 profiles) | $0. Search and Fetch are free within the daily allowance | about $0.01 |
| One outreach draft | $0 | under $0.01 |
| Competitor Watch, 5 pages daily | $0.005 per run, about $0.75 a month | only when a page changes |
| Check now (5 pages) | $0.025 | only when a page changes |

The header shows what this browser session has spent.

## How it works

**Creator Finder**
1. `creators-search` runs two TinySearch queries per platform for the chosen niche (posts from the last 180 days, limited to tiktok.com or instagram.com). It pulls the handle from each result and dedupes, up to 15 creators.
2. `creators-read` reads each public profile with TinyFetch, logged out, 5 per call with one retry. It parses followers, bio, bio link and any email the creator lists in their bio. Profiles are cached for 7 days.
3. `creators-score` drops anyone outside 200 to 100k followers. An AI model then scores the rest 0 to 100 with a one-line reason.
4. `creators-draft` writes a DM only when you click **Draft outreach**. You copy it and send it yourself.

**Competitor Watch**
1. **Start watching** (`watch-setup`) creates one TinyMonitor Page Monitor per pricing page. Each runs daily at 9am New York time and has a purpose describing what counts as a pricing change. The first run is the baseline.
2. On the deployed site, TinyMonitor posts each daily result to `watch-webhook`. The app keeps the diff and TinyMonitor's own judgment. For relevant changes, it asks the AI model what TinyFish should do, naming the comparison post to update.
3. **Check now** (`watch-run`) runs every monitor immediately and diffs against the last saved copy.
4. **Stop watching** (`watch-stop`) deletes the monitors in TinyFish so they stop costing money.

## Guardrails

- Only public pages, read logged out. No logins, no CAPTCHA bypass, at most 15 profiles per search.
- Contact details are only what a creator published in their own bio. No email guessing or enrichment.
- Nothing is sent automatically: no DMs, no emails.
- Every endpoint needs the access code, so strangers can't spend your credits. The webhook needs its own token.

## Run it locally

You need Node 20 or newer.

1. Create a TinyFish API key at [agent.tinyfish.ai/api-keys](https://agent.tinyfish.ai/api-keys). It must be a **personal** key, because team keys can't manage Monitors. Then create an OpenRouter key at [openrouter.ai/keys](https://openrouter.ai/keys).
2. Copy `.env.example` to `.env` and fill it in. `.env` is git-ignored.
3. Run:

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173 and enter your `ACCESS_CODE`. Locally the functions run inside Vite and save data to `.data/` instead of Netlify Blobs. Daily webhooks can't reach localhost, so use **Check now** there.

Tests (no keys needed, the network is mocked):

```bash
npm test
```

## Deploy to Netlify

1. Push this repo to GitHub. In Netlify, choose **Add new site > Import an existing project** and pick the repo. `netlify.toml` already sets the build command (`npm run build`), the publish folder (`dist`) and the functions folder.
2. In **Site configuration > Environment variables**, add:

| Variable | Value |
| --- | --- |
| `TINYFISH_API_KEY` | Your personal TinyFish key |
| `OPENROUTER_API_KEY` | Your OpenRouter key |
| `ACCESS_CODE` | The passcode people type to open the site |
| `WEBHOOK_TOKEN` | A long random string (`openssl rand -hex 24`) |
| `OPENROUTER_MODEL` | Optional. Defaults to `anthropic/claude-sonnet-5.5` |

3. Deploy, open the site, and press **Start watching** on the Competitor Watch tab. Monitors created from the deployed site get the webhook URL automatically. If you pressed Start watching locally first, press **Stop watching** and start again on the live site so the monitors get the webhook.

Netlify Blobs (creator cache and watch history) needs no setup.

## Project layout

```
src/                 React front end (one page, two tabs)
netlify/functions/   One file per endpoint
server/              Shared server code: TinyFish and OpenRouter clients, parsing, prompts, storage
shared/              Types, niches and the competitor list used by both sides
tests/               Vitest suites with real TikTok/Instagram page fixtures
```

To watch different competitors, edit `shared/competitors.ts`. To change niches or search queries, edit `shared/niches.ts`.
