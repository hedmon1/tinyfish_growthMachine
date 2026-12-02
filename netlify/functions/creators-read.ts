import { checkAccess } from "../../server/auth";
import { HttpError, handler, json, readBody, requireMethod } from "../../server/http";
import { parseProfile } from "../../server/parse";
import { kv } from "../../server/store";
import { fetchPages } from "../../server/tinyfish";
import type { Candidate, Profile, ReadOutcome } from "../../shared/types";

const MAX_PER_CALL = 5;
const CACHE_DAYS = 7;
/** Only retry failures if the first pass left room under Netlify's 60s limit. */
const RETRY_BUDGET_MS = 22_000;

type Cached = { profile: Profile; at: number };
const cacheKey = (c: Candidate) => `profile:${c.platform}:${c.handle.toLowerCase()}`;

async function readBatch(candidates: Candidate[]): Promise<Map<string, Profile | string>> {
  const out = new Map<string, Profile | string>();
  const { results, errors } = await fetchPages(
    candidates.map((c) => c.profileUrl),
    { purpose: "Read public creator profiles: follower count, bio, bio link and any listed business email." },
  );
  for (const c of candidates) {
    const r = results.find((x) => x.url === c.profileUrl);
    if (!r) {
      const e = errors.find((x) => x.url === c.profileUrl);
      out.set(c.profileUrl, e?.error === "empty_content" ? "The page came back empty." : "Couldn't load the profile.");
      continue;
    }
    const parsed = parseProfile(c, r);
    out.set(c.profileUrl, "failure" in parsed ? parsed.failure : parsed);
  }
  return out;
}

export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const started = Date.now();
  const body = await readBody<{ candidates?: Candidate[] }>(req);
  const candidates = (body.candidates ?? []).filter((c) => c && c.profileUrl && c.handle);
  if (candidates.length === 0) throw new HttpError(400, "No creators to read.");
  if (candidates.length > MAX_PER_CALL) throw new HttpError(400, `Send at most ${MAX_PER_CALL} creators per call.`);
  for (const c of candidates) {
    if (!/^https:\/\/www\.(tiktok\.com\/@|instagram\.com\/)/.test(c.profileUrl)) {
      throw new HttpError(400, "Only TikTok and Instagram profile URLs can be read.");
    }
  }

  const store = kv();
  const outcomes = new Map<string, ReadOutcome>();
  const toFetch: Candidate[] = [];
  for (const c of candidates) {
    const hit = await store.get<Cached>(cacheKey(c));
    if (hit && Date.now() - hit.at < CACHE_DAYS * 86_400_000) {
      outcomes.set(c.profileUrl, { candidate: c, profile: hit.profile, cached: true });
    } else {
      toFetch.push(c);
    }
  }

  if (toFetch.length) {
    let pass = await readBatch(toFetch);
    const failed = toFetch.filter((c) => typeof pass.get(c.profileUrl) === "string");
    if (failed.length && Date.now() - started < RETRY_BUDGET_MS) {
      const retry = await readBatch(failed).catch(() => new Map<string, Profile | string>());
      pass = new Map([...pass, ...[...retry].filter(([, v]) => typeof v !== "string")]);
    }
    for (const c of toFetch) {
      const v = pass.get(c.profileUrl)!;
      if (typeof v === "string") {
        outcomes.set(c.profileUrl, { candidate: c, failure: v });
      } else {
        outcomes.set(c.profileUrl, { candidate: c, profile: v, cached: false });
        await store.set(cacheKey(c), { profile: v, at: Date.now() } satisfies Cached);
      }
    }
  }

  return json({
    outcomes: candidates.map((c) => outcomes.get(c.profileUrl)!),
    spend: { tinyfish: 0, ai: 0 },
  });
});
