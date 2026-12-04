import { createTwoFilesPatch } from "diff";
import { COMPETITORS, type Competitor } from "../shared/competitors";
import type { WatchOutcome, WatchRecord, WatchRow } from "../shared/types";
import { chat, extractJson, plain } from "./openrouter";
import { judgeMessages } from "./prompts";
import { kv } from "./store";

const MAX_DIFF_CHARS = 6000;
export const MAX_HISTORY = 30;

export const recordKey = (competitorId: string) => `watch:${competitorId}`;

export function emptyRecord(competitorId: string): WatchRecord {
  return {
    competitorId,
    monitorId: null,
    lastText: null,
    lastCheckedAt: null,
    lastOutcome: null,
    lastChange: null,
    lastError: null,
    history: [],
  };
}

export async function loadRecord(competitorId: string): Promise<WatchRecord> {
  return (await kv().get<WatchRecord>(recordKey(competitorId))) ?? emptyRecord(competitorId);
}

export async function saveRecord(record: WatchRecord): Promise<void> {
  await kv().set(recordKey(record.competitorId), record);
}

export async function loadAll(): Promise<{ competitor: Competitor; record: WatchRecord }[]> {
  return Promise.all(COMPETITORS.map(async (competitor) => ({ competitor, record: await loadRecord(competitor.id) })));
}

export function toRow(competitor: Competitor, record: WatchRecord): WatchRow {
  const { lastText: _omit, history = [], ...rest } = record;
  return {
    ...rest,
    history: history.map(({ diff: _diff, ...entry }) => entry),
    name: competitor.name,
    url: competitor.url,
    posts: competitor.posts,
  };
}

/** Collapses whitespace so reflowed text doesn't count as a change. */
export function normalize(text: string): string {
  return text
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

export function makeDiff(before: string, after: string): string {
  const patch = createTwoFilesPatch("before", "after", before, after, "", "", { context: 1 });
  // Drop the file header; keep hunks only.
  const body = patch.split("\n").slice(4).join("\n").trim();
  return body.length > MAX_DIFF_CHARS ? `${body.slice(0, MAX_DIFF_CHARS)}\n[diff cut short]` : body;
}

export async function judge(
  competitor: Competitor,
  diff: string,
  tinyfishSummary: string | null,
): Promise<{ relevant: boolean | null; summary: string; action: string; cost: number }> {
  const { text, cost } = await chat(judgeMessages(competitor, diff, tinyfishSummary), { maxTokens: 400 });
  const out = extractJson<{ relevant?: boolean; summary?: string; action?: string }>(text);
  return {
    relevant: typeof out.relevant === "boolean" ? out.relevant : null,
    summary: plain(out.summary ?? tinyfishSummary ?? "The page changed."),
    action: plain(out.action ?? "Review the change."),
    cost,
  };
}

/**
 * Folds one fresh copy of a competitor's page into its record. Returns the AI
 * cost. `hint` carries TinyMonitor's own diff and judgment when a webhook has them.
 */
export async function applyCheck(
  competitor: Competitor,
  record: WatchRecord,
  pageText: string | null,
  hint: { diff?: string | null; summary?: string | null; relevant?: boolean | null; error?: string | null } = {},
): Promise<{ record: WatchRecord; cost: number }> {
  const now = new Date().toISOString();
  if (pageText === null || hint.error) {
    return {
      record: { ...record, lastCheckedAt: now, lastOutcome: "failed", lastError: hint.error ?? "TinyMonitor returned no page text." },
      cost: 0,
    };
  }
  const next = normalize(pageText);
  let outcome: WatchOutcome;
  let cost = 0;
  let lastChange = record.lastChange;

  if (record.lastText === null) {
    outcome = "baseline";
  } else if (record.lastText === next) {
    outcome = "unchanged";
  } else {
    outcome = "changed";
    const diff = hint.diff?.trim() ? hint.diff.slice(0, MAX_DIFF_CHARS) : makeDiff(record.lastText, next);
    if (hint.relevant === false) {
      lastChange = { at: now, relevant: false, summary: "Small page change, not pricing related.", action: "No action needed.", diff };
    } else {
      const j = await judge(competitor, diff, hint.summary ?? null);
      cost = j.cost;
      lastChange = { at: now, relevant: j.relevant, summary: j.summary, action: j.action, diff };
    }
  }

  let history = record.history ?? [];
  if (outcome === "changed" && lastChange && lastChange.relevant !== false) {
    history = [lastChange, ...history].slice(0, MAX_HISTORY);
  }

  return {
    record: { ...record, lastText: next, lastCheckedAt: now, lastOutcome: outcome, lastChange, lastError: null, history },
    cost,
  };
}
