import type { RequestMatch } from "../shared/types";
import { chat, extractJson } from "./openrouter";

/** The free-text "special request" box. */
export const MAX_REQUEST = 300;

export function cleanRequest(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim().slice(0, MAX_REQUEST);
  return text || null;
}

export function cleanMatch(raw: unknown): RequestMatch {
  return raw === "yes" || raw === "partly" || raw === "no" ? raw : "unknown";
}

/** A result the model says clearly misses the request can't rank as a strong fit. */
export const NO_MATCH_SCORE_CAP = 40;

/**
 * Turns a special request into up to two extra search queries, so search looks
 * for what was asked instead of only filtering afterward. Falls back to the raw
 * request if the model call fails, so a search never breaks because of this step.
 */
export async function requestQueries(
  target: string,
  context: string,
  request: string,
): Promise<{ queries: string[]; cost: number }> {
  try {
    const { text, cost } = await chat(
      [
        {
          role: "system",
          content: `Write 2 short web search queries, 3 to 9 words each, that would find ${target} matching both the context and the special request. Plain keywords only: no site: operators, no quotes, no years unless the request gives one. Return only JSON: {"queries":["...","..."]}`,
        },
        { role: "user", content: JSON.stringify({ context, special_request: request }) },
      ],
      { maxTokens: 150, temperature: 0.3 },
    );
    const queries = (extractJson<{ queries?: unknown[] }>(text).queries ?? [])
      .filter((q): q is string => typeof q === "string" && q.trim().length > 2)
      .map((q) => q.replace(/["]/g, "").trim().slice(0, 120))
      .slice(0, 2);
    if (queries.length) return { queries, cost };
  } catch {
    // Fall through to the raw request.
  }
  return { queries: [request.slice(0, 120)], cost: 0 };
}

export function requestRules(request: string | null, noun: string): string {
  if (!request) return "";
  return `

Special request from the growth team: "${request}"
Judge every ${noun} against it, using only the data given:
- match: "yes" if it clearly meets the request, "partly" if it meets some of it, "no" if it clearly does not, "unknown" if the data doesn't say.
- match_note: at most 12 words on why.
- Fold the request into the score. When match is "no", the score must be ${NO_MATCH_SCORE_CAP} or below.`;
}
