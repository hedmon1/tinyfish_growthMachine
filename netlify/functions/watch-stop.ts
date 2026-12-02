import { checkAccess } from "../../server/auth";
import { handler, json, requireMethod } from "../../server/http";
import { deleteMonitor } from "../../server/tinyfish";
import { emptyRecord, loadAll, saveRecord, toRow } from "../../server/watch";

/** Deletes this app's monitors in TinyFish so they stop costing money, and clears saved history. */
export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const all = await loadAll();
  const rows = await Promise.all(
    all.map(async ({ competitor, record }) => {
      if (record.monitorId) await deleteMonitor(record.monitorId);
      const next = emptyRecord(competitor.id);
      await saveRecord(next);
      return toRow(competitor, next);
    }),
  );
  return json({ rows, watching: false, spend: { tinyfish: 0, ai: 0 } });
});
