import { checkAccess } from "../../server/auth";
import { cleanLeads, type RawLead } from "../../server/events";
import { HttpError, handler, json, readBody, requireMethod } from "../../server/http";
import { chat, extractJson } from "../../server/openrouter";
import { eventScoreMessages } from "../../server/prompts";
import { cleanRequest } from "../../server/request";
import { getRegion, type EventKind } from "../../shared/events";
import type { EventPage } from "../../shared/types";

const MAX_PER_CALL = 5;

export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const body = await readBody<{ kind?: EventKind; region?: string; pages?: EventPage[]; request?: string }>(req);
  const request = cleanRequest(body.request);
  const kind = body.kind === "clubs" ? "clubs" : body.kind === "hackathons" ? "hackathons" : null;
  if (!kind) throw new HttpError(400, "Pick hackathons or campus clubs.");
  const region = getRegion(body.region ?? "any");
  if (!region) throw new HttpError(400, "Pick a region.");
  const pages = (body.pages ?? []).filter((p) => p && typeof p.url === "string" && typeof p.text === "string");
  if (pages.length === 0) throw new HttpError(400, "No pages to score.");
  if (pages.length > MAX_PER_CALL) throw new HttpError(400, `Score at most ${MAX_PER_CALL} pages per call.`);

  const today = new Date().toISOString().slice(0, 10);
  const { text, cost } = await chat(eventScoreMessages(kind, region, pages, today, request), { maxTokens: 2800 });
  const parsed = extractJson<{ results?: RawLead[] }>(text);
  const { leads, skipped } = cleanLeads(kind, parsed.results ?? [], pages, today, request !== null);
  return json({ leads, skipped, spend: { tinyfish: 0, ai: cost } });
});
