import type { Competitor } from "../shared/competitors";
import type { ArchiveChange, ArchiveHistory } from "../shared/types";
import { HttpError } from "./http";
import { chat, extractJson, plain } from "./openrouter";
import { historyMessages } from "./prompts";
import { kv } from "./store";
import { fetchPages } from "./tinyfish";

/** How far back the archive history looks. */
export const HISTORY_DAYS = 90;
/** TinyFetch reads at most 10 URLs per call. */
export const MAX_COPIES = 10;
/** A built history is reused for this long before the archive is asked again. */
const CACHE_MS = 12 * 60 * 60 * 1000;
const MAX_COPY_CHARS = 30_000;

export const archiveKey = (competitorId: string) => `archive:${competitorId}`;
/** Archived copies never change, so each one is read once and kept. */
export const copyKey = (competitorId: string, timestamp: string) => `archive-copy:${competitorId}:${timestamp}`;

export type Snapshot = { timestamp: string; day: string };
export type Copy = { day: string; text: string };

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const dayOf = (timestamp: string) => `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`;
export const archiveUrl = (timestamp: string, url: string) => `https://web.archive.org/web/${timestamp}/${url}`;

/** One archived copy per day over the last HISTORY_DAYS, oldest first. */
export async function listSnapshots(url: string, now = new Date()): Promise<Snapshot[]> {
  const from = ymd(new Date(now.getTime() - HISTORY_DAYS * 86_400_000)).replaceAll("-", "");
  const q = new URLSearchParams({
    url,
    from,
    output: "json",
    fl: "timestamp",
    filter: "statuscode:200",
    collapse: "timestamp:8",
  });
  let rows: string[][];
  try {
    const res = await fetch(`https://web.archive.org/cdx/search/cdx?${q}`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(String(res.status));
    const text = await res.text();
    rows = text.trim() ? (JSON.parse(text) as string[][]) : [];
  } catch {
    throw new HttpError(502, "The Internet Archive did not answer. Try again in a minute.");
  }
  return rows
    .slice(1)
    .map(([timestamp]) => timestamp)
    .filter((t) => /^\d{14}$/.test(t ?? ""))
    .map((timestamp) => ({ timestamp, day: dayOf(timestamp) }));
}

/** Up to n items spread evenly, always keeping the first and the last. */
export function pickEvenly<T>(items: T[], n: number): T[] {
  if (items.length <= n) return items;
  const idx = new Set<number>();
  for (let i = 0; i < n; i++) idx.add(Math.round((i * (items.length - 1)) / (n - 1)));
  return [...idx].sort((a, b) => a - b).map((i) => items[i]);
}

/** Strips the archive's own toolbar text and caps length. */
export function cleanCopy(text: string): string {
  return text
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l && !/Wayback Machine|About this capture|^\d[\d,]* captures|^TIMESTAMPS$|^\|? ?(success|fail) \|/i.test(l))
    .join("\n")
    .slice(0, MAX_COPY_CHARS);
}

/** Some captures come back as an empty shell. Those can't be compared. */
export function isUsable(text: string): boolean {
  return text.length >= 300 && /[$€£]\s?\d|\bfree\b/i.test(text);
}

async function readCopies(competitor: Competitor, picks: Snapshot[]): Promise<{ copies: Copy[]; failed: number }> {
  const store = kv();
  const cached = await Promise.all(picks.map((p) => store.get<{ text: string }>(copyKey(competitor.id, p.timestamp))));
  const missing = picks.filter((_, i) => !cached[i]);
  const fresh = new Map<string, string>();

  if (missing.length > 0) {
    const { results } = await fetchPages(
      missing.map((p) => archiveUrl(p.timestamp, competitor.url)),
      { perUrlTimeoutMs: 25_000, timeoutMs: 32_000, purpose: `Old copies of ${competitor.name}'s pricing page` },
    );
    for (const p of missing) {
      const hit = results.find((r) => r.url.includes(`/web/${p.timestamp}`));
      const text = hit ? cleanCopy(hit.text ?? "") : "";
      if (isUsable(text)) {
        fresh.set(p.timestamp, text);
        await store.set(copyKey(competitor.id, p.timestamp), { text });
      }
    }
  }

  const copies: Copy[] = [];
  picks.forEach((p, i) => {
    const text = cached[i]?.text ?? fresh.get(p.timestamp);
    if (text) copies.push({ day: p.day, text });
  });
  // Two captures on one day add nothing; keep the later one.
  const byDay = new Map(copies.map((c) => [c.day, c]));
  return { copies: [...byDay.values()], failed: picks.length - copies.length };
}

const PRICING_LINE =
  /[$€£]\s?\d|\b\d[\d,.]*\s?[km]?\s?(credits?|requests?|pages?|searches|calls|results|hours?|hrs?|sessions?|browsers?|concurren\w*|compute units?|gb|seats?|users?|qps|tokens?)\b|\/\s?(mo|month|yr|year|hr|hour|1k)\b|\bfree\b/i;

/** Lowercase, no markdown symbols, single spaces: formatting alone is never a change. */
const normLine = (l: string) => l.toLowerCase().replace(/[#*_`|>]/g, " ").replace(/\s+/g, " ").trim();

/** The lines that carry prices, limits or credits, each with the line above it for context. */
export function pricingLines(text: string): { key: string; shown: string }[] {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const out: { key: string; shown: string }[] = [];
  const seen = new Set<string>();
  lines.forEach((line, i) => {
    if (!PRICING_LINE.test(line)) return;
    const key = normLine(line);
    if (!key || seen.has(key)) return;
    seen.add(key);
    const above = lines[i - 1] && !PRICING_LINE.test(lines[i - 1]) ? `${lines[i - 1].slice(0, 80)} > ` : "";
    out.push({ key, shown: `${above}${line}`.slice(0, 300) });
  });
  return out;
}

export type PricingDiff = { from: string; to: string; removed: string[]; added: string[] };

/**
 * Compares consecutive copies on their pricing lines only. Copies with far
 * fewer pricing lines than usual are partial captures and are skipped.
 */
export function pricingDiffs(copies: Copy[]): { diffs: PricingDiff[]; used: string[] } {
  const parsed = [...copies]
    .sort((a, b) => (a.day < b.day ? -1 : 1))
    .map((c) => ({ day: c.day, lines: pricingLines(c.text) }));
  const counts = parsed.map((p) => p.lines.length).sort((a, b) => a - b);
  const median = counts[Math.floor(counts.length / 2)] ?? 0;
  const good = parsed.filter((p) => p.lines.length >= 3 && p.lines.length >= median * 0.5);

  const diffs: PricingDiff[] = [];
  for (let i = 1; i < good.length; i++) {
    const before = good[i - 1];
    const after = good[i];
    const beforeKeys = new Set(before.lines.map((l) => l.key));
    const afterKeys = new Set(after.lines.map((l) => l.key));
    const removed = before.lines.filter((l) => !afterKeys.has(l.key)).map((l) => l.shown);
    const added = after.lines.filter((l) => !beforeKeys.has(l.key)).map((l) => l.shown);
    if (removed.length || added.length) {
      diffs.push({ from: before.day, to: after.day, removed: removed.slice(0, 30), added: added.slice(0, 30) });
    }
  }
  return { diffs, used: good.map((g) => g.day) };
}

/** Keeps only changes between days that were actually read, newest first. */
export function cleanChanges(raw: unknown, days: string[]): ArchiveChange[] {
  if (!Array.isArray(raw)) return [];
  const known = new Set(days);
  const out: ArchiveChange[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const from = String(r?.from ?? "");
    const to = String(r?.to ?? "");
    const summary = typeof r?.summary === "string" ? plain(r.summary.trim()).slice(0, 200) : "";
    if (!known.has(from) || !known.has(to) || from >= to || !summary) continue;
    if (/^(no|nothing)\b.*\bchang/i.test(summary)) continue;
    out.push({ from, to, summary });
  }
  return out.sort((a, b) => (a.to < b.to ? 1 : a.to > b.to ? -1 : 0));
}

/**
 * Pricing changes over the last HISTORY_DAYS, found by reading Internet
 * Archive copies of the page with TinyFetch and comparing them in order.
 * `today` is the monitor's latest copy, when there is one, so the history
 * runs up to now.
 */
export async function buildHistory(
  competitor: Competitor,
  today: string | null,
  opts: { refresh?: boolean; now?: Date } = {},
): Promise<{ history: ArchiveHistory; cost: number }> {
  const now = opts.now ?? new Date();
  const store = kv();
  const cached = await store.get<ArchiveHistory>(archiveKey(competitor.id));
  if (cached && !opts.refresh && now.getTime() - Date.parse(cached.builtAt) < CACHE_MS) {
    return { history: cached, cost: 0 };
  }

  const snapshots = await listSnapshots(competitor.url, now);
  const picks = pickEvenly(snapshots, today ? MAX_COPIES - 1 : MAX_COPIES);
  const copies: Copy[] = picks.length > 0 ? (await readCopies(competitor, picks)).copies : [];

  const todayDay = ymd(now);
  const todayText = today ? cleanCopy(today) : "";
  if (isUsable(todayText) && !copies.some((c) => c.day === todayDay)) copies.push({ day: todayDay, text: todayText });

  const { diffs, used } = pricingDiffs(copies);
  let changes: ArchiveChange[] = [];
  let cost = 0;
  // Nothing differs: no AI call, no cost.
  if (diffs.length > 0) {
    const res = await chat(historyMessages(competitor, diffs), { maxTokens: 1200, timeoutMs: 25_000 });
    cost = res.cost;
    changes = cleanChanges(extractJson<{ changes?: unknown }>(res.text).changes, used);
  }

  const history: ArchiveHistory = {
    competitorId: competitor.id,
    builtAt: now.toISOString(),
    read: used,
    changes,
  };
  await store.set(archiveKey(competitor.id), history);
  return { history, cost };
}
