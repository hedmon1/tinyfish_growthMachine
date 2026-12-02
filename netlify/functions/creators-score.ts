import { checkAccess } from "../../server/auth";
import { HttpError, handler, json, readBody, requireMethod } from "../../server/http";
import { chat, extractJson, plain } from "../../server/openrouter";
import { scoreMessages } from "../../server/prompts";
import { FOLLOWER_MAX, FOLLOWER_MIN, MAX_CANDIDATES, getNiche } from "../../shared/niches";
import type { Candidate, Profile, ScoredCreator, Skipped } from "../../shared/types";

export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const body = await readBody<{ niche?: string; items?: { candidate: Candidate; profile: Profile }[] }>(req);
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
    const res = await chat(scoreMessages(niche, inRange), { maxTokens: 1800 });
    cost = res.cost;
    const parsed = extractJson<{ results?: { key: string; score: number; reason: string }[] }>(res.text);
    const byKey = new Map((parsed.results ?? []).map((r) => [String(r.key).toLowerCase(), r]));
    scored = inRange.map(({ key, candidate, profile }) => {
      const r = byKey.get(key);
      const score = Math.max(0, Math.min(100, Math.round(Number(r?.score) || 0)));
      return { candidate, profile, score, reason: plain(r?.reason ?? "Not scored.") };
    });
    scored.sort((a, b) => b.score - a.score);
  }

  return json({ scored, skipped, spend: { tinyfish: 0, ai: cost } });
});
