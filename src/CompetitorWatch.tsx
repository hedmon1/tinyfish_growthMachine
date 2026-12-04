import { useEffect, useState } from "react";
import type { ArchiveHistory, WatchRow } from "../shared/types";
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

  const lastChecked = data?.rows.map((r) => r.lastCheckedAt).filter(Boolean).sort().at(-1) ?? null;

  return (
    <section>
      {data && !data.watching && (
        <div className="callout">
          <p>Checks 5 competitor pricing pages daily. About $0.75 a month.</p>
          <button className="primary" onClick={() => act("setup")} disabled={busy !== ""}>
            {busy === "setup" ? "Starting" : "Start watching"}
          </button>
        </div>
      )}

      {data?.watching && (
        <div className="toolbar">
          <button className="primary" onClick={() => act("run")} disabled={busy !== ""}>
            {busy === "run" ? "Checking" : "Check now"}
          </button>
          <span className="muted">
            {changed.length > 0 ? `${changed.length} ${changed.length === 1 ? "change" : "changes"}` : "No changes"}
            {lastChecked && ` · checked ${when(lastChecked)}`}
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
              <th>Change</th>
              <th>Update</th>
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

function status(r: WatchRow): { text: string; tone: "alert" | "muted" | "bad" } {
  if (!r.monitorId) return { text: "Not watching", tone: "muted" };
  if (r.lastOutcome === "failed") return { text: `Check failed. ${r.lastError ?? ""}`.trim(), tone: "bad" };
  if (r.lastOutcome === null) return { text: "Not checked yet", tone: "muted" };
  if (r.lastChange?.relevant !== false && r.lastChange) return { text: `Changed ${when(r.lastChange.at)}`, tone: "alert" };
  return { text: "No pricing change", tone: "muted" };
}

/** "2026-11-14" or an ISO time as "Nov 14". */
function day(value: string): string {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { month: "short", day: "numeric" });
}

type HistoryState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "done"; archive: ArchiveHistory };

function HistoryPanel({ row, state }: { row: WatchRow; state: HistoryState }) {
  if (state.kind === "loading") return <p className="muted small">Reading archived copies of the page</p>;

  const live = row.history.map((h) => ({ sort: h.at.slice(0, 10), when: day(h.at), summary: h.summary }));
  const archive = state.kind === "done" ? state.archive : null;
  const old = (archive?.changes ?? []).map((c) => ({ sort: c.to, when: `${day(c.from)} to ${day(c.to)}`, summary: c.summary }));
  const entries = [...live, ...old].sort((a, b) => (a.sort < b.sort ? 1 : a.sort > b.sort ? -1 : 0));
  const read = archive?.read ?? [];

  return (
    <div className="history">
      {state.kind === "error" && <p className="error">{state.message}</p>}
      {entries.length > 0 ? (
        <ol>
          {entries.map((e, i) => (
            <li key={i}>
              <span className="when">{e.when}</span>
              <span>{e.summary}</span>
            </li>
          ))}
        </ol>
      ) : (
        state.kind === "done" && <p className="muted small">No pricing changes found.</p>
      )}
      {read.length > 0 && (
        <p className="muted small">
          {read.length} archived copies compared, {day(read[0])} to {day(read[read.length - 1])}.
        </p>
      )}
    </div>
  );
}

function WatchRowView({ row }: { row: WatchRow }) {
  const [showDiff, setShowDiff] = useState(false);
  const [history, setHistory] = useState<HistoryState | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const s = status(row);
  const change = row.lastChange;
  const relevant = change?.relevant !== false;

  function toggleHistory() {
    const open = !showHistory;
    setShowHistory(open);
    if (!open || (history && history.kind !== "error")) return;
    setHistory({ kind: "loading" });
    api<{ history: ArchiveHistory }>("watch-history", { competitorId: row.competitorId })
      .then((res) => setHistory({ kind: "done", archive: res.history }))
      .catch((err) => setHistory({ kind: "error", message: (err as Error).message }));
  }

  return (
    <>
      <tr>
        <td>
          <a href={row.url} target="_blank" rel="noreferrer" className="handle">
            {row.name}
          </a>
          <div>
            <button className="link" onClick={toggleHistory} aria-expanded={showHistory}>
              {showHistory ? "Hide history" : "History"}
            </button>
          </div>
        </td>
        <td>
          <div className={`status ${s.tone}`}>{s.text}</div>
          {change && relevant && <div>{change.summary}</div>}
          {change && (
            <button className="link" onClick={() => setShowDiff((v) => !v)}>
              {showDiff ? "Hide diff" : "Diff"}
            </button>
          )}
        </td>
        <td>
          {change && relevant && (
            <>
              <div>{change.action}</div>
              <div className="small posts">
                {row.posts.map((p) => (
                  <a key={p.url} href={p.url} target="_blank" rel="noreferrer">
                    {p.title}
                  </a>
                ))}
              </div>
            </>
          )}
        </td>
      </tr>
      {showHistory && history && (
        <tr className="history-row">
          <td colSpan={3}>
            <HistoryPanel row={row} state={history} />
          </td>
        </tr>
      )}
      {showDiff && change && (
        <tr className="diff-row">
          <td colSpan={3}>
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
