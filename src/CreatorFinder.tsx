import { useState } from "react";
import { NICHES, type NicheId } from "../shared/niches";
import {
  PLATFORM_LABEL,
  type Candidate,
  type Platform,
  type Profile,
  type ReadOutcome,
  type ScoredCreator,
  type Skipped,
} from "../shared/types";
import { api, compact } from "./api";
import { toCsv } from "./csv";

type Phase =
  | { kind: "idle" }
  | { kind: "searching" }
  | { kind: "reading"; done: number; total: number }
  | { kind: "scoring"; count: number }
  | { kind: "done" }
  | { kind: "error"; message: string };

const BATCH = 5;
const PARALLEL = 3;

export default function CreatorFinder() {
  const [niche, setNiche] = useState<NicheId>("agents");
  const [platforms, setPlatforms] = useState<Platform[]>(["tiktok", "instagram"]);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [rows, setRows] = useState<ScoredCreator[]>([]);
  const [skipped, setSkipped] = useState<Skipped[]>([]);
  const [ranNiche, setRanNiche] = useState<NicheId>("agents");

  const busy = phase.kind === "searching" || phase.kind === "reading" || phase.kind === "scoring";

  function togglePlatform(p: Platform) {
    setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));
  }

  async function find() {
    setRows([]);
    setSkipped([]);
    setRanNiche(niche);
    try {
      setPhase({ kind: "searching" });
      const { candidates } = await api<{ candidates: Candidate[] }>("creators-search", { niche, platforms });
      if (candidates.length === 0) {
        setPhase({ kind: "error", message: "Search found no creators for this niche. Try another niche or platform." });
        return;
      }

      const batches: Candidate[][] = [];
      for (let i = 0; i < candidates.length; i += BATCH) batches.push(candidates.slice(i, i + BATCH));
      let done = 0;
      setPhase({ kind: "reading", done, total: candidates.length });
      const outcomes: ReadOutcome[] = [];
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(PARALLEL, batches.length) }, async () => {
          while (next < batches.length) {
            const batch = batches[next++];
            try {
              const res = await api<{ outcomes: ReadOutcome[] }>("creators-read", { candidates: batch });
              outcomes.push(...res.outcomes);
            } catch (err) {
              outcomes.push(...batch.map((candidate) => ({ candidate, failure: (err as Error).message })));
            }
            done += batch.length;
            setPhase({ kind: "reading", done, total: candidates.length });
          }
        }),
      );

      const readable = outcomes.filter((o): o is Extract<ReadOutcome, { profile: Profile }> => "profile" in o);
      const unreadable: Skipped[] = outcomes
        .filter((o): o is Extract<ReadOutcome, { failure: string }> => "failure" in o)
        .map((o) => ({ candidate: o.candidate, why: o.failure }));

      if (readable.length === 0) {
        setSkipped(unreadable);
        setPhase({ kind: "error", message: "None of the profiles could be read this time. Try again in a minute." });
        return;
      }

      setPhase({ kind: "scoring", count: readable.length });
      const scored = await api<{ scored: ScoredCreator[]; skipped: Skipped[] }>("creators-score", {
        niche,
        items: readable.map(({ candidate, profile }) => ({ candidate, profile })),
      });
      setRows(scored.scored);
      setSkipped([...scored.skipped, ...unreadable]);
      setPhase({ kind: "done" });
    } catch (err) {
      setPhase({ kind: "error", message: (err as Error).message });
    }
  }

  function exportCsv() {
    const csv = toCsv(
      ["platform", "handle", "profile_url", "followers", "fit_score", "reason", "email", "link", "found_via"],
      rows.map((r) => [
        PLATFORM_LABEL[r.candidate.platform],
        `@${r.profile.handle}`,
        r.candidate.profileUrl,
        r.profile.followers ?? "",
        r.score,
        r.reason,
        r.profile.email ?? "",
        r.profile.link ?? "",
        r.candidate.evidence.url,
      ]),
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `creators-${ranNiche}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <section>
      <div className="controls">
        <label className="field">
          <span>Niche</span>
          <select value={niche} onChange={(e) => setNiche(e.target.value as NicheId)} disabled={busy}>
            {NICHES.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </select>
        </label>
        <div className="field" role="group" aria-labelledby="platforms-label">
          <span id="platforms-label">Platforms</span>
          <div className="toggles">
            {(["tiktok", "instagram"] as Platform[]).map((p) => (
              <label key={p} className="toggle">
                <input type="checkbox" checked={platforms.includes(p)} onChange={() => togglePlatform(p)} disabled={busy} />
                {PLATFORM_LABEL[p]}
              </label>
            ))}
          </div>
        </div>
        <button className="primary" onClick={find} disabled={busy || platforms.length === 0}>
          {busy ? "Working" : "Find creators"}
        </button>
      </div>
      <p className="hint">
        Searches public posts from the last six months, reads up to 15 public profiles, and keeps creators with 200 to
        100k followers.
      </p>

      <Progress phase={phase} />

      {rows.length > 0 && (
        <>
          <div className="results-head">
            <h2>
              {rows.length} {rows.length === 1 ? "creator" : "creators"}, best fit first
            </h2>
            <button onClick={exportCsv}>Export CSV</button>
          </div>
          <ol className="creators">
            {rows.map((r) => (
              <CreatorRow key={r.candidate.profileUrl} row={r} niche={ranNiche} />
            ))}
          </ol>
        </>
      )}

      {skipped.length > 0 && (
        <details className="skipped">
          <summary>
            {skipped.length} not shown
          </summary>
          <ul>
            {skipped.map((s) => (
              <li key={s.candidate.profileUrl}>
                <a href={s.candidate.profileUrl} target="_blank" rel="noreferrer">
                  @{s.candidate.handle}
                </a>{" "}
                <span className="muted">
                  {PLATFORM_LABEL[s.candidate.platform]}
                  {s.followers != null ? `, ${compact(s.followers)} followers` : ""}. {s.why}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Progress({ phase }: { phase: Phase }) {
  if (phase.kind === "idle" || phase.kind === "done") return null;
  if (phase.kind === "error") return <p className="error">{phase.message}</p>;
  const label =
    phase.kind === "searching"
      ? "Searching public posts"
      : phase.kind === "reading"
        ? `Reading profiles: ${phase.done} of ${phase.total}`
        : `Scoring ${phase.count} creators`;
  const pct = phase.kind === "searching" ? 10 : phase.kind === "reading" ? 15 + (75 * phase.done) / phase.total : 92;
  return (
    <div className="progress" role="status" aria-live="polite">
      <span>{label}</span>
      <div className="bar">
        <div style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function CreatorRow({ row, niche }: { row: ScoredCreator; niche: NicheId }) {
  const { candidate, profile, score, reason } = row;
  const [draft, setDraft] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [draftError, setDraftError] = useState("");
  const [copied, setCopied] = useState(false);

  async function makeDraft() {
    setDrafting(true);
    setDraftError("");
    try {
      const res = await api<{ draft: string }>("creators-draft", { niche, candidate, profile });
      setDraft(res.draft);
    } catch (err) {
      setDraftError((err as Error).message);
    } finally {
      setDrafting(false);
    }
  }

  async function copy() {
    if (!draft) return;
    await navigator.clipboard.writeText(draft);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const tier = score >= 80 ? "high" : score >= 50 ? "mid" : "low";
  const linkHref = profile.link ? (profile.link.startsWith("http") ? profile.link : `https://${profile.link}`) : null;

  return (
    <li className="creator">
      <div className={`score ${tier}`} title="Fit score out of 100">
        {score}
      </div>
      <div className="who">
        <div className="line1">
          <a href={candidate.profileUrl} target="_blank" rel="noreferrer" className="handle">
            @{profile.handle}
          </a>
          <span className="muted">
            {PLATFORM_LABEL[candidate.platform]}, {compact(profile.followers)} followers
          </span>
        </div>
        <p className="reason">{reason}</p>
        <p className="meta">
          {profile.email || linkHref ? (
            <>
              {profile.email && <a href={`mailto:${profile.email}`}>{profile.email}</a>}
              {profile.email && linkHref && <span className="sep">·</span>}
              {linkHref && (
                <a href={linkHref} target="_blank" rel="noreferrer">
                  {profile.link}
                </a>
              )}
            </>
          ) : (
            <span className="muted">No public contact in bio. DM on {PLATFORM_LABEL[candidate.platform]}.</span>
          )}
        </p>
        <p className="meta muted">
          Found via{" "}
          <a href={candidate.evidence.url} target="_blank" rel="noreferrer">
            {candidate.evidence.title.slice(0, 90) || "this post"}
          </a>
        </p>
        {draft !== null && (
          <div className="draft">
            <textarea readOnly value={draft} rows={6} />
            <div className="draft-actions">
              <button onClick={copy}>{copied ? "Copied" : "Copy"}</button>
              <button onClick={makeDraft} disabled={drafting}>
                {drafting ? "Writing" : "Rewrite"}
              </button>
            </div>
          </div>
        )}
        {draftError && <p className="error">{draftError}</p>}
      </div>
      <div className="actions">
        {draft === null && (
          <button onClick={makeDraft} disabled={drafting}>
            {drafting ? "Writing" : "Draft outreach"}
          </button>
        )}
      </div>
    </li>
  );
}
