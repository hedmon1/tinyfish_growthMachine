import { HttpError, requireEnv } from "./http";

/**
 * Pinned snapshot, so behavior doesn't shift under the app. About $0.02 per million
 * input tokens and $0.20 per million output on OpenRouter (Dec 2026), roughly 1/50th
 * of a frontier model. Override with OPENROUTER_MODEL.
 */
export const DEFAULT_MODEL = "deepseek/deepseek-v4.1-flash-1017";

type Message = { role: "system" | "user"; content: string };

export async function chat(
  messages: Message[],
  opts: { maxTokens?: number; temperature?: number; timeoutMs?: number } = {},
): Promise<{ text: string; cost: number }> {
  const send = () =>
    fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${requireEnv("OPENROUTER_API_KEY")}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.URL || "http://localhost:5173",
        "X-Title": "TinyFish Growth Kit",
      },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
        messages,
        max_tokens: opts.maxTokens ?? 1500,
        temperature: opts.temperature ?? 0.2,
        // Short extraction and writing tasks: thinking only adds cost and time
        // against Netlify's 60s limit, and can eat the max_tokens budget.
        reasoning: { enabled: false },
        usage: { include: true },
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
    });
  const isTimeout = (err: unknown) => err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
  let res: Response;
  try {
    try {
      res = await send();
    } catch (err) {
      // A dropped connection (not a timeout) is usually a stale pooled
      // connection. One fresh attempt clears it.
      if (isTimeout(err)) throw err;
      res = await send();
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (isTimeout(err)) {
      throw new HttpError(504, "OpenRouter did not answer in time. Try again.");
    }
    const cause = err instanceof Error ? ((err.cause as Error | undefined)?.message ?? err.message) : "";
    throw new HttpError(502, `Could not reach OpenRouter. ${cause}`.trim());
  }
  if (res.status === 401) throw new HttpError(502, "OpenRouter rejected the API key. Check OPENROUTER_API_KEY.");
  if (res.status === 402) throw new HttpError(502, "OpenRouter says the account is out of credits.");
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new HttpError(502, `OpenRouter failed with status ${res.status}. ${text.slice(0, 200)}`.trim());
  }
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { cost?: number };
  };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text) throw new HttpError(502, "OpenRouter returned an empty answer.");
  return { text, cost: data.usage?.cost ?? 0 };
}

/** Pulls the first JSON object or array out of a model answer, ignoring code fences and chatter. */
export function extractJson<T>(text: string): T {
  const cleaned = text.replace(/```(?:json)?/gi, "");
  const start = cleaned.search(/[[{]/);
  if (start === -1) throw new HttpError(502, "The model did not return JSON.");
  const open = cleaned[start];
  const close = open === "{" ? "}" : "]";
  const end = cleaned.lastIndexOf(close);
  if (end <= start) throw new HttpError(502, "The model returned broken JSON.");
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as T;
  } catch {
    throw new HttpError(502, "The model returned broken JSON.");
  }
}

/** House style: no em or spaced en dashes in anything the user reads. */
export function plain(text: string): string {
  return text
    .replace(/\s*—\s*/g, ", ")
    .replace(/\s+–\s+/g, ", ")
    .replace(/,\s*,/g, ",")
    .trim();
}
