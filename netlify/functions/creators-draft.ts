import { checkAccess } from "../../server/auth";
import { HttpError, handler, json, readBody, requireMethod } from "../../server/http";
import { chat, plain } from "../../server/openrouter";
import { draftMessages } from "../../server/prompts";
import { cleanRequest } from "../../server/request";
import { getNiche } from "../../shared/niches";
import type { Candidate, Profile } from "../../shared/types";

/** Writes a DM for a person to copy. This app never sends anything. */
export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const body = await readBody<{ niche?: string; candidate?: Candidate; profile?: Profile; request?: string }>(req);
  const niche = getNiche(body.niche ?? "");
  if (!niche) throw new HttpError(400, "Pick a niche.");
  if (!body.candidate || !body.profile) throw new HttpError(400, "Missing the creator to write to.");

  const { text, cost } = await chat(draftMessages(niche, body.candidate, body.profile, cleanRequest(body.request)), {
    maxTokens: 400,
    temperature: 0.6,
  });
  const draft = plain(text.replace(/^["']|["']$/g, ""));
  return json({ draft, spend: { tinyfish: 0, ai: cost } });
});
