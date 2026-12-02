import { checkAccess } from "../../server/auth";
import { HttpError, handler, json, readBody, requireMethod } from "../../server/http";
import { fetchPages, type FetchError } from "../../server/tinyfish";
import type { EventCandidate, EventRead } from "../../shared/types";

const MAX_PER_CALL = 5;
const MAX_TEXT = 7000;
const RETRY_BUDGET_MS = 22_000;

const FAILURE: Record<string, string> = {
  bot_blocked: "The site blocked automated reading.",
  login_required: "The page needs a login.",
  page_not_found: "The page no longer exists.",
  empty_content: "The page came back empty.",
  timeout: "The page took too long to load.",
};

async function read(candidates: EventCandidate[]): Promise<Map<string, EventRead>> {
  const { results, errors } = await fetchPages(
    candidates.map((c) => c.url),
    { purpose: "Read hackathon or student club pages: dates, location, size, sponsor tiers and sponsorship contact." },
  );
  const out = new Map<string, EventRead>();
  for (const c of candidates) {
    const r = results.find((x) => x.url === c.url);
    const text = [r?.description, r?.text].filter(Boolean).join("\n\n").trim();
    if (r && text) {
      out.set(c.url, { candidate: c, page: { url: c.url, title: r.title || c.title, text: text.slice(0, MAX_TEXT) } });
    } else {
      const e: FetchError | undefined = errors.find((x) => x.url === c.url);
      out.set(c.url, { candidate: c, failure: (e && FAILURE[e.error]) ?? "Couldn't load the page." });
    }
  }
  return out;
}

export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const started = Date.now();
  const body = await readBody<{ candidates?: EventCandidate[] }>(req);
  const candidates = (body.candidates ?? []).filter((c) => c && typeof c.url === "string");
  if (candidates.length === 0) throw new HttpError(400, "No pages to read.");
  if (candidates.length > MAX_PER_CALL) throw new HttpError(400, `Send at most ${MAX_PER_CALL} pages per call.`);
  if (candidates.some((c) => !/^https?:\/\//i.test(c.url))) throw new HttpError(400, "Only web pages can be read.");

  const outcomes = await read(candidates);
  const failed = candidates.filter((c) => "failure" in outcomes.get(c.url)!);
  if (failed.length && Date.now() - started < RETRY_BUDGET_MS) {
    const retry = await read(failed).catch(() => new Map<string, EventRead>());
    for (const [url, v] of retry) if ("page" in v) outcomes.set(url, v);
  }

  return json({ outcomes: candidates.map((c) => outcomes.get(c.url)!), spend: { tinyfish: 0, ai: 0 } });
});
