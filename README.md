# tinyfish_growthMachine

**Growth Kit for TinyFish**: three growth tools built entirely on TinyFish's own APIs.

- **Creator Finder** finds TikTok and Instagram creators (200 to 100k followers) who build with AI, agents, automation or code. It scores each one for fit with TinyFish's Ambassador and Student programs and drafts outreach when you ask.
- **Hackathons & Clubs** finds upcoming AI and student hackathons, or university AI and CS clubs that take sponsors. It pulls out dates, size, sponsor tiers and the sponsorship contact, scores sponsorship fit, and drafts a sponsorship email when you ask.
- **Competitor Watch** checks Browserbase, Firecrawl, Apify, Browser Use and Exa pricing pages every day. When a price, free tier or limit changes, it says which TinyFish comparison post is now out of date. **History** on each competitor shows its pricing changes over the last 3 months.

Built on TinyFish APIs. Not an official TinyFish product.

## Why these three

TinyFish grows through developers. Free Search and Fetch, the Ambassador and Student programs, hackathons, the accelerator and a large set of comparison posts ("TinyFish vs Firecrawl", "Apify alternatives") all bring people in. Three gaps stand out:

1. **Creator sourcing.** The programs reward people who already joined, but nothing finds the creators who already teach agents, automation and AI building to an audience. That's especially true on TikTok and Instagram, where TinyFish has little presence.
2. **Event and campus sourcing.** Sponsored hackathons (NUS, HackerEarth) and the Student and Regional Ambassador programs work, but finding the next event or club to back is manual. Sponsor pages already list dates, audience size, tiers and a contact; nobody is collecting them.
3. **Stale comparisons.** Comparison posts rank well and convert, but they go out of date the day a competitor changes pricing.

All three run on TinyFish itself (TinySearch, TinyFetch, TinyMonitor), so the tool doubles as a demo of the product.

## What it costs

| Action | TinyFish | AI (OpenRouter) |
| --- | --- | --- |
| One creator search (up to 15 profiles) | $0. Search and Fetch are free within the daily allowance | about $0.0005 (measured) |
| One outreach draft | $0 | well under $0.001 |
| One hackathon or club search (up to 10 pages) | $0 | $0.001 to $0.004 (measured) |
| One sponsorship email draft | $0 | well under $0.001 |
| Competitor Watch, 5 pages daily | $0.005 per run, about $0.75 a month | only when a page changes |
| Competitor history, 3 months | $0 (TinyFetch of archived copies) | about $0.0002 to $0.0004 per competitor, $0 when nothing changed |
| Check now (5 pages) | $0.025 | only when a page changes |

AI costs are with the default model, `deepseek/deepseek-v4.1-flash-1017`, measured on live runs on 2026-12-02. A frontier model like Claude Sonnet costs about 50 times more. The header shows what this browser session has spent.

## How it works

**Creator Finder**
1. `creators-search` runs two TinySearch queries per platform for the chosen niche (posts from the last 180 days, limited to tiktok.com or instagram.com). It pulls the handle from each result and dedupes, up to 15 creators.
2. `creators-read` reads each public profile with TinyFetch, logged out, 5 per call with one retry. It parses followers, bio, bio link and any email the creator lists in their bio. Profiles are cached for 7 days.
3. `creators-score` drops anyone outside 200 to 100k followers. An AI model then scores the rest 0 to 100 with a one-line reason.
4. `creators-draft` writes a DM only when you click **Draft outreach**. You copy it and send it yourself.

**Hackathons & Clubs**
1. `events-search` runs two or three TinySearch queries. For hackathons it searches Devpost, MLH and Luma plus the open web, using pages from the last 120 days and looking at next year from September on. For clubs it looks for "sponsor us" pages and sponsorship packets. A region adds a country to the query and geo-targets the search. Results are deduped per organizer (a club's sponsor page and its PDF count once), up to 10 pages.
2. `events-read` reads each page or PDF with TinyFetch, 5 per call with one retry, and explains failures (blocked, login wall, gone).
3. `events-score` asks the AI model to pull out only facts on the page (name, dates, location, format, audience, sponsor tiers, sponsorship contact) and score fit 0 to 100. The server then drops listing pages and events that already ended, ignores malformed dates, and **keeps a contact only if it literally appears on the page**, so the model can't invent an email.
4. `events-draft` writes a sponsorship email only when you click **Draft pitch**. It offers credits, a "Best use of TinyFish" prize, a workshop and an accelerator intro, with `[prize amount]` left for TinyFish to fill in.

**Competitor Watch**
1. **Start watching** (`watch-setup`) creates one TinyMonitor Page Monitor per pricing page. Each runs daily at 9am New York time and has a purpose describing what counts as a pricing change. The first run is the baseline.
2. On the deployed site, TinyMonitor posts each daily result to `watch-webhook`. The app keeps the diff and TinyMonitor's own judgment. For relevant changes, it asks the AI model what TinyFish should do, naming the comparison post to update.
3. **Check now** (`watch-run`) runs every monitor immediately and diffs against the last saved copy.
4. **Stop watching** (`watch-stop`) deletes the monitors in TinyFish so they stop costing money.
5. Every pricing change the monitor finds is also added to that competitor's change log (last 30 kept).
6. **History** (`watch-history`) covers the 3 months before watching started. It lists the competitor's Internet Archive snapshots, picks up to 10 spread over the 3 months, and reads them with TinyFetch. The code pulls out the lines with prices, limits and credits, skips captures that came back incomplete, and compares each copy with the one before. Only pairs that differ go to the AI, which writes one line per real change. The monitor's latest copy is added as today. Archived copies are cached for good and the history for 12 hours. The timeline shows archive changes and the change log together, newest first.

**Special requests (Creator Finder and Hackathons & Clubs)**

Type what you're after in the **Special request** box, for example "makes coding tutorials in Spanish" or "has a web scraping or agents track, in person". The request does two things:
1. **Search.** The AI turns it into two extra search queries, which run first so matching results lead the list. Searches also pass the request to TinySearch as its `purpose`, which ranks results against it. If that AI step fails, the raw request is used as a query, so search still works.
2. **Scoring.** Every creator or page is judged against the request: *Matches*, *Partly matches*, *Doesn't match*, or *Can't tell*, with a short note. A clear miss can't score above 40, so it sinks to the bottom. Drafts use the request as their angle when the result fits it.

A request adds a fraction of a cent of AI cost per search. It's capped at 300 characters.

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
| `OPENROUTER_MODEL` | Optional. Defaults to `deepseek/deepseek-v4.1-flash-1017`. Set a stronger model such as `anthropic/claude-sonnet-5.5` for better judgment at about 50x the cost |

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
