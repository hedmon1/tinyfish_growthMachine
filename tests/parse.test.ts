import { describe, expect, it } from "vitest";
import { candidateFromResult, parseCount, parseInstagram, parseTikTok } from "../server/parse";
import { extractJson, plain } from "../server/openrouter";
import { toCsv } from "../src/csv";
import * as f from "./fixtures/pages";

describe("parseCount", () => {
  it.each([
    ["28K", 28_000],
    ["116.9K", 116_900],
    ["1.2M", 1_200_000],
    ["2,045", 2045],
    ["247", 247],
    [" 110K ", 110_000],
  ])("%s → %d", (raw, n) => expect(parseCount(raw)).toBe(n));

  it("rejects junk", () => {
    expect(parseCount("lots")).toBeNull();
    expect(parseCount("")).toBeNull();
  });
});

describe("candidateFromResult", () => {
  it("takes the TikTok handle from the video URL", () => {
    const c = candidateFromResult("tiktok", f.tiktokSearch[0])!;
    expect(c.handle).toBe("kevinfremon");
    expect(c.profileUrl).toBe("https://www.tiktok.com/@kevinfremon");
    expect(c.evidence.title).toBe("There's one feature most AI agent builders haven't added yet.");
  });

  it("skips TikTok discover pages", () => {
    expect(candidateFromResult("tiktok", f.tiktokSearch[2])).toBeNull();
  });

  it("takes the Instagram handle from the title", () => {
    const c = candidateFromResult("instagram", f.instagramSearch[0])!;
    expect(c.handle).toBe("bennett.spooner");
    expect(c.profileUrl).toBe("https://www.instagram.com/bennett.spooner/");
    expect(c.evidence.title).toBe("Bennett Spooner | AI Automation (@bennett.spooner)");
  });

  it("skips Instagram posts with no handle anywhere", () => {
    expect(candidateFromResult("instagram", f.instagramSearch[1])).toBeNull();
  });

  it("takes a handle from a plain Instagram profile URL but not from /p/ or /reel/", () => {
    const base = { position: 1, title: "x", snippet: "" };
    expect(candidateFromResult("instagram", { ...base, url: "https://www.instagram.com/some.builder/" })?.handle).toBe(
      "some.builder",
    );
    expect(candidateFromResult("instagram", { ...base, url: "https://www.instagram.com/reel/" })).toBeNull();
  });
});

describe("parseTikTok", () => {
  it("reads followers, bio, link and topics from a real profile", () => {
    const p = parseTikTok("kevinfremon", f.tiktokKevin);
    expect("failure" in p).toBe(false);
    if ("failure" in p) return;
    expect(p.followers).toBe(28_000);
    expect(p.name).toBe("Kevin Fremon");
    expect(p.bio).toBe(
      "Builder at heart. Currently building a software company with AI. Sharing the journey. Let's lock in and work together. ⬇️",
    );
    expect(p.link).toBe("www.lightbulbmoment.com/links");
    expect(p.topics).toEqual(["claude", "aiagents", "claudecode"]);
    expect(p.email).toBeNull();
  });

  it("ends the bio before 'Watch ... popular videos'", () => {
    const p = parseTikTok("aniksingal", f.tiktokAnik);
    if ("failure" in p) throw new Error(p.failure);
    expect(p.followers).toBe(250_000);
    expect(p.bio).toBe("Entrepreneur. Investor. Living My Life! Lessons Learned From 9-Figures in Sales");
    expect(p.link).toBe("www.AnikShow.com");
  });

  it("reports an empty page", () => {
    expect(parseTikTok("x", { url: "u", description: "", text: "" })).toEqual({ failure: "The page came back empty." });
  });
});

describe("parseInstagram", () => {
  it("reads a verified profile with an email in the bio", () => {
    const p = parseInstagram("bennett.spooner", f.instagramBennett);
    if ("failure" in p) throw new Error(p.failure);
    expect(p.followers).toBe(110_000);
    expect(p.name).toBe("Bennett Spooner | AI Automation");
    expect(p.bio).toContain("I help founders grow their business with AI");
    expect(p.bio).not.toContain("more");
    expect(p.email).toBe("hello@example.com");
    expect(p.link).toBe("bennettspooner.com");
  });

  it("does not mistake @mentions for emails", () => {
    const p = parseInstagram("gremacodes", f.instagramGrema);
    if ("failure" in p) throw new Error(p.failure);
    expect(p.followers).toBe(247);
    expect(p.email).toBeNull();
    expect(p.bio).toContain("Full-Stack Dev & AI Automation Engineer");
    expect(p.link).toBe("abdullahigrema.netlify.app");
  });

  it("reports profiles hidden from logged-out visitors", () => {
    expect(parseInstagram("tharanivadde", f.instagramUnavailable)).toEqual({
      failure: "Profile isn't available to logged-out visitors.",
    });
  });
});

describe("model output helpers", () => {
  it("pulls JSON out of fenced, chatty answers", () => {
    expect(extractJson<{ a: number }>('Sure!\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(extractJson<number[]>("[1,2]")).toEqual([1, 2]);
    expect(() => extractJson("no json here")).toThrow();
  });

  it("removes em dashes and spaced en dashes but keeps number ranges", () => {
    expect(plain("Builds agents — and ships daily")).toBe("Builds agents, and ships daily");
    expect(plain("Great fit – posts weekly")).toBe("Great fit, posts weekly");
    expect(plain("200–100k followers")).toBe("200–100k followers");
  });
});

describe("toCsv", () => {
  it("quotes commas and neutralizes formula injection", () => {
    const csv = toCsv(["a", "b"], [["x, y", "=HYPERLINK(1)"]]);
    expect(csv).toBe('﻿a,b\r\n"x, y",\'=HYPERLINK(1)\r\n');
  });
});
