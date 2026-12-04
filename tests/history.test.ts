import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  archiveKey,
  buildHistory,
  cleanChanges,
  cleanCopy,
  isUsable,
  pickEvenly,
  pricingDiffs,
  pricingLines,
} from "../server/history";
import { chat } from "../server/openrouter";
import { memoryStore, setKv, kv } from "../server/store";
import { applyCheck, emptyRecord, toRow } from "../server/watch";
import { COMPETITORS } from "../shared/competitors";
import type { WatchRecord } from "../shared/types";
import watchHistory from "../netlify/functions/watch-history";

const apify = COMPETITORS.find((c) => c.id === "apify")!;

// Trimmed from real archived copies of apify.com/pricing.
const page = (scale: string, extra = "") => `The Wayback Machine - https://web.archive.org/web/20260912/https://apify.com/pricing
341 captures
# Flexible plan + pay as you go
## Free
$0
$5 to spend in Apify Store or on your own Actors
## Starter
$19
/ month + pay as you go
## Scale
${scale}
/ month + pay as you go
"Apify saved us weeks." Jane, CTO
## Frequently asked questions
What is a compute unit? It measures the memory and time your Actors use while they run.
Can I change plans later? Yes, you can upgrade or downgrade at any time from the billing page.
${extra}`;

beforeEach(() => {
  process.env.ACCESS_CODE = "c";
  process.env.TINYFISH_API_KEY = "tf";
  process.env.OPENROUTER_API_KEY = "or";
  setKv(memoryStore());
});
afterEach(() => {
  vi.unstubAllGlobals();
  setKv(null);
});

describe("picking and cleaning copies", () => {
  it("spreads picks evenly and keeps the first and last", () => {
    const days = Array.from({ length: 40 }, (_, i) => i);
    const picked = pickEvenly(days, 10);
    expect(picked).toHaveLength(10);
    expect(picked[0]).toBe(0);
    expect(picked.at(-1)).toBe(39);
    expect(pickEvenly([1, 2], 10)).toEqual([1, 2]);
  });

  it("strips the archive toolbar and rejects empty shells", () => {
    const text = cleanCopy(page("$199"));
    expect(text).not.toContain("Wayback Machine");
    expect(text).not.toContain("captures");
    expect(isUsable(text)).toBe(true);
    expect(isUsable('0:{"a":"$@1"} 1:{"state":"operational"}')).toBe(false);
  });
});

describe("pricingDiffs", () => {
  it("keeps price lines with the line above for context", () => {
    const lines = pricingLines(cleanCopy(page("$199")));
    expect(lines.map((l) => l.shown)).toContain("## Scale > $199");
    expect(lines.some((l) => l.shown.includes("Jane"))).toBe(false);
  });

  it("finds a real price change and ignores formatting-only changes", () => {
    const copies = [
      { day: "2026-09-12", text: cleanCopy(page("$199")) },
      { day: "2026-10-03", text: cleanCopy(page("**$199**")) },
      { day: "2026-11-01", text: cleanCopy(page("$249")) },
    ];
    const { diffs, used } = pricingDiffs(copies);
    expect(used).toEqual(["2026-09-12", "2026-10-03", "2026-11-01"]);
    expect(diffs).toEqual([
      { from: "2026-10-03", to: "2026-11-01", removed: ["## Scale > **$199**"], added: ["## Scale > $249"] },
    ]);
  });

  it("skips a partial capture instead of reporting plans removed and re-added", () => {
    const full = cleanCopy(page("$199"));
    const copies = [
      { day: "2026-09-12", text: full },
      { day: "2026-10-03", text: "# Flexible plan\n## Free\n$0" },
      { day: "2026-11-01", text: full },
    ];
    const { diffs, used } = pricingDiffs(copies);
    expect(used).toEqual(["2026-09-12", "2026-11-01"]);
    expect(diffs).toEqual([]);
  });
});

describe("cleanChanges", () => {
  it("keeps only real changes between days that were read, newest first", () => {
    const out = cleanChanges(
      [
        { from: "2026-09-12", to: "2026-10-03", summary: "Scale $199 to $249 — a month." },
        { from: "2026-10-03", to: "2026-11-01", summary: "Free tier $5 to $10." },
        { from: "2026-10-03", to: "2026-11-01", summary: "No pricing change." },
        { from: "2026-08-01", to: "2026-10-03", summary: "Invented date." },
        { from: "2026-11-01", to: "2026-10-03", summary: "Backwards." },
      ],
      ["2026-09-12", "2026-10-03", "2026-11-01"],
    );
    expect(out).toEqual([
      { from: "2026-10-03", to: "2026-11-01", summary: "Free tier $5 to $10." },
      { from: "2026-09-12", to: "2026-10-03", summary: "Scale $199 to $249, a month." },
    ]);
    expect(cleanChanges("nope", [])).toEqual([]);
  });
});

/** Fakes the Internet Archive index, TinyFetch and OpenRouter. */
function stubNetwork(copies: Record<string, string>, aiChanges: unknown[] = []) {
  const calls = { cdx: 0, fetch: 0, ai: 0, fetchedUrls: [] as string[] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://web.archive.org/cdx/")) {
        calls.cdx++;
        return new Response(JSON.stringify([["timestamp"], ...Object.keys(copies).map((t) => [t])]));
      }
      if (url.startsWith("https://api.fetch.tinyfish.ai")) {
        calls.fetch++;
        const { urls } = JSON.parse(String(init?.body)) as { urls: string[] };
        calls.fetchedUrls.push(...urls);
        return new Response(
          JSON.stringify({
            results: urls.map((u) => ({ url: u, title: "Pricing", text: copies[u.match(/\/web\/(\d{14})\//)![1]] })),
            errors: [],
          }),
        );
      }
      if (url.startsWith("https://openrouter.ai/")) {
        calls.ai++;
        return new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify({ changes: aiChanges }) } }], usage: { cost: 0.0003 } }),
        );
      }
      throw new Error(`unexpected ${url}`);
    }),
  );
  return calls;
}

describe("buildHistory", () => {
  const now = new Date("2026-12-03T12:00:00Z");

  it("reads archived copies, asks the AI only about pairs that differ, and caches", async () => {
    const calls = stubNetwork(
      {
        "20260912130833": page("$199"),
        "20261003080000": page("$199"),
        "20261101090000": page("$249"),
      },
      [{ from: "2026-10-03", to: "2026-11-01", summary: "Scale plan $199 to $249 a month." }],
    );
    const { history, cost } = await buildHistory(apify, null, { now });
    expect(calls.fetchedUrls[0]).toBe("https://web.archive.org/web/20260912130833/https://apify.com/pricing");
    expect(history.read).toEqual(["2026-09-12", "2026-10-03", "2026-11-01"]);
    expect(history.changes).toEqual([{ from: "2026-10-03", to: "2026-11-01", summary: "Scale plan $199 to $249 a month." }]);
    expect(cost).toBeCloseTo(0.0003);
    expect(calls).toMatchObject({ cdx: 1, fetch: 1, ai: 1 });

    // Within 12 hours the saved history is reused with no calls at all.
    const again = await buildHistory(apify, null, { now: new Date(now.getTime() + 3_600_000) });
    expect(again.cost).toBe(0);
    expect(calls).toMatchObject({ cdx: 1, fetch: 1, ai: 1 });

    // A refresh asks the archive again but never re-reads a copy it already has.
    await buildHistory(apify, null, { now, refresh: true });
    expect(calls).toMatchObject({ cdx: 2, fetch: 1 });
  });

  it("adds the monitor's current copy as today, and skips the AI when nothing differs", async () => {
    const calls = stubNetwork({ "20260912130833": page("$199"), "20261003080000": page("$199") });
    const { history, cost } = await buildHistory(apify, page("$199"), { now });
    expect(history.read).toEqual(["2026-09-12", "2026-10-03", "2026-12-03"]);
    expect(history.changes).toEqual([]);
    expect(cost).toBe(0);
    expect(calls.ai).toBe(0);
    expect(await kv().get(archiveKey("apify"))).toMatchObject({ competitorId: "apify" });
  });

  it("says so when the archive is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("busy", { status: 503 })));
    await expect(buildHistory(apify, null, { now })).rejects.toThrow("The Internet Archive did not answer");
  });
});

describe("watch-history function", () => {
  const post = (body: unknown) =>
    new Request("http://localhost/fn", {
      method: "POST",
      headers: { "content-type": "application/json", "x-access-code": "c" },
      body: JSON.stringify(body),
    });

  it("rejects unknown competitors and returns history with spend", async () => {
    expect((await watchHistory(post({ competitorId: "nope" }))).status).toBe(400);
    stubNetwork({ "20260912130833": page("$199"), "20261101090000": page("$249") }, [
      { from: "2026-09-12", to: "2026-11-01", summary: "Scale $199 to $249." },
    ]);
    const res = await watchHistory(post({ competitorId: "apify" }));
    const body = (await res.json()) as { history: { changes: unknown[] }; spend: { ai: number } };
    expect(body.history.changes).toHaveLength(1);
    expect(body.spend.ai).toBeCloseTo(0.0003);
  });
});

describe("change log since watching", () => {
  it("logs each pricing change, newest first, and leaves diffs out of the list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"relevant":true,"summary":"Scale $199 to $249.","action":"Update the post."}' } }],
            usage: { cost: 0.0001 },
          }),
        ),
      ),
    );
    let record: WatchRecord = { ...emptyRecord("apify"), monitorId: "m1" };
    record = (await applyCheck(apify, record, page("$199"))).record;
    expect(record.history).toEqual([]);
    record = (await applyCheck(apify, record, page("$249"))).record;
    record = (await applyCheck(apify, record, page("$249"))).record;
    expect(record.history).toHaveLength(1);
    const row = toRow(apify, record);
    expect(row.history[0]).toMatchObject({ summary: "Scale $199 to $249." });
    expect("diff" in row.history[0]).toBe(false);
    expect(toRow(apify, { ...record, history: undefined }).history).toEqual([]);
  });
});

describe("OpenRouter retry", () => {
  it("retries once after a dropped connection", async () => {
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        n++;
        if (n === 1) throw new TypeError("fetch failed", { cause: new Error("The session has been destroyed") });
        return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }], usage: { cost: 0 } }));
      }),
    );
    expect((await chat([{ role: "user", content: "hi" }])).text).toBe("ok");
    expect(n).toBe(2);
  });

  it("reports the real cause when the retry also fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed", { cause: new Error("getaddrinfo ENOTFOUND openrouter.ai") });
      }),
    );
    await expect(chat([{ role: "user", content: "hi" }])).rejects.toThrow("Could not reach OpenRouter. getaddrinfo ENOTFOUND");
  });
});
