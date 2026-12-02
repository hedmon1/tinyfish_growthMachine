import { checkAccess } from "../../server/auth";
import { handler, json, requireMethod } from "../../server/http";
import { MONITOR_RUN_USD, runMonitor } from "../../server/tinyfish";
import { applyCheck, loadAll, saveRecord, toRow } from "../../server/watch";

/** "Check now": runs every monitor immediately and diffs against the last saved copy. */
export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);
  const all = await loadAll();
  let tinyfish = 0;
  let ai = 0;

  const rows = await Promise.all(
    all.map(async ({ competitor, record }) => {
      if (!record.monitorId) return toRow(competitor, record);
      try {
        const run = await runMonitor(record.monitorId);
        const text = run.results?.[0]?.text ?? null;
        if (text !== null) tinyfish += MONITOR_RUN_USD;
        const checked = await applyCheck(competitor, record, text, {
          error: text === null ? run.errors?.[0]?.error ?? "TinyMonitor returned no page text." : null,
        });
        ai += checked.cost;
        await saveRecord(checked.record);
        return toRow(competitor, checked.record);
      } catch (err) {
        const next = {
          ...record,
          lastCheckedAt: new Date().toISOString(),
          lastOutcome: "failed" as const,
          lastError: err instanceof Error ? err.message : "Check failed.",
        };
        await saveRecord(next);
        return toRow(competitor, next);
      }
    }),
  );

  return json({ rows, watching: true, spend: { tinyfish, ai } });
});
