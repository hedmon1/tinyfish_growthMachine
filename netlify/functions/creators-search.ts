import { checkAccess } from "../../server/auth";
import { HttpError, handler, json, readBody, requireMethod } from "../../server/http";
import { candidateFromResult } from "../../server/parse";
import { cleanRequest, requestQueries } from "../../server/request";
import { search } from "../../server/tinyfish";
import { MAX_CANDIDATES, getNiche } from "../../shared/niches";
import type { Candidate, Platform } from "../../shared/types";

const DOMAIN: Record<Platform, string> = { tiktok: "tiktok.com", instagram: "instagram.com" };
const LOOKBACK_DAYS = 180;

export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const body = await readBody<{ niche?: string; platforms?: Platform[]; request?: string }>(req);
  const niche = getNiche(body.niche ?? "");
  if (!niche) throw new HttpError(400, "Pick a niche.");
  const platforms = (body.platforms ?? []).filter((p): p is Platform => p === "tiktok" || p === "instagram");
  if (platforms.length === 0) throw new HttpError(400, "Pick at least one platform.");

  const request = cleanRequest(body.request);
  const afterDate = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  // A special request adds its own queries, run first so its matches lead the list.
  const extra = request
    ? await requestQueries("TikTok and Instagram creators", `${niche.label}: ${niche.brief}`, request)
    : { queries: [], cost: 0 };
  const queries = [...extra.queries, ...niche.queries];
  const jobs = platforms.flatMap((platform) => queries.map((query) => ({ platform, query })));
  const settled = await Promise.allSettled(
    jobs.map(async ({ platform, query }) => ({
      platform,
      results: await search({
        query,
        includeDomains: [DOMAIN[platform]],
        afterDate,
        purpose: `Find ${platform} creators in this niche: ${niche.brief}${request ? ` Special request: ${request}` : ""}`,
      }),
    })),
  );
  const ok = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  if (ok.length === 0) {
    const first = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
    throw first?.reason instanceof Error ? first.reason : new HttpError(502, "TinySearch failed.");
  }

  // Dedupe per platform, then interleave so "both" gets a fair mix.
  const byPlatform = new Map<Platform, Candidate[]>(platforms.map((p) => [p, []]));
  const seen = new Set<string>();
  for (const { platform, results } of ok) {
    for (const r of results) {
      const c = candidateFromResult(platform, r);
      if (!c) continue;
      const key = `${platform}:${c.handle.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      byPlatform.get(platform)!.push(c);
    }
  }
  const candidates: Candidate[] = [];
  for (let i = 0; candidates.length < MAX_CANDIDATES; i++) {
    let added = false;
    for (const p of platforms) {
      const c = byPlatform.get(p)![i];
      if (c && candidates.length < MAX_CANDIDATES) {
        candidates.push(c);
        added = true;
      }
    }
    if (!added) break;
  }

  return json({
    candidates,
    searches: { ran: jobs.length, failed: jobs.length - ok.length, requestQueries: extra.queries },
    spend: { tinyfish: 0, ai: extra.cost },
  });
});
