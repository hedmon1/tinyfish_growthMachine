import { checkAccess } from "../../server/auth";
import { handler, json } from "../../server/http";
import { loadAll, toRow } from "../../server/watch";

export default handler(async (req) => {
  checkAccess(req);
  const all = await loadAll();
  return json({
    rows: all.map(({ competitor, record }) => toRow(competitor, record)),
    watching: all.some(({ record }) => record.monitorId !== null),
    webhook: Boolean(process.env.WEBHOOK_TOKEN && process.env.URL?.startsWith("https://")),
  });
});
