import { checkAccess } from "../../server/auth";
import { HttpError, handler, json, readBody, requireMethod } from "../../server/http";
import { chat, extractJson, plain } from "../../server/openrouter";
import { scoreMessages } from "../../server/prompts";
import { NO_MATCH_SCORE_CAP, cleanMatch, cleanRequest } from "../../server/request";
import { FOLLOWER_MAX, FOLLOWER_MIN, MAX_CANDIDATES, getNiche } from "../../shared/niches";
import type { Candidate, Profile, ScoredCreator, Skipped } from "../../shared/types";

export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const body = await readBody<{ niche?: string; request?: string; items?: { candidate: Candidate; profile: Profile }[] }>(req);
  const request = cleanRequest(body.request);
  const niche = getNiche(body.niche ?? "");
  if (!niche) throw new HttpError(400, "Pick a niche.");
  const items = (body.items ?? []).filter((i) => i?.candidate && i?.profile);
  if (items.length === 0) throw new HttpError(400, "No creators to score.");
  if (items.length > MAX_CANDIDATES) throw new HttpError(400, `Score at most ${MAX_CANDIDATES} creators at once.`);

  const skipped: Skipped[] = [];
  const inRange: { key: string; candidate: Candidate; profile: Profile }[] = [];
  for (const { candidate, profile } of items) {
    const f = profile.followers;
    if (f === null || f < FOLLOWER_MIN || f > FOLLOWER_MAX) {
      skipped.push({
        candidate,
        followers: f,
        why: f === null ? "No follower count." : f < FOLLOWER_MIN ? "Under 200 followers." : "Over 100k followers.",
      });
    } else {
      inRange.push({ key: `${candidate.platform}:${candidate.handle.toLowerCase()}`, candidate, profile });
    }
  }

  let scored: ScoredCreator[] = [];
  let cost = 0;
  if (inRange.length) {
    const res = await chat(scoreMessages(niche, inRange, request), { maxTokens: 2200 });
    cost = res.cost;
    const parsed = extractJson<{
      results?: { key: string; score: number; reason: string; match?: string; match_note?: string }[];
    }>(res.text);
    const byKey = new Map((parsed.results ?? []).map((r) => [String(r.key).toLowerCase(), r]));
    scored = inRange.map(({ key, candidate, profile }) => {
      const r = byKey.get(key);
      let score = Math.max(0, Math.min(100, Math.round(Number(r?.score) || 0)));
      const base = { candidate, profile, reason: plain(r?.reason ?? "Not scored.") };
      if (!request) return { ...base, score };
      const match = cleanMatch(r?.match);
      if (match === "no") score = Math.min(score, NO_MATCH_SCORE_CAP);
      return { ...base, score, match, matchNote: plain(r?.match_note ?? "") };
    });
    scored.sort((a, b) => b.score - a.score);
  }

  return json({ scored, skipped, spend: { tinyfish: 0, ai: cost } });
});
