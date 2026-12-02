import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanLeads } from "../server/events";
import { eventScoreMessages, scoreMessages } from "../server/prompts";
import { cleanMatch, cleanRequest, requestQueries } from "../server/request";
import { memoryStore, setKv } from "../server/store";
import { getRegion } from "../shared/events";
import { getNiche } from "../shared/niches";
import creatorsSearch from "../netlify/functions/creators-search";
import creatorsScore from "../netlify/functions/creators-score";
import eventsSearch from "../netlify/functions/events-search";

const post = (body: unknown) =>
  new Request("http://localhost/fn", {
    method: "POST",
    headers: { "content-type": "application/json", "x-access-code": "c" },
    body: JSON.stringify(body),
  });

const model = (content: string, cost = 0.001) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { cost } }));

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

describe("cleanRequest and cleanMatch", () => {
  it("trims, collapses whitespace, caps length, and treats blank as no request", () => {
    expect(cleanRequest("  posts   in\nSpanish ")).toBe("posts in Spanish");
    expect(cleanRequest("x".repeat(500))).toHaveLength(300);
    expect(cleanRequest("   ")).toBeNull();
    expect(cleanRequest(42)).toBeNull();
  });

  it("only accepts known match values", () => {
    expect(cleanMatch("yes")).toBe("yes");
    expect(cleanMatch("YES!")).toBe("unknown");
    expect(cleanMatch(undefined)).toBe("unknown");
  });
});

describe("requestQueries", () => {
  it("uses the model's queries, stripped of quotes and capped at two", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => model('{"queries":["\\"spanish\\" coding tutorials","programacion IA agentes","third"]}', 0.0004)));
    const out = await requestQueries("creators", "AI agent builders", "makes coding tutorials in Spanish");
    expect(out.queries).toEqual(["spanish coding tutorials", "programacion IA agentes"]);
    expect(out.cost).toBeCloseTo(0.0004);
  });

  it("falls back to the raw request if the model fails, so search still runs", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 500 })));
    const out = await requestQueries("creators", "ctx", "has a web scraping track");
    expect(out).toEqual({ queries: ["has a web scraping track"], cost: 0 });
  });
});

describe("prompts", () => {
  const niche = getNiche("agents")!;
  it("adds the request and match fields only when a request is given", () => {
    const item = {
      key: "tiktok:a",
      candidate: { platform: "tiktok" as const, handle: "a", profileUrl: "u", evidence: { title: "t", snippet: "s", url: "u" } },
      profile: { platform: "tiktok" as const, handle: "a", name: null, followers: 1000, bio: "", link: null, email: null, topics: [] },
    };
    expect(scoreMessages(niche, [item])[0].content).not.toContain("match");
    const withReq = scoreMessages(niche, [item], "posts in Spanish")[0].content;
    expect(withReq).toContain('Special request from the growth team: "posts in Spanish"');
    expect(withReq).toContain('"match":"partly"');
    expect(withReq).toContain('match: "yes" if it clearly meets the request');
    expect(eventScoreMessages("hackathons", getRegion("any")!, [], "2026-12-02", "agents track")[0].content).toContain(
      "agents track",
    );
  });
});

describe("creators-search with a request", () => {
  it("asks the model for queries, runs them first, and bills the AI cost", async () => {
    const searched: { query: string; domains: string | null; purpose: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.startsWith("https://openrouter.ai/")) return model('{"queries":["spanish AI agent tutorial"]}', 0.0005);
        const q = new URL(url).searchParams;
        searched.push({ query: q.get("query")!, domains: q.get("include_domains"), purpose: q.get("purpose") });
        const handle = q.get("query")!.startsWith("spanish") ? "requested" : "generic";
        return new Response(
          JSON.stringify({ results: [{ position: 1, title: "x | TikTok", snippet: "", url: `https://tiktok.com/@${handle}/video/1` }] }),
        );
      }),
    );
    const res = await creatorsSearch(post({ niche: "agents", platforms: ["tiktok"], request: "makes tutorials in Spanish" }));
    const body = (await res.json()) as { candidates: { handle: string }[]; spend: { ai: number }; searches: { requestQueries: string[] } };
    expect(searched[0]).toMatchObject({ query: "spanish AI agent tutorial", domains: "tiktok.com" });
    expect(searched.every((s) => s.purpose?.includes("Special request: makes tutorials in Spanish"))).toBe(true);
    expect(searched).toHaveLength(3); // 1 request query + 2 niche queries
    expect(body.candidates[0].handle).toBe("requested");
    expect(body.spend.ai).toBeCloseTo(0.0005);
    expect(body.searches.requestQueries).toEqual(["spanish AI agent tutorial"]);
  });

  it("skips the model entirely without a request", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        calls.push(String(input));
        return new Response(JSON.stringify({ results: [] }));
      }),
    );
    await creatorsSearch(post({ niche: "agents", platforms: ["tiktok"], request: "   " }));
    expect(calls.some((u) => u.includes("openrouter"))).toBe(false);
  });
});

describe("events-search with a request", () => {
  it("geo-targets the request queries like the region's own queries", async () => {
    const locations: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.startsWith("https://openrouter.ai/")) return model('{"queries":["agents hackathon web scraping track"]}');
        locations.push(new URL(url).searchParams.get("location"));
        return new Response(JSON.stringify({ results: [] }));
      }),
    );
    await eventsSearch(post({ kind: "hackathons", region: "ca", request: "has a web scraping track" }));
    expect(locations).toEqual(["CA", "CA", "CA", "CA"]);
  });
});

describe("scoring with a request", () => {
  it("caps clear misses at 40 and returns the match note", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        model(
          JSON.stringify({
            results: [
              { key: "tiktok:fit", score: 88, reason: "Builds agents.", match: "yes", match_note: "Posts tutorials in Spanish." },
              { key: "tiktok:miss", score: 85, reason: "Builds agents.", match: "no", match_note: "Posts only in English." },
            ],
          }),
        ),
      ),
    );
    const mk = (handle: string) => ({
      candidate: { platform: "tiktok", handle, profileUrl: `https://www.tiktok.com/@${handle}`, evidence: { title: "t", snippet: "s", url: "u" } },
      profile: { platform: "tiktok", handle, name: null, followers: 5000, bio: "", link: null, email: null, topics: [] },
    });
    const res = await creatorsScore(post({ niche: "agents", request: "posts in Spanish", items: [mk("fit"), mk("miss")] }));
    const body = (await res.json()) as { scored: { profile: { handle: string }; score: number; match: string; matchNote: string }[] };
    expect(body.scored.map((s) => [s.profile.handle, s.score, s.match])).toEqual([
      ["fit", 88, "yes"],
      ["miss", 40, "no"],
    ]);
    expect(body.scored[1].matchNote).toBe("Posts only in English.");
  });

  it("caps event misses too, and leaves match off when there was no request", () => {
    const page = { url: "https://x.devpost.com/", title: "X", text: "" };
    const raw = [{ url: page.url, is_target: true, kind: "hackathon", name: "X", score: 90, reason: "r", match: "no", match_note: "No agents track." }];
    const withReq = cleanLeads("hackathons", raw, [page], "2026-12-02", true).leads[0];
    expect(withReq).toMatchObject({ score: 40, match: "no", matchNote: "No agents track." });
    const without = cleanLeads("hackathons", raw, [page], "2026-12-02", false).leads[0];
    expect(without.score).toBe(90);
    expect("match" in without).toBe(false);
  });
});
