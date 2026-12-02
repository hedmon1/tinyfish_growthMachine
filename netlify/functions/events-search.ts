import { checkAccess } from "../../server/auth";
import { buildQueries, candidatesFrom } from "../../server/events";
import { HttpError, handler, json, readBody, requireMethod } from "../../server/http";
import { cleanRequest, requestQueries } from "../../server/request";
import { search } from "../../server/tinyfish";
import { MAX_EVENT_PAGES, getRegion, type EventKind } from "../../shared/events";

export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const body = await readBody<{ kind?: EventKind; region?: string; request?: string }>(req);
  const kind = body.kind === "clubs" ? "clubs" : body.kind === "hackathons" ? "hackathons" : null;
  if (!kind) throw new HttpError(400, "Pick hackathons or campus clubs.");
  const region = getRegion(body.region ?? "any");
  if (!region) throw new HttpError(400, "Pick a region.");

  const request = cleanRequest(body.request);
  const base = buildQueries(kind, region);
  const target =
    kind === "hackathons"
      ? "upcoming hackathons a developer-tools company could sponsor"
      : "university AI and computer science student clubs that accept company sponsors";
  // A special request adds its own queries, run first so its matches lead the list.
  const extra = request
    ? await requestQueries(target, region.phrase ? `${target} in ${region.phrase}` : target, request)
    : { queries: [], cost: 0 };
  const queries = [
    ...extra.queries.map((query) => ({ query, location: region.location })),
    ...base,
  ];
  const purpose = `Find ${target}.${request ? ` Special request: ${request}` : ""}`;
  const settled = await Promise.allSettled(queries.map((q) => search({ ...q, purpose })));
  const ok = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  if (ok.length === 0) {
    const first = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
    throw first?.reason instanceof Error ? first.reason : new HttpError(502, "TinySearch failed.");
  }

  return json({
    candidates: candidatesFrom(ok, MAX_EVENT_PAGES),
    searches: { ran: queries.length, failed: queries.length - ok.length, requestQueries: extra.queries },
    spend: { tinyfish: 0, ai: extra.cost },
  });
});
