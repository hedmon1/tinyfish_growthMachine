import { useState } from "react";
import { NICHES, type NicheId } from "../shared/niches";
import {
  PLATFORM_LABEL,
  type Candidate,
  type Platform,
  type Profile,
  type ReadOutcome,
  type ScoredCreator,
  type Skipped as SkippedCreator,
} from "../shared/types";
import { api, compact } from "./api";
import { toCsv } from "./csv";
import {
  DraftPanel,
  MatchTag,
  Progress,
  RequestBox,
  Skipped,
  downloadFile,
  inBatches,
  isBusy,
  scoreTier,
  useDraft,
  type Phase,
} from "./ui";

export default function CreatorFinder() {
  const [niche, setNiche] = useState<NicheId>("agents");
  const [platforms, setPlatforms] = useState<Platform[]>(["tiktok", "instagram"]);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [rows, setRows] = useState<ScoredCreator[]>([]);
  const [skipped, setSkipped] = useState<SkippedCreator[]>([]);
  const [ranNiche, setRanNiche] = useState<NicheId>("agents");
  const [request, setRequest] = useState("");
  const [ranRequest, setRanRequest] = useState("");
  const busy = isBusy(phase);

  function togglePlatform(p: Platform) {
    setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));
  }

  async function find() {
    setRows([]);
    setSkipped([]);
    setRanNiche(niche);
    const req = request.trim();
    setRanRequest(req);
    try {
      setPhase({ kind: "searching" });
      const { candidates } = await api<{ candidates: Candidate[] }>("creators-search", { niche, platforms, request: req });
      if (candidates.length === 0) {
        setPhase({ kind: "error", message: "Search found no creators for this niche. Try another niche or platform." });
        return;
      }

      setPhase({ kind: "reading", done: 0, total: candidates.length });
      const outcomes = await inBatches<Candidate, ReadOutcome>(
        candidates,
        5,
        3,
        async (batch) => {
          try {
            return (await api<{ outcomes: ReadOutcome[] }>("creators-read", { candidates: batch })).outcomes;
          } catch (err) {
            return batch.map((candidate) => ({ candidate, failure: (err as Error).message }));
          }
        },
        (done) => setPhase({ kind: "reading", done, total: candidates.length }),
      );

      const readable = outcomes.filter((o): o is Extract<ReadOutcome, { profile: Profile }> => "profile" in o);
      const unreadable: SkippedCreator[] = outcomes
        .filter((o): o is Extract<ReadOutcome, { failure: string }> => "failure" in o)
        .map((o) => ({ candidate: o.candidate, why: o.failure }));

      if (readable.length === 0) {
        setSkipped(unreadable);
        setPhase({ kind: "error", message: "None of the profiles could be read this time. Try again in a minute." });
        return;
      }

      setPhase({ kind: "scoring", count: readable.length });
      const scored = await api<{ scored: ScoredCreator[]; skipped: SkippedCreator[] }>("creators-score", {
        niche,
        request: req,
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
      ["platform", "handle", "profile_url", "followers", "fit_score", "reason", "request_match", "match_note", "email", "link", "found_via"],
      rows.map((r) => [
        PLATFORM_LABEL[r.candidate.platform],
        `@${r.profile.handle}`,
        r.candidate.profileUrl,
        r.profile.followers ?? "",
        r.score,
        r.reason,
        r.match ?? "",
        r.matchNote ?? "",
        r.profile.email ?? "",
        r.profile.link ?? "",
        r.candidate.evidence.url,
      ]),
    );
    downloadFile(`creators-${ranNiche}-${new Date().toISOString().slice(0, 10)}.csv`, csv);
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
      <RequestBox
        id="creator-request"
        value={request}
        onChange={setRequest}
        disabled={busy}
        onSubmit={() => platforms.length > 0 && find()}
        placeholder="e.g. makes coding tutorials in Spanish, or has reviewed an AI tool in a sponsored video"
      />
      <p className="hint">
        Searches public posts from the last six months, reads up to 15 public profiles, and keeps creators with 200 to
        100k followers. A special request adds its own searches and is checked against every creator.
      </p>

      <Progress phase={phase} noun={{ reading: "profiles", scoring: "creators" }} />

      {rows.length > 0 && (
        <>
          <div className="results-head">
            <h2>
              {rows.length} {rows.length === 1 ? "creator" : "creators"}, best fit first
              {ranRequest && <span className="for-request">for "{ranRequest}"</span>}
            </h2>
            <button onClick={exportCsv}>Export CSV</button>
          </div>
          <ol className="results">
            {rows.map((r) => (
              <CreatorRow key={r.candidate.profileUrl} row={r} niche={ranNiche} request={ranRequest} />
            ))}
          </ol>
        </>
      )}

      <Skipped
        items={skipped.map((s) => ({
          key: s.candidate.profileUrl,
          href: s.candidate.profileUrl,
          label: `@${s.candidate.handle}`,
          detail: `${PLATFORM_LABEL[s.candidate.platform]}${s.followers != null ? `, ${compact(s.followers)} followers` : ""}. ${s.why}`,
        }))}
      />
    </section>
  );
}

function CreatorRow({ row, niche, request }: { row: ScoredCreator; niche: NicheId; request: string }) {
  const { candidate, profile, score, reason } = row;
  const d = useDraft(async () => {
    const res = await api<{ draft: string }>("creators-draft", { niche, candidate, profile, request });
    return res.draft;
  });
  const linkHref = profile.link ? (profile.link.startsWith("http") ? profile.link : `https://${profile.link}`) : null;

  return (
    <li className="result">
      <div className={`score ${scoreTier(score)}`} title="Fit score out of 100">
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
        <MatchTag match={row.match} note={row.matchNote} />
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
        <DraftPanel d={d} />
      </div>
      <div className="actions">
        {d.draft === null && (
          <button onClick={d.make} disabled={d.drafting}>
            {d.drafting ? "Writing" : "Draft outreach"}
          </button>
        )}
      </div>
    </li>
  );
}

