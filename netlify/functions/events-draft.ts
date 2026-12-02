import { checkAccess } from "../../server/auth";
import { HttpError, handler, json, readBody, requireMethod } from "../../server/http";
import { chat, plain } from "../../server/openrouter";
import { eventDraftMessages } from "../../server/prompts";
import { cleanRequest } from "../../server/request";
import type { EventLead } from "../../shared/types";

/** Writes a sponsorship email for a person to review and send. This app never sends anything. */
export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const body = await readBody<{ lead?: EventLead; request?: string }>(req);
  if (!body.lead?.name) throw new HttpError(400, "Missing the hackathon or club to write to.");
  const { text, cost } = await chat(eventDraftMessages(body.lead, cleanRequest(body.request)), { maxTokens: 600, temperature: 0.6 });
  return json({ draft: plain(text.replace(/^["']|["']$/g, "")), spend: { tinyfish: 0, ai: cost } });
});
