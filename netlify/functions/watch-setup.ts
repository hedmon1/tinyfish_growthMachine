import { checkAccess } from "../../server/auth";
import { handler, json, requireMethod } from "../../server/http";
import { MONITOR_RUN_USD, createMonitor, listMonitors } from "../../server/tinyfish";
import { applyCheck, loadAll, saveRecord, toRow } from "../../server/watch";
import { MONITOR_CRON, MONITOR_PREFIX, MONITOR_PURPOSE } from "../../shared/competitors";

/**
 * Creates one daily TinyMonitor Page Monitor per competitor. Safe to press
 * twice: competitors that already have a monitor (here or in TinyFish) are reused.
 */
export default handler(async (req) => {
  requireMethod(req, "POST");
  checkAccess(req);

  const site = process.env.URL;
  const token = process.env.WEBHOOK_TOKEN;
  const webhookUrl =
    site?.startsWith("https://") && token
      ? `${site}/.netlify/functions/watch-webhook?token=${encodeURIComponent(token)}`
      : undefined;

  const existing = await listMonitors();
  const all = await loadAll();
  let tinyfish = 0;
  let ai = 0;

  const rows = await Promise.all(
    all.map(async ({ competitor, record }) => {
      if (record.monitorId) return toRow(competitor, record);
      const name = `${MONITOR_PREFIX}${competitor.name} pricing`;
      const found = existing.find((m) => m.name === name);
      if (found) {
        const next = { ...record, monitorId: found.id };
        await saveRecord(next);
        return toRow(competitor, next);
      }
      try {
        const { monitor, run } = await createMonitor({
          name,
          url: competitor.url,
          cron: MONITOR_CRON,
          purpose: MONITOR_PURPOSE,
          webhookUrl,
        });
        tinyfish += MONITOR_RUN_USD;
        const text = run?.results?.[0]?.text ?? null;
        const checked = await applyCheck(competitor, { ...record, monitorId: monitor.id }, text, {
          error: text === null ? run?.errors?.[0]?.error ?? "Baseline had no page text." : null,
        });
        ai += checked.cost;
        await saveRecord(checked.record);
        return toRow(competitor, checked.record);
      } catch (err) {
        const next = { ...record, lastOutcome: "failed" as const, lastError: err instanceof Error ? err.message : "Setup failed." };
        await saveRecord(next);
        return toRow(competitor, next);
      }
    }),
  );

  return json({ rows, watching: rows.some((r) => r.monitorId), webhook: Boolean(webhookUrl), spend: { tinyfish, ai } });
});
