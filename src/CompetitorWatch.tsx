import { useEffect, useState } from "react";
import type { WatchRow } from "../shared/types";
import { api, when } from "./api";

type ListResponse = { rows: WatchRow[]; watching: boolean; webhook?: boolean };

export default function CompetitorWatch() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [busy, setBusy] = useState<"" | "setup" | "run" | "stop">("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<ListResponse>("watch-list")
      .then(setData)
      .catch((err) => setError((err as Error).message));
  }, []);

  async function act(kind: "setup" | "run" | "stop") {
    if (kind === "stop" && !confirm("Delete the five monitors in TinyFish and clear their history here?")) return;
    setBusy(kind);
    setError("");
    try {
      const fn = kind === "setup" ? "watch-setup" : kind === "run" ? "watch-run" : "watch-stop";
      const res = await api<ListResponse>(fn, {});
      setData((cur) => ({ ...res, webhook: res.webhook ?? cur?.webhook }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  }

  if (!data && !error) return <p className="muted">Loading</p>;

  const changed = data?.rows.filter((r) => r.lastChange?.relevant) ?? [];

  return (
    <section>
      <p className="lede">
        Checks Browserbase, Firecrawl, Apify, Browser Use and Exa pricing pages every day at 9am New York time with
        TinyMonitor, and flags changes that make a TinyFish comparison post out of date. About $0.75 a month.
      </p>

      {data && !data.watching && (
        <div className="callout">
          <p>Not watching yet. Starting creates five monitors in the TinyFish account and saves today's pages as the baseline.</p>
          <button className="primary" onClick={() => act("setup")} disabled={busy !== ""}>
            {busy === "setup" ? "Creating monitors" : "Start watching"}
          </button>
        </div>
      )}

      {data?.watching && (
        <div className="toolbar">
          <button className="primary" onClick={() => act("run")} disabled={busy !== ""}>
            {busy === "run" ? "Checking five pages" : "Check now"}
          </button>
          <span className="muted">
            {changed.length > 0
              ? `${changed.length} ${changed.length === 1 ? "change needs" : "changes need"} attention.`
              : "No pricing changes that need attention."}
            {data.webhook === false && " Daily results show here once the site is deployed. Locally, use Check now."}
          </span>
          <button className="quiet" onClick={() => act("stop")} disabled={busy !== ""}>
            {busy === "stop" ? "Stopping" : "Stop watching"}
          </button>
        </div>
      )}

      {error && <p className="error">{error}</p>}

      {data && (
        <table className="watch">
          <thead>
            <tr>
              <th>Competitor</th>
              <th>Last checked</th>
              <th>What changed</th>
              <th>What to do</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <WatchRowView key={r.competitorId} row={r} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function status(r: WatchRow): { text: string; tone: "" | "alert" | "muted" | "bad" } {
  if (!r.monitorId) return { text: "Not watching", tone: "muted" };
  switch (r.lastOutcome) {
    case null:
      return { text: "Waiting for first check", tone: "muted" };
    case "baseline":
      return { text: "Baseline saved", tone: "muted" };
    case "unchanged":
      return r.lastChange
        ? { text: `No changes since ${when(r.lastChange.at)}`, tone: "muted" }
        : { text: "No changes", tone: "muted" };
    case "changed":
      return r.lastChange?.relevant === false
        ? { text: "Small change, not pricing", tone: "muted" }
        : { text: "Changed", tone: "alert" };
    case "failed":
      return { text: `Check failed. ${r.lastError ?? ""}`.trim(), tone: "bad" };
  }
}

function WatchRowView({ row }: { row: WatchRow }) {
  const [showDiff, setShowDiff] = useState(false);
  const s = status(row);
  const change = row.lastChange;
  const relevant = change?.relevant !== false;

  return (
    <>
      <tr>
        <td>
          <a href={row.url} target="_blank" rel="noreferrer" className="handle">
            {row.name}
          </a>
          <div className="muted small">Pricing page</div>
        </td>
        <td className="nowrap">{when(row.lastCheckedAt)}</td>
        <td>
          <div className={`status ${s.tone}`}>{s.text}</div>
          {change && relevant && <div>{change.summary}</div>}
          {change && (
            <button className="link" onClick={() => setShowDiff((v) => !v)}>
              {showDiff ? "Hide diff" : `Show diff from ${when(change.at)}`}
            </button>
          )}
        </td>
        <td>
          {change && relevant ? <div>{change.action}</div> : <span className="muted">Nothing to do</span>}
          <div className="small posts">
            {row.posts.map((p) => (
              <a key={p.url} href={p.url} target="_blank" rel="noreferrer">
                {p.title}
              </a>
            ))}
          </div>
        </td>
      </tr>
      {showDiff && change && (
        <tr className="diff-row">
          <td colSpan={4}>
            <pre className="diff">
              {change.diff.split("\n").map((line, i) => (
                <span key={i} className={line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : ""}>
                  {line}
                  {"\n"}
                </span>
              ))}
            </pre>
          </td>
        </tr>
      )}
    </>
  );
}
