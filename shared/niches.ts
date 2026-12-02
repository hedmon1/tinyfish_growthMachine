export type NicheId = "agents" | "bip" | "nocode" | "students";

export type Niche = {
  id: NicheId;
  label: string;
  /** What a good fit looks like, given to the scoring model. */
  brief: string;
  /** Search queries, each run once per platform. */
  queries: string[];
};

export const NICHES: Niche[] = [
  {
    id: "agents",
    label: "AI agent builders",
    brief:
      "Developers who build AI agents, browser automation, scrapers or MCP tools and show the build on camera.",
    queries: [
      "building AI agents browser automation tutorial",
      "AI agent I built web scraping automation",
    ],
  },
  {
    id: "bip",
    label: "Build-in-public founders",
    brief:
      "Indie hackers and early AI startup founders documenting what they ship, with an audience of other builders.",
    queries: [
      "building in public AI startup founder",
      "indie hacker building SaaS with AI journey",
    ],
  },
  {
    id: "nocode",
    label: "No-code automation",
    brief:
      "Creators who teach n8n, Zapier or Make workflows and AI automations to non-developers and small businesses.",
    queries: [
      "n8n AI agent automation workflow tutorial",
      "Zapier Make AI automation no code workflow",
    ],
  },
  {
    id: "students",
    label: "Student and CS creators",
    brief:
      "Computer science students and hackathon regulars who post coding projects. Small audiences are fine: they are recruits for TinyFish's Student and Ambassador programs.",
    queries: [
      "computer science student coding AI project",
      "hackathon project built with AI student developer",
    ],
  },
];

export function getNiche(id: string): Niche | undefined {
  return NICHES.find((n) => n.id === id);
}

export const FOLLOWER_MIN = 200;
export const FOLLOWER_MAX = 100_000;
export const MAX_CANDIDATES = 15;
