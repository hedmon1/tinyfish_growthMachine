import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStore, setKv } from "../server/store";
import { recordKey } from "../server/watch";
import { kv } from "../server/store";
import * as f from "./fixtures/pages";
import creatorsSearch from "../netlify/functions/creators-search";
import creatorsRead from "../netlify/functions/creators-read";
import creatorsScore from "../netlify/functions/creators-score";
import watchRun from "../netlify/functions/watch-run";
import watchWebhook from "../netlify/functions/watch-webhook";
import authCheck from "../netlify/functions/auth-check";
import type { WatchRecord } from "../shared/types";

const CODE = "test-code";

function post(body: unknown, code: string | null = CODE, url = "http://localhost/fn"): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(code === null ? {} : { "x-access-code": code }) },
    body: JSON.stringify(body),
  });
}

type Route = (url: string, init?: RequestInit) => unknown;
let fetchMock: ReturnType<typeof vi.fn>;
let modelAnswer = "";

function routeFetch(extra: Route = () => undefined) {
  fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const custom = extra(url, init);
    if (custom !== undefined) return new Response(JSON.stringify(custom), { status: 200 });
    if (url.startsWith("https://openrouter.ai/")) {
      return new Response(
        JSON.stringify({ choices: [{ message: { content: modelAnswer } }], usage: { cost: 0.0021 } }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ error: `unmocked ${url}` }), { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
}

beforeEach(() => {
  process.env.ACCESS_CODE = CODE;
  process.env.TINYFISH_API_KEY = "tf-test";
  process.env.OPENROUTER_API_KEY = "or-test";
  process.env.WEBHOOK_TOKEN = "hook-token";
  setKv(memoryStore());
  modelAnswer = "";
});

afterEach(() => {
  vi.unstubAllGlobals();
  setKv(null);
});

describe("access gate", () => {
  it("rejects a missing or wrong code with 401", async () => {
    routeFetch();
    expect((await authCheck(post({}, null))).status).toBe(401);
    expect((await authCheck(post({}, "nope"))).status).toBe(401);
    expect((await authCheck(post({}))).status).toBe(200);
    expect((await creatorsSearch(post({ niche: "agents", platforms: ["tiktok"] }, null))).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed when ACCESS_CODE is not configured", async () => {
    routeFetch();
    delete process.env.ACCESS_CODE;
    const res = await authCheck(post({}, ""));
    expect(res.status).toBe(500);
  });
});

describe("creators-search", () => {
  it("dedupes handles case-insensitively, skips non-creators, and interleaves platforms", async () => {
    routeFetch((url) => {
      if (url.startsWith("https://api.search.tinyfish.ai")) {
        const q = new URL(url).searchParams;
        expect(q.get("after_date")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        return { results: q.get("include_domains") === "tiktok.com" ? f.tiktokSearch : f.instagramSearch };
      }
    });
    const res = await creatorsSearch(post({ niche: "agents", platforms: ["tiktok", "instagram"] }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { candidates: { platform: string; handle: string }[] };
    expect(body.candidates.map((c) => `${c.platform}:${c.handle}`)).toEqual([
      "tiktok:kevinfremon",
      "instagram:bennett.spooner",
      "tiktok:mindfuelbyali",
      "instagram:gremacodes",
    ]);
    // 2 queries per platform.
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("turns TinyFish error bodies into plain messages", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ error: { code: "INVALID_API_KEY", message: "bad key" } }), { status: 401 }),
      ),
    );
    const res = await creatorsSearch(post({ niche: "agents", platforms: ["tiktok"] }));
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toBe(
      "TinyFish rejected the API key (TinySearch). Check TINYFISH_API_KEY.",
    );
  });

  it("rejects an unknown niche", async () => {
    routeFetch();
    expect((await creatorsSearch(post({ niche: "crypto", platforms: ["tiktok"] }))).status).toBe(400);
  });
});

describe("creators-read", () => {
  it("parses profiles, reports failures, and serves the second read from cache", async () => {
    let fetchCalls = 0;
    routeFetch((url, init) => {
      if (url === "https://api.fetch.tinyfish.ai") {
        fetchCalls++;
        const urls = JSON.parse(String(init?.body)).urls as string[];
        return {
          results: [f.tiktokKevin, f.instagramUnavailable].filter((r) => urls.includes(r.url)),
          errors: [],
        };
      }
    });
    const candidates = [
      { platform: "tiktok", handle: "kevinfremon", profileUrl: f.tiktokKevin.url, evidence: { title: "t", snippet: "s", url: "u" } },
      { platform: "instagram", handle: "tharanivadde", profileUrl: f.instagramUnavailable.url, evidence: { title: "t", snippet: "s", url: "u" } },
    ];
    const first = (await (await creatorsRead(post({ candidates }))).json()) as { outcomes: Record<string, unknown>[] };
    expect(first.outcomes[0]).toMatchObject({ cached: false, profile: { followers: 28_000 } });
    expect(first.outcomes[1]).toMatchObject({ failure: "Profile isn't available to logged-out visitors." });
    expect(fetchCalls).toBe(2); // first pass + one retry for the failure

    const second = (await (await creatorsRead(post({ candidates: [candidates[0]] }))).json()) as {
      outcomes: Record<string, unknown>[];
    };
    expect(second.outcomes[0]).toMatchObject({ cached: true });
    expect(fetchCalls).toBe(2);
  });

  it("refuses URLs that are not TikTok or Instagram profiles", async () => {
    routeFetch();
    const bad = [{ platform: "tiktok", handle: "x", profileUrl: "https://evil.example/x", evidence: { title: "", snippet: "", url: "" } }];
    expect((await creatorsRead(post({ candidates: bad }))).status).toBe(400);
  });
});

describe("creators-score", () => {
  it("drops accounts outside 200 to 100k before asking the model, and sorts by score", async () => {
    routeFetch();
    modelAnswer = JSON.stringify({
      results: [
        { key: "tiktok:kevinfremon", score: 64, reason: "Posts Claude Code agent builds — weekly." },
        { key: "instagram:gremacodes", score: 88, reason: "Student developer already running a campus ambassador role." },
      ],
    });
    const mk = (platform: string, handle: string, followers: number) => ({
      candidate: { platform, handle, profileUrl: `https://x/${handle}`, evidence: { title: "t", snippet: "s", url: "u" } },
      profile: { platform, handle, name: null, followers, bio: "", link: null, email: null, topics: [] },
    });
    const res = await creatorsScore(
      post({
        niche: "agents",
        items: [mk("tiktok", "kevinfremon", 28_000), mk("instagram", "gremacodes", 247), mk("tiktok", "aniksingal", 250_000), mk("instagram", "tiny", 150)],
      }),
    );
    const body = (await res.json()) as {
      scored: { profile: { handle: string }; score: number; reason: string }[];
      skipped: { candidate: { handle: string }; why: string }[];
      spend: { ai: number };
    };
    expect(body.scored.map((s) => [s.profile.handle, s.score])).toEqual([
      ["gremacodes", 88],
      ["kevinfremon", 64],
    ]);
    expect(body.scored[1].reason).toBe("Posts Claude Code agent builds, weekly.");
    expect(body.skipped.map((s) => [s.candidate.handle, s.why])).toEqual([
      ["aniksingal", "Over 100k followers."],
      ["tiny", "Under 200 followers."],
    ]);
    expect(body.spend.ai).toBeCloseTo(0.0021);
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(sent.messages[1].content).not.toContain("aniksingal");
  });
});

describe("competitor watch", () => {
  async function seed(lastText: string | null) {
    const record: WatchRecord = {
      competitorId: "firecrawl",
      monitorId: "mon-1",
      lastText,
      lastCheckedAt: null,
      lastOutcome: lastText === null ? null : "baseline",
      lastChange: null,
      lastError: null,
    };
    await kv().set(recordKey("firecrawl"), record);
  }

  it("Check now marks a price change and names what to do", async () => {
    await seed("# Pricing\nHobby: $16/month");
    modelAnswer = JSON.stringify({
      relevant: true,
      summary: "Hobby plan went from $16 to $19 per month.",
      action: "Update the TinyFish vs Firecrawl post pricing table.",
    });
    routeFetch((url) => {
      if (url === "https://agent.tinyfish.ai/v1/monitors/mon-1/runs") {
        return { run: { results: [{ url: "x", text: "# Pricing\n\nHobby:   $19/month" }] } };
      }
    });
    const res = await watchRun(post({}));
    const body = (await res.json()) as { rows: { competitorId: string; lastOutcome: string; lastChange: { diff: string; action: string } }[]; spend: { tinyfish: number } };
    const row = body.rows.find((r) => r.competitorId === "firecrawl")!;
    expect(row.lastOutcome).toBe("changed");
    expect(row.lastChange.diff).toContain("-Hobby: $16/month");
    expect(row.lastChange.diff).toContain("+Hobby: $19/month");
    expect(row.lastChange.action).toContain("TinyFish vs Firecrawl");
    expect(body.spend.tinyfish).toBeCloseTo(0.005);
    expect(JSON.stringify(row)).not.toContain("lastText");
  });

  it("treats whitespace-only differences as no change", async () => {
    await seed("# Pricing\nHobby: $16/month");
    routeFetch((url) => {
      if (url.endsWith("/runs")) return { run: { results: [{ url: "x", text: "# Pricing\n\n  Hobby:  $16/month  " }] } };
    });
    const body = (await (await watchRun(post({}))).json()) as { rows: { competitorId: string; lastOutcome: string }[] };
    expect(body.rows.find((r) => r.competitorId === "firecrawl")!.lastOutcome).toBe("unchanged");
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("openrouter"))).toBe(false);
  });

  it("webhook rejects a wrong token", async () => {
    routeFetch();
    const res = await watchWebhook(post({ fetch_monitor_id: "mon-1" }, null, "http://localhost/fn?token=wrong"));
    expect(res.status).toBe(401);
  });

  it("webhook uses TinyMonitor's own judgment and skips the model when the change is irrelevant", async () => {
    await seed("# Pricing\nHobby: $16/month\nTrusted by 5,000 teams");
    routeFetch();
    const res = await watchWebhook(
      post(
        {
          fetch_monitor_id: "mon-1",
          outcome: "changed",
          diff: "-Trusted by 5,000 teams\n+Trusted by 6,000 teams",
          judgment: { is_relevant: false, summary: null },
          results: [{ text: "# Pricing\nHobby: $16/month\nTrusted by 6,000 teams" }],
        },
        null,
        "http://localhost/fn?token=hook-token",
      ),
    );
    expect(res.status).toBe(200);
    const saved = await kv().get<WatchRecord>(recordKey("firecrawl"));
    expect(saved?.lastOutcome).toBe("changed");
    expect(saved?.lastChange?.relevant).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
