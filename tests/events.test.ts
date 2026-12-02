import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildQueries, candidatesFrom, cleanLeads, leadKey, verifiedContact } from "../server/events";
import { memoryStore, setKv } from "../server/store";
import { REGIONS, getRegion } from "../shared/events";
import type { EventPage } from "../shared/types";
import eventsScore from "../netlify/functions/events-score";
import eventsRead from "../netlify/functions/events-read";
import eventsSearch from "../netlify/functions/events-search";

// Trimmed copies of real pages read on 2026-12-02.
const twilio: EventPage = {
  url: "https://twilio.devpost.com/",
  title: "Twilio Voice AI Hackathon",
  text: "The Hackathon Period Begins December 1, 2026 at 9:00 AM PT and ends January 25, 2027 at 5:00 PM PT. Build a real-time voice AI agent. 393 participants. Questions? Email the hackathon manager",
};
const ucla: EventPage = {
  url: "https://ai.uclaacm.com/sponsors",
  title: "Sponsors | UCLA ACM AI",
  text: "sponsor acm.ai. Bronze $1,000. Silver $1,500. Gold $2,500. The ACM AI Agent Arena: 42 hours. let's work together. Email ai.sponsorship@uclaacm.com",
};
const oldHack: EventPage = { url: "https://crc-student-hackathon.devpost.com/", title: "CRC Hacks", text: "November 9 to November 17, 2026." };
const listing: EventPage = { url: "https://devpost.com/hackathons", title: "Hackathons", text: "Browse hackathons" };

describe("buildQueries", () => {
  it("looks at next year from September on and scopes hackathons to recent pages", () => {
    const qs = buildQueries("hackathons", getRegion("any")!, new Date("2026-12-02T12:00:00Z"));
    expect(qs[0].query).toContain("2027");
    expect(qs[0].includeDomains).toEqual(["devpost.com", "mlh.io", "lu.ma"]);
    expect(qs[0].afterDate).toBe("2026-08-04");
    expect(qs.every((q) => q.location === undefined)).toBe(true);
  });

  it("adds the region to club queries", () => {
    const qs = buildQueries("clubs", getRegion("ca")!);
    expect(qs.every((q) => q.query.endsWith("Canada") && q.location === "CA")).toBe(true);
    expect(qs.every((q) => q.afterDate === undefined)).toBe(true);
  });

  it("has a search location for every region except Anywhere", () => {
    expect(REGIONS.filter((r) => !r.location).map((r) => r.id)).toEqual(["any"]);
  });
});

describe("leadKey and candidatesFrom", () => {
  it("merges a club's sponsor page and its PDF, and a Devpost event's pages", () => {
    expect(leadKey("https://ai.uclaacm.com/sponsors")).toBe(leadKey("https://ai.uclaacm.com/sponsors/prospectus.pdf"));
    expect(leadKey("https://aws-agentic-msp.devpost.com/rules")).toBe(leadKey("https://aws-agentic-msp.devpost.com/"));
  });

  it("keeps different organizers on shared hosts apart", () => {
    expect(leadKey("https://lu.ma/ai-hack-sf")).not.toBe(leadKey("https://lu.ma/agents-nyc"));
    expect(leadKey("https://students.engineering.asu.edu/clubs/the-ai-society-at-asu")).not.toBe(
      leadKey("https://students.engineering.asu.edu/clubs/robotics"),
    );
  });

  it("round-robins across queries, dedupes, and caps", () => {
    const r = (url: string) => ({ position: 1, title: url, snippet: "", url });
    const out = candidatesFrom(
      [
        [r("https://a.devpost.com/"), r("https://a.devpost.com/rules"), r("https://b.devpost.com/")],
        [r("https://club.edu/sponsor"), r("https://club.edu/packet.pdf")],
      ],
      3,
    );
    expect(out.map((c) => c.url)).toEqual(["https://a.devpost.com/", "https://club.edu/sponsor", "https://b.devpost.com/"]);
  });
});

describe("verifiedContact", () => {
  it("keeps an email only if it is on the page", () => {
    expect(verifiedContact("ai.sponsorship@uclaacm.com", ucla)).toBe("ai.sponsorship@uclaacm.com");
    expect(verifiedContact("mailto:AI.Sponsorship@uclaacm.com", ucla)).toBe("AI.Sponsorship@uclaacm.com");
    expect(verifiedContact("sponsors@uclaacm.com", ucla)).toBeNull();
  });

  it("accepts the page's own URL as a contact", () => {
    expect(verifiedContact("https://ai.uclaacm.com/sponsors/", ucla)).toBe("https://ai.uclaacm.com/sponsors/");
  });
});

describe("cleanLeads", () => {
  const raw = [
    { url: twilio.url, is_target: true, kind: "hackathon", name: "Twilio Voice AI Hackathon", start_date: "2026-12-01", end_date: "2027-01-25", audience: "393 participants", contact: "hackathons@twilio.com", score: 74, reason: "Voice agent builders — a close match." },
    { url: ucla.url, is_target: true, kind: "club", name: "UCLA ACM AI", contact: "ai.sponsorship@uclaacm.com", sponsorship: "Bronze $1,000 to Gold $2,500", score: 90, reason: "AI club running an agent hackathon." },
    { url: oldHack.url, is_target: true, kind: "hackathon", name: "CRC Hacks", start_date: "2026-11-09", end_date: "2026-11-17", score: 60, reason: "Past." },
    { url: listing.url, is_target: false, kind: "other", name: "Devpost", score: 0, reason: "A listing page, not one event." },
  ];

  it("drops ended events and non-targets, strips invented contacts, and sorts by score", () => {
    const { leads, skipped } = cleanLeads("hackathons", raw, [twilio, ucla, oldHack, listing], "2026-12-02");
    expect(leads.map((l) => l.name)).toEqual(["UCLA ACM AI", "Twilio Voice AI Hackathon"]);
    const t = leads.find((l) => l.name.startsWith("Twilio"))!;
    expect(t.contact).toBeNull(); // the model invented it; the page only says "Email the hackathon manager"
    expect(t.reason).toBe("Voice agent builders, a close match.");
    expect(leads[0].contact).toBe("ai.sponsorship@uclaacm.com");
    expect(skipped.map((s) => s.why)).toEqual(["Already ended (2026-11-17).", "A listing page, not one event."]);
  });

  it("ignores malformed dates instead of trusting them", () => {
    const { leads } = cleanLeads(
      "hackathons",
      [{ ...raw[0], start_date: "Jan 2027", end_date: "soon" }],
      [twilio],
      "2026-12-02",
    );
    expect(leads[0].startDate).toBeNull();
    expect(leads[0].endDate).toBeNull();
  });
});

describe("events functions", () => {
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
  const post = (body: unknown) =>
    new Request("http://localhost/fn", {
      method: "POST",
      headers: { "content-type": "application/json", "x-access-code": "c" },
      body: JSON.stringify(body),
    });

  it("events-search needs a valid kind and region", async () => {
    vi.stubGlobal("fetch", vi.fn());
    expect((await eventsSearch(post({ kind: "parties", region: "any" }))).status).toBe(400);
    expect((await eventsSearch(post({ kind: "clubs", region: "mars" }))).status).toBe(400);
  });

  it("events-read explains blocked pages and caps text length", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            results: [{ url: "https://a.edu/sponsor", title: "A", text: "x".repeat(20_000) }],
            errors: [{ url: "https://b.edu/sponsor", error: "bot_blocked" }],
          }),
        ),
      ),
    );
    const res = await eventsRead(
      post({ candidates: [{ url: "https://a.edu/sponsor", title: "A", snippet: "" }, { url: "https://b.edu/sponsor", title: "B", snippet: "" }] }),
    );
    const body = (await res.json()) as { outcomes: ({ page: EventPage } | { failure: string })[] };
    expect("page" in body.outcomes[0] && body.outcomes[0].page.text.length).toBe(7000);
    expect(body.outcomes[1]).toMatchObject({ failure: "The site blocked automated reading." });
  });

  it("events-score returns cleaned leads and the AI cost", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "```json\n" + JSON.stringify({ results: [{ url: ucla.url, is_target: true, kind: "club", name: "UCLA ACM AI", contact: "ai.sponsorship@uclaacm.com", score: 90, reason: "Good." }] }) + "\n```" } }],
            usage: { cost: 0.004 },
          }),
        ),
      ),
    );
    const res = await eventsScore(post({ kind: "clubs", region: "us", pages: [ucla] }));
    const body = (await res.json()) as { leads: { name: string; contact: string }[]; spend: { ai: number } };
    expect(body.leads).toHaveLength(1);
    expect(body.leads[0].contact).toBe("ai.sponsorship@uclaacm.com");
    expect(body.spend.ai).toBeCloseTo(0.004);
  });
});

describe("normalizeKind (cheaper models echo placeholders)", () => {
  it("reads clear answers and falls back to the searched type when unclear", async () => {
    const { normalizeKind } = await import("../server/events");
    expect(normalizeKind("club", "hackathons")).toBe("club");
    expect(normalizeKind("Hackathon", "clubs")).toBe("hackathon");
    expect(normalizeKind("AI Society", "hackathons")).toBe("club");
    expect(normalizeKind("hackathon or club", "hackathons")).toBe("hackathon");
    expect(normalizeKind("hackathon or club", "clubs")).toBe("club");
    expect(normalizeKind(undefined, "clubs")).toBe("club");
  });

  it("keeps a page whose kind came back as the placeholder, and honors is_target given as a string", () => {
    const page = { url: "https://x.devpost.com/", title: "X", text: "" };
    const base = { url: page.url, name: "X", score: 70, reason: "r" };
    const kept = cleanLeads("hackathons", [{ ...base, is_target: true, kind: "hackathon or club" }], [page], "2026-12-02");
    expect(kept.leads).toHaveLength(1);
    expect(kept.leads[0].kind).toBe("hackathon");
    const dropped = cleanLeads("hackathons", [{ ...base, is_target: "false", kind: "hackathon" }], [page], "2026-12-02");
    expect(dropped.leads).toHaveLength(0);
  });
});

describe("ended hackathons in clubs mode", () => {
  it("drops a past hackathon even when the search was for clubs", () => {
    const page = { url: "https://lpchacks.example/", title: "LPC Hacks", text: "" };
    const raw = [{ url: page.url, is_target: true, kind: "hackathon", name: "LPC Hacks", start_date: "2026-11-07", end_date: "2026-11-07", score: 68, reason: "r" }];
    const out = cleanLeads("clubs", raw, [page], "2026-12-02");
    expect(out.leads).toHaveLength(0);
    expect(out.skipped[0].why).toBe("Already ended (2026-11-07).");
  });
});
