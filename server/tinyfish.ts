import { HttpError, requireEnv } from "./http";

const SEARCH_URL = "https://api.search.tinyfish.ai";
const FETCH_URL = "https://api.fetch.tinyfish.ai";
const AGENT_BASE = "https://agent.tinyfish.ai";

/** TinyMonitor charges this per completed run, baseline included. Search and Fetch are free. */
export const MONITOR_RUN_USD = 0.005;

export type SearchResult = {
  position: number;
  site_name?: string;
  title: string;
  snippet: string;
  url: string;
  date?: string;
};

export type FetchResult = {
  url: string;
  final_url?: string;
  title?: string | null;
  description?: string | null;
  text?: string | null;
};

export type FetchError = { url: string; error: string };

export type MonitorRun = {
  id?: string;
  is_baseline?: boolean;
  outcome?: string;
  diff?: string | null;
  results?: FetchResult[];
  errors?: FetchError[];
};

export type Monitor = { id: string; name?: string | null; status?: string; config?: { url?: string } };

async function call<T>(label: string, url: string, init: RequestInit & { timeoutMs: number }): Promise<T> {
  const { timeoutMs, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      headers: {
        "X-API-Key": requireEnv("TINYFISH_API_KEY"),
        ...(rest.body ? { "Content-Type": "application/json" } : {}),
        ...rest.headers,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new HttpError(504, timedOut ? `${label} took too long. Try again.` : `${label} could not be reached.`);
  }
  if (!res.ok) {
    const raw = await res.text().catch(() => "");
    let code = "";
    let message = "";
    try {
      const parsed = JSON.parse(raw) as { error?: { code?: string; message?: string } };
      code = parsed.error?.code ?? "";
      message = parsed.error?.message ?? "";
    } catch {
      message = raw.slice(0, 200);
    }
    if (res.status === 401 || code === "MISSING_API_KEY" || code === "INVALID_API_KEY") {
      throw new HttpError(502, `TinyFish rejected the API key (${label}). Check TINYFISH_API_KEY.`);
    }
    if (res.status === 403 && label.startsWith("TinyMonitor")) {
      throw new HttpError(502, "This TinyFish key can't manage Monitors. Use a personal API key, not a team key.");
    }
    if (res.status === 402 || code === "INSUFFICIENT_CREDITS" || code === "FREE_ALLOWANCE_EXHAUSTED") {
      throw new HttpError(502, `TinyFish says the wallet or free allowance is used up (${label}). Top up at agent.tinyfish.ai.`);
    }
    if (res.status === 429 || code === "RATE_LIMIT_EXCEEDED" || code === "DAILY_LIMIT_EXCEEDED") {
      throw new HttpError(429, `TinyFish rate limit hit (${label}). Wait a minute and try again.`);
    }
    throw new HttpError(502, `${label} failed (${code || res.status}). ${message}`.trim());
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function search(params: {
  query: string;
  includeDomains?: string[];
  afterDate?: string;
  purpose?: string;
  location?: string;
}): Promise<SearchResult[]> {
  const qs = new URLSearchParams({ query: params.query, location: params.location ?? "US", language: "en" });
  if (params.includeDomains?.length) qs.set("include_domains", params.includeDomains.join(","));
  if (params.afterDate) qs.set("after_date", params.afterDate);
  if (params.purpose) qs.set("purpose", params.purpose);
  const data = await call<{ results?: SearchResult[] }>("TinySearch", `${SEARCH_URL}?${qs}`, {
    method: "GET",
    timeoutMs: 15_000,
  });
  return data.results ?? [];
}

export async function fetchPages(
  urls: string[],
  opts: { perUrlTimeoutMs?: number; timeoutMs?: number; purpose?: string } = {},
): Promise<{ results: FetchResult[]; errors: FetchError[] }> {
  const data = await call<{ results?: FetchResult[]; errors?: FetchError[] }>("TinyFetch", FETCH_URL, {
    method: "POST",
    body: JSON.stringify({
      urls,
      format: "markdown",
      per_url_timeout_ms: opts.perUrlTimeoutMs ?? 40_000,
      ...(opts.purpose ? { purpose: opts.purpose } : {}),
    }),
    timeoutMs: opts.timeoutMs ?? 50_000,
  });
  return { results: data.results ?? [], errors: data.errors ?? [] };
}

export async function listMonitors(): Promise<Monitor[]> {
  const data = await call<{ monitors?: Monitor[] }>("TinyMonitor list", `${AGENT_BASE}/v1/monitors`, {
    method: "GET",
    timeoutMs: 15_000,
  });
  return data.monitors ?? [];
}

export async function createMonitor(body: {
  name: string;
  url: string;
  cron: string;
  purpose: string;
  webhookUrl?: string;
}): Promise<{ monitor: Monitor; run?: MonitorRun }> {
  return call("TinyMonitor create", `${AGENT_BASE}/v1/monitors`, {
    method: "POST",
    body: JSON.stringify({
      type: "fetch",
      name: body.name,
      config: { url: body.url, format: "markdown" },
      schedule_cron: body.cron,
      purpose: body.purpose,
      ...(body.webhookUrl ? { webhook_url: body.webhookUrl } : {}),
    }),
    timeoutMs: 50_000,
  });
}

export async function runMonitor(id: string): Promise<MonitorRun> {
  const data = await call<{ run?: MonitorRun }>(
    "TinyMonitor run",
    `${AGENT_BASE}/v1/monitors/${encodeURIComponent(id)}/runs`,
    { method: "POST", timeoutMs: 50_000 },
  );
  return data.run ?? {};
}

export async function deleteMonitor(id: string): Promise<void> {
  try {
    await call("TinyMonitor delete", `${AGENT_BASE}/v1/monitors/${encodeURIComponent(id)}`, {
      method: "DELETE",
      timeoutMs: 15_000,
    });
  } catch (err) {
    // Already gone is fine.
    if (err instanceof HttpError && (err.message.includes("(404)") || err.message.includes("NOT_FOUND"))) return;
    throw err;
  }
}
