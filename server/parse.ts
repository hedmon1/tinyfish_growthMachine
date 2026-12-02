import type { Candidate, Platform, Profile } from "../shared/types";
import type { FetchResult, SearchResult } from "./tinyfish";

const TIKTOK_HANDLE = /tiktok\.com\/@([A-Za-z0-9._]{2,24})(?=[/?#]|$)/i;
const IG_TITLE_HANDLE = /\(@([A-Za-z0-9._]{1,30})\)/;
const IG_URL_HANDLE = /instagram\.com\/([A-Za-z0-9._]{1,30})\/?(?=[?#]|$)/i;
const IG_RESERVED = new Set([
  "p", "reel", "reels", "explore", "stories", "tv", "accounts", "about", "developer",
  "legal", "direct", "web", "privacy", "help", "challenge",
]);
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const DOMAIN_LINE = /^(https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i;

export function profileUrl(platform: Platform, handle: string): string {
  return platform === "tiktok"
    ? `https://www.tiktok.com/@${handle}`
    : `https://www.instagram.com/${handle}/`;
}

/** Turns one search hit into a creator, or null when no handle can be found. */
export function candidateFromResult(platform: Platform, r: SearchResult): Candidate | null {
  let handle: string | undefined;
  if (platform === "tiktok") {
    handle = r.url.match(TIKTOK_HANDLE)?.[1];
  } else {
    handle = r.title.match(IG_TITLE_HANDLE)?.[1];
    if (!handle) {
      const fromUrl = r.url.match(IG_URL_HANDLE)?.[1];
      if (fromUrl && !IG_RESERVED.has(fromUrl.toLowerCase())) handle = fromUrl;
    }
  }
  if (!handle) return null;
  handle = handle.replace(/\.+$/, "");
  return {
    platform,
    handle,
    profileUrl: profileUrl(platform, handle),
    evidence: {
      title: r.title.replace(/\s*\|\s*TikTok\s*$/, "").replace(/\s*•\s*Instagram.*$/, "").trim(),
      snippet: r.snippet,
      url: r.url,
      ...(r.date ? { date: r.date } : {}),
    },
  };
}

/** "28K" → 28000, "1.2M" → 1200000, "2,045" → 2045. */
export function parseCount(raw: string): number | null {
  const m = raw.trim().replace(/,/g, "").match(/^(\d+(?:\.\d+)?)\s*([KMB])?$/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? "").toUpperCase() as "K" | "M" | "B"] ?? 1;
  return Math.round(parseFloat(m[1]) * mult);
}

function nameFromTitle(title: string | null | undefined): string | null {
  const name = title?.match(/^(.*?)\s*\(@/)?.[1]?.trim();
  return name || null;
}

function firstEmail(text: string): string | null {
  return text.match(EMAIL)?.[0] ?? null;
}

function cleanLink(line: string | undefined): string | null {
  if (!line) return null;
  const l = line.trim();
  return DOMAIN_LINE.test(l) ? l : null;
}

export type ParseFailure = { failure: string };

export function parseProfile(candidate: Candidate, r: FetchResult): Profile | ParseFailure {
  return candidate.platform === "tiktok" ? parseTikTok(candidate.handle, r) : parseInstagram(candidate.handle, r);
}

export function parseTikTok(handle: string, r: FetchResult): Profile | ParseFailure {
  const desc = r.description ?? "";
  const text = r.text ?? "";
  if (!desc.trim() && !text.trim()) return { failure: "The page came back empty." };
  if (/couldn't find this account|page not available/i.test(text)) return { failure: "Profile isn't available." };

  const rawFollowers =
    desc.match(/([\d.,]+[KMB]?)\s+Followers/i)?.[1] ?? text.match(/\*\*([\d.,]+[KMB]?)\*\*\s*Followers/i)?.[1];
  const followers = rawFollowers ? parseCount(rawFollowers) : null;
  if (followers === null) return { failure: "Couldn't find a follower count on the page." };

  let bio =
    desc.match(/Followers\.\s*([\s\S]*?)(?:\.?\s*Watch [^.]*?popular videos|\s*Join [\d.,]+[KMB]? followers|$)/i)?.[1] ?? "";
  bio = bio.trim();

  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const stats = lines.findIndex((l) => /Followers/i.test(l) && /Following/i.test(l));
  const stop = lines.findIndex((l) => /^Suggested accounts$/i.test(l));
  let link: string | null = null;
  if (stats !== -1) {
    const region = lines.slice(stats + 1, stop === -1 ? stats + 8 : stop);
    if (!bio) {
      const bioLine = region.find((l) => l.startsWith("## "));
      if (bioLine) bio = bioLine.replace(/^##\s*/, "");
    }
    link = region.map((l) => cleanLink(l)).find(Boolean) ?? null;
  }

  const topics = (desc.match(/for more (.+?) content\s*$/i)?.[1] ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  return {
    platform: "tiktok",
    handle,
    name: nameFromTitle(r.title),
    followers,
    bio,
    link,
    email: firstEmail(bio),
    topics,
  };
}

const IG_BIO_STOP = new Set(["...", "…", "more", "link icon", "posts", "reels", "tagged", "follow", "message"]);

export function parseInstagram(handle: string, r: FetchResult): Profile | ParseFailure {
  const desc = r.description ?? "";
  const text = r.text ?? "";
  const title = r.title ?? "";
  if (/profile isn't available/i.test(title) || /profile isn't available/i.test(text)) {
    return { failure: "Profile isn't available to logged-out visitors." };
  }
  if (!desc.trim() && !text.trim()) return { failure: "The page came back empty." };

  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const rawFollowers =
    desc.match(/([\d.,]+[KMB]?)\s+Followers/i)?.[1] ??
    lines[lines.findIndex((l) => l.toLowerCase() === "followers") - 1];
  const followers = rawFollowers ? parseCount(rawFollowers) : null;
  if (followers === null) return { failure: "Couldn't find a follower count on the page." };

  const followingAt = lines.findIndex((l) => l.toLowerCase() === "following");
  const bioLines: string[] = [];
  let link: string | null = null;
  if (followingAt !== -1) {
    // The line right after "following" is the display name; the bio follows it.
    for (let i = followingAt + 2; i < lines.length; i++) {
      if (IG_BIO_STOP.has(lines[i].toLowerCase())) break;
      bioLines.push(lines[i]);
    }
    const linkIcon = lines.findIndex((l) => l.toLowerCase() === "link icon");
    if (linkIcon !== -1) link = cleanLink(lines[linkIcon + 1]);
  }
  const bio = bioLines.join(" ").trim();

  return {
    platform: "instagram",
    handle,
    name: nameFromTitle(title),
    followers,
    bio,
    link,
    email: firstEmail(bio),
    topics: [],
  };
}
