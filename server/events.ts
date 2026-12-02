import type { EventKind, Region } from "../shared/events";
import type { EventCandidate, EventLead, EventPage, EventSkipped } from "../shared/types";
import { plain } from "./openrouter";
import { NO_MATCH_SCORE_CAP, cleanMatch } from "./request";
import type { SearchResult } from "./tinyfish";

export type EventQuery = { query: string; includeDomains?: string[]; afterDate?: string; location?: string };

/** Search queries for one run. Hackathons look ahead; club sponsor pages are evergreen. */
export function buildQueries(kind: EventKind, region: Region, now = new Date()): EventQuery[] {
  // From September on, "upcoming" mostly means next year.
  const year = now.getUTCMonth() >= 8 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
  const where = region.phrase ? ` ${region.phrase}` : "";
  const location = region.location;
  if (kind === "hackathons") {
    const afterDate = new Date(now.getTime() - 120 * 86_400_000).toISOString().slice(0, 10);
    return [
      { query: `upcoming AI agents hackathon ${year} register${where}`, includeDomains: ["devpost.com", "mlh.io", "lu.ma"], afterDate, location },
      { query: `AI hackathon ${year}${where} students builders sponsors`, afterDate, location },
      { query: `university hackathon ${year}${where} sponsorship prospectus`, location },
    ];
  }
  return [
    { query: `university artificial intelligence student club sponsor us${where}`, location },
    { query: `computer science student society AI machine learning sponsorship packet${where}`, location },
  ];
}

/** Hosts that hold many unrelated organizers under one domain. */
const SHARED_HOSTS = /(^|\.)(lu\.ma|luma\.com|mlh\.io|eventbrite\.[a-z.]+|devpost\.com|linkedin\.com|instagram\.com|campuslabs\.com|presence\.io|github\.io)$/;

/** One lead per organizer: a club's sponsor page and its PDF share a key. */
export function leadKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    // Subdomain-per-event hosts like twilio.devpost.com are already unique.
    const subdomainEvent = /\.devpost\.com$/.test(host) && host !== "devpost.com";
    if (subdomainEvent) return host;
    if (SHARED_HOSTS.test(host) || /^students?\./.test(host)) {
      return `${host}/${u.pathname.split("/").filter(Boolean).slice(0, 2).join("/")}`.toLowerCase();
    }
    return host;
  } catch {
    return rawUrl;
  }
}

export function candidatesFrom(results: SearchResult[][], max: number): EventCandidate[] {
  const seen = new Set<string>();
  const out: EventCandidate[] = [];
  // Round-robin across queries so one query can't fill the list.
  for (let i = 0; out.length < max; i++) {
    let any = false;
    for (const list of results) {
      const r = list[i];
      if (!r) continue;
      any = true;
      if (!/^https?:\/\//.test(r.url)) continue;
      const key = leadKey(r.url);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ url: r.url, title: r.title, snippet: r.snippet, ...(r.date ? { date: r.date } : {}) });
      if (out.length >= max) break;
    }
    if (!any) break;
  }
  return out;
}

export type RawLead = {
  url?: string;
  is_target?: boolean | string;
  name?: string;
  kind?: string;
  organizer?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  location?: string | null;
  format?: string | null;
  audience?: string | null;
  sponsorship?: string | null;
  contact?: string | null;
  score?: number;
  reason?: string;
  match?: string;
  match_note?: string;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? plain(v.trim()) : null);

/** Keeps a model-reported contact only if it really is on the page. */
export function verifiedContact(contact: string | null | undefined, page: EventPage): string | null {
  if (!contact) return null;
  const c = contact.trim().replace(/^mailto:/i, "");
  const hay = `${page.text}\n${page.url}`.toLowerCase();
  if (c.includes("@")) return hay.includes(c.toLowerCase()) ? c : null;
  const bare = c.replace(/^https?:\/\//i, "").replace(/\/$/, "").toLowerCase();
  return bare && hay.includes(bare) ? c : null;
}

/**
 * Reads the model's "kind". Cheaper models sometimes echo a placeholder like
 * "hackathon or club"; then the search type decides.
 */
export function normalizeKind(raw: unknown, searched: EventKind): "hackathon" | "club" {
  const k = typeof raw === "string" ? raw.toLowerCase() : "";
  const club = k.includes("club") || k.includes("society");
  const hack = k.includes("hackathon");
  if (club && !hack) return "club";
  if (hack && !club) return "hackathon";
  return searched === "clubs" ? "club" : "hackathon";
}

/**
 * Turns model output into leads. Drops pages that aren't a hackathon or club,
 * hackathons that already ended, and any contact the page doesn't contain.
 */
export function cleanLeads(
  kind: EventKind,
  raw: RawLead[],
  pages: EventPage[],
  today = new Date().toISOString().slice(0, 10),
  withRequest = false,
): { leads: EventLead[]; skipped: EventSkipped[] } {
  const leads: EventLead[] = [];
  const skipped: EventSkipped[] = [];
  for (const page of pages) {
    const r = raw.find((x) => x.url === page.url) ?? raw.find((x) => x.url && leadKey(x.url) === leadKey(page.url));
    if (!r) {
      skipped.push({ url: page.url, title: page.title, why: "The model didn't return a result for this page." });
      continue;
    }
    const leadKind = normalizeKind(r.kind, kind);
    if (r.is_target === false || String(r.is_target).toLowerCase() === "false") {
      skipped.push({ url: page.url, title: page.title, why: str(r.reason) ?? "Not a hackathon or club page." });
      continue;
    }
    const start = typeof r.start_date === "string" && ISO_DATE.test(r.start_date) ? r.start_date : null;
    const end = typeof r.end_date === "string" && ISO_DATE.test(r.end_date) ? r.end_date : null;
    // Any hackathon that already ended is out, whichever mode found it.
    if (leadKind === "hackathon") {
      const last = end ?? start;
      if (last && last < today) {
        skipped.push({ url: page.url, title: str(r.name) ?? page.title, why: `Already ended (${last}).` });
        continue;
      }
    }
    const match = withRequest ? cleanMatch(r.match) : undefined;
    let score = Math.max(0, Math.min(100, Math.round(Number(r.score) || 0)));
    if (match === "no") score = Math.min(score, NO_MATCH_SCORE_CAP);
    leads.push({
      url: page.url,
      name: str(r.name) ?? page.title,
      kind: leadKind,
      organizer: str(r.organizer),
      startDate: start,
      endDate: end,
      location: str(r.location),
      format: str(r.format),
      audience: str(r.audience),
      sponsorship: str(r.sponsorship),
      contact: verifiedContact(r.contact, page),
      score,
      reason: str(r.reason) ?? "Not scored.",
      ...(match ? { match, matchNote: str(r.match_note) ?? "" } : {}),
    });
  }
  leads.sort((a, b) => b.score - a.score);
  return { leads, skipped };
}
