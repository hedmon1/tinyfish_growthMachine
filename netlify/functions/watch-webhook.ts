import { checkWebhookToken } from "../../server/auth";
import { HttpError, handler, json, readBody, requireMethod } from "../../server/http";
import { applyCheck, loadAll, saveRecord } from "../../server/watch";

type Payload = {
  fetch_monitor_id?: string;
  outcome?: string;
  diff?: string | null;
  judgment?: { is_relevant?: boolean | null; summary?: string | null } | null;
  results?: { text?: string | null }[];
  errors?: { error?: string }[];
};

/** TinyMonitor posts every scheduled daily run here. */
export default handler(async (req) => {
  requireMethod(req, "POST");
  checkWebhookToken(req);
  const p = await readBody<Payload>(req);
  if (!p.fetch_monitor_id) throw new HttpError(400, "Not a Page Monitor payload.");

  const match = (await loadAll()).find(({ record }) => record.monitorId === p.fetch_monitor_id);
  // A monitor this app doesn't know about. Say OK so TinyFish doesn't retry.
  if (!match) return json({ ok: true, ignored: true });

  const text = p.results?.[0]?.text ?? null;
  const { record } = await applyCheck(match.competitor, match.record, text, {
    diff: p.outcome === "changed" ? p.diff : null,
    summary: p.judgment?.summary ?? null,
    relevant: p.judgment?.is_relevant ?? null,
    error: text === null ? p.errors?.[0]?.error ?? "Scheduled run had no page text." : null,
  });
  await saveRecord(record);
  return json({ ok: true, outcome: record.lastOutcome });
});
