import { checkAccess } from "../../server/auth";
import { buildHistory } from "../../server/history";
import { HttpError, handler, json, readBody, requireMethod } from "../../server/http";
import { loadRecord } from "../../server/watch";
import { COMPETITORS } from "../../shared/competitors";

/** Pricing changes over the last few months, from Internet Archive copies of the page. */
export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const body = await readBody<{ competitorId?: string; refresh?: boolean }>(req);
  const competitor = COMPETITORS.find((c) => c.id === body.competitorId);
  if (!competitor) throw new HttpError(400, "Unknown competitor.");
  const record = await loadRecord(competitor.id);
  const { history, cost } = await buildHistory(competitor, record.lastText, { refresh: body.refresh === true });
  return json({ history, spend: { tinyfish: 0, ai: cost } });
});
