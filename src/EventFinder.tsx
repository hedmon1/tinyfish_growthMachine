import { useState } from "react";
import { EVENT_KINDS, REGIONS, type EventKind } from "../shared/events";
import type { EventCandidate, EventLead, EventPage, EventRead, EventSkipped } from "../shared/types";
import { api } from "./api";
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

export default function EventFinder() {
  const [kind, setKind] = useState<EventKind>("hackathons");
  const [region, setRegion] = useState("any");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [leads, setLeads] = useState<EventLead[]>([]);
  const [skipped, setSkipped] = useState<EventSkipped[]>([]);
  const [ran, setRan] = useState<EventKind>("hackathons");
  const [request, setRequest] = useState("");
  const [ranRequest, setRanRequest] = useState("");
  const busy = isBusy(phase);

  async function find() {
    setLeads([]);
    setSkipped([]);
    setRan(kind);
    const req = request.trim();
    setRanRequest(req);
    try {
      setPhase({ kind: "searching" });
      const { candidates } = await api<{ candidates: EventCandidate[] }>("events-search", { kind, region, request: req });
      if (candidates.length === 0) {
        setPhase({ kind: "error", message: "Search found nothing for this region. Try Anywhere." });
        return;
      }

      setPhase({ kind: "reading", done: 0, total: candidates.length });
      const reads = await inBatches<EventCandidate, EventRead>(
        candidates,
        5,
        2,
        async (batch) => {
          try {
            return (await api<{ outcomes: EventRead[] }>("events-read", { candidates: batch })).outcomes;
          } catch (err) {
            return batch.map((candidate) => ({ candidate, failure: (err as Error).message }));
          }
        },
        (done) => setPhase({ kind: "reading", done, total: candidates.length }),
      );
      const pages = reads.flatMap((r) => ("page" in r ? [r.page] : []));
      const unreadable: EventSkipped[] = reads.flatMap((r) =>
        "failure" in r ? [{ url: r.candidate.url, title: r.candidate.title, why: r.failure }] : [],
      );
      if (pages.length === 0) {
        setSkipped(unreadable);
        setPhase({ kind: "error", message: "None of the pages could be read this time. Try again in a minute." });
        return;
      }

      setPhase({ kind: "scoring", count: pages.length });
      const scored = await inBatches<EventPage, { leads: EventLead[]; skipped: EventSkipped[] }>(
        pages,
        5,
        2,
        async (batch) => [await api<{ leads: EventLead[]; skipped: EventSkipped[] }>("events-score", { kind, region, pages: batch, request: req })],
        () => undefined,
      );
      setLeads(scored.flatMap((s) => s.leads).sort((a, b) => b.score - a.score));
      setSkipped([...scored.flatMap((s) => s.skipped), ...unreadable]);
      setPhase({ kind: "done" });
    } catch (err) {
      setPhase({ kind: "error", message: (err as Error).message });
    }
  }

  function exportCsv() {
    const csv = toCsv(
      ["name", "type", "url", "organizer", "start", "end", "location", "format", "audience", "sponsorship", "contact", "fit_score", "reason", "request_match", "match_note"],
      leads.map((l) => [
        l.name, l.kind, l.url, l.organizer ?? "", l.startDate ?? "", l.endDate ?? "", l.location ?? "",
        l.format ?? "", l.audience ?? "", l.sponsorship ?? "", l.contact ?? "", l.score, l.reason, l.match ?? "", l.matchNote ?? "",
      ]),
    );
    downloadFile(`${ran}-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

  const noun = ran === "hackathons" ? "hackathons" : "clubs";

  return (
    <section>
      <div className="controls">
        <div className="field" role="radiogroup" aria-labelledby="kind-label">
          <span id="kind-label">Looking for</span>
          <div className="toggles">
            {EVENT_KINDS.map((k) => (
              <label key={k.id} className="toggle">
                <input
                  type="radio"
                  name="event-kind"
                  checked={kind === k.id}
                  onChange={() => setKind(k.id)}
                  disabled={busy}
                />
                {k.label}
              </label>
            ))}
          </div>
        </div>
        <label className="field">
          <span>Region</span>
          <select value={region} onChange={(e) => setRegion(e.target.value)} disabled={busy}>
            {REGIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" onClick={find} disabled={busy}>
          {busy ? "Working" : `Find ${kind === "hackathons" ? "hackathons" : "clubs"}`}
        </button>
      </div>
      <RequestBox
        id="event-request"
        value={request}
        onChange={setRequest}
        disabled={busy}
        onSubmit={find}
        placeholder={
          kind === "hackathons"
            ? "e.g. has a web scraping or agents track, in person, 200+ hackers"
            : "e.g. runs its own hackathon, or already partners with AI startups"
        }
      />
      <p className="hint">
        {kind === "hackathons"
          ? "Finds upcoming AI and student hackathons on Devpost, MLH, Luma and the open web, drops ones that already ended, and reads up to 10 event pages."
          : "Finds university AI and computer science clubs with sponsor pages or prospectuses, and reads up to 10 of them."}
      </p>

      <Progress phase={phase} noun={{ reading: "pages", scoring: "pages" }} />

      {leads.length > 0 && (
        <>
          <div className="results-head">
            <h2>
              {leads.length} {leads.length === 1 ? noun.slice(0, -1) : noun}, best fit first
              {ranRequest && <span className="for-request">for "{ranRequest}"</span>}
            </h2>
            <button onClick={exportCsv}>Export CSV</button>
          </div>
          <ol className="results">
            {leads.map((l) => (
              <LeadRow key={l.url} lead={l} request={ranRequest} />
            ))}
          </ol>
        </>
      )}

      <Skipped
        items={skipped.map((s) => ({
          key: s.url,
          href: s.url,
          label: s.title.slice(0, 70) || new URL(s.url).hostname,
          detail: s.why,
        }))}
      />
    </section>
  );
}

function fmtDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function dates(lead: EventLead): string | null {
  if (lead.startDate && lead.endDate && lead.startDate !== lead.endDate) {
    return `${fmtDate(lead.startDate)} to ${fmtDate(lead.endDate)}`;
  }
  const one = lead.startDate ?? lead.endDate;
  return one ? fmtDate(one) : null;
}

function LeadRow({ lead, request }: { lead: EventLead; request: string }) {
  const d = useDraft(async () => (await api<{ draft: string }>("events-draft", { lead, request })).draft);
  const facts = [dates(lead), lead.location, lead.format, lead.audience].filter(Boolean) as string[];
  const contactHref = lead.contact
    ? lead.contact.includes("@")
      ? `mailto:${lead.contact}`
      : lead.contact.startsWith("http")
        ? lead.contact
        : `https://${lead.contact}`
    : null;

  return (
    <li className="result">
      <div className={`score ${scoreTier(lead.score)}`} title="Sponsorship fit out of 100">
        {lead.score}
      </div>
      <div className="who">
        <div className="line1">
          <a href={lead.url} target="_blank" rel="noreferrer" className="handle">
            {lead.name}
          </a>
          <span className="muted">
            {lead.kind === "hackathon" ? "Hackathon" : "Club"}
            {lead.organizer && lead.organizer !== lead.name ? `, ${lead.organizer}` : ""}
          </span>
        </div>
        {facts.length > 0 && <p className="meta muted">{facts.join(" · ")}</p>}
        <p className="reason">{lead.reason}</p>
        <MatchTag match={lead.match} note={lead.matchNote} />
        {lead.sponsorship && (
          <p className="meta">
            <span className="muted">Sponsors: </span>
            {lead.sponsorship}
          </p>
        )}
        <p className="meta">
          {contactHref ? (
            <a href={contactHref} target="_blank" rel="noreferrer">
              {lead.contact}
            </a>
          ) : (
            <span className="muted">No sponsorship contact on the page. Use the page's contact form.</span>
          )}
        </p>
        <DraftPanel d={d} />
      </div>
      <div className="actions">
        {d.draft === null && (
          <button onClick={d.make} disabled={d.drafting}>
            {d.drafting ? "Writing" : "Draft pitch"}
          </button>
        )}
      </div>
    </li>
  );
}
