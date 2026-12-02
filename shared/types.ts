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

export type ScoredCreator = {
  candidate: Candidate;
  profile: Profile;
  score: number;
  reason: string;
};

export type Skipped = { candidate: Candidate; why: string; followers?: number | null };

export type WatchOutcome = "baseline" | "changed" | "unchanged" | "failed";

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
};

/** What the browser gets: the record without the stored page text. */
export type WatchRow = Omit<WatchRecord, "lastText"> & {
  name: string;
  url: string;
  posts: { title: string; url: string }[];
};
