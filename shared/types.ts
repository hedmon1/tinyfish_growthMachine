export type Platform = "tiktok" | "instagram";

export const PLATFORM_LABEL: Record<Platform, string> = {
  tiktok: "TikTok",
  instagram: "Instagram",
};

/** Money spent by one API call, in US dollars. */
export type Spend = { tinyfish: number; ai: number };

/** A creator found through search, before their profile is read. */
export type Candidate = {
  platform: Platform;
  handle: string;
  profileUrl: string;
  /** The post that surfaced this creator in search. */
  evidence: { title: string; snippet: string; url: string; date?: string };
};

export type Profile = {
  platform: Platform;
  handle: string;
  name: string | null;
  followers: number | null;
  bio: string;
  link: string | null;
  email: string | null;
  topics: string[];
};

export type ReadOutcome =
  | { candidate: Candidate; profile: Profile; cached: boolean }
  | { candidate: Candidate; failure: string };

/** How well a result meets the special request. Absent when no request was given. */
export type RequestMatch = "yes" | "partly" | "no" | "unknown";

export type ScoredCreator = {
  candidate: Candidate;
  profile: Profile;
  score: number;
  reason: string;
  match?: RequestMatch;
  matchNote?: string;
};

export type Skipped = { candidate: Candidate; why: string; followers?: number | null };

/** A hackathon or club page found through search, before it is read. */
export type EventCandidate = { url: string; title: string; snippet: string; date?: string };

export type EventPage = { url: string; title: string; text: string };

export type EventRead = { candidate: EventCandidate; page: EventPage } | { candidate: EventCandidate; failure: string };

export type EventLead = {
  url: string;
  name: string;
  kind: "hackathon" | "club";
  organizer: string | null;
  startDate: string | null;
  endDate: string | null;
  location: string | null;
  format: string | null;
  audience: string | null;
  /** What the page itself offers sponsors: tiers, prices, packet. */
  sponsorship: string | null;
  /** An email or URL copied from the page and checked to appear on it. */
  contact: string | null;
  score: number;
  reason: string;
  match?: RequestMatch;
  matchNote?: string;
};

export type EventSkipped = { url: string; title: string; why: string };

export type WatchOutcome ="baseline" | "changed" | "unchanged" | "failed";

export type WatchChange = {
  at: string;
  relevant: boolean | null;
  summary: string;
  action: string;
  diff: string;
};

export type WatchRecord = {
  competitorId: string;
  monitorId: string | null;
  lastText: string | null;
  lastCheckedAt: string | null;
  lastOutcome: WatchOutcome | null;
  lastChange: WatchChange | null;
  lastError: string | null;
  /** Every pricing change seen since watching started, newest first. */
  history?: WatchChange[];
};

/** A logged change without its diff, to keep the list small. */
export type WatchLogEntry = Omit<WatchChange, "diff">;

/** What the browser gets: the record without the stored page text. */
export type WatchRow = Omit<WatchRecord, "lastText" | "history"> & {
  history: WatchLogEntry[];
  name: string;
  url: string;
  posts: { title: string; url: string }[];
};

/** A pricing change found by comparing two Internet Archive copies. */
export type ArchiveChange = { from: string; to: string; summary: string };

export type ArchiveHistory = {
  competitorId: string;
  builtAt: string;
  /** Days (YYYY-MM-DD) of the archived copies that were read. */
  read: string[];
  changes: ArchiveChange[];
};
