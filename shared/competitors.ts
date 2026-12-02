export type Competitor = {
  id: string;
  name: string;
  /** The page TinyMonitor checks. */
  url: string;
  /** TinyFish's own posts that compare against this competitor. */
  posts: { title: string; url: string }[];
};

export const COMPETITORS: Competitor[] = [
  {
    id: "browserbase",
    name: "Browserbase",
    url: "https://www.browserbase.com/pricing",
    posts: [
      { title: "TinyFish vs Browserbase", url: "https://www.tinyfish.ai/blog/tinyfish-vs-browserbase" },
      { title: "6 Browserbase Alternatives", url: "https://www.tinyfish.ai/blog/browserbase-alternatives" },
    ],
  },
  {
    id: "firecrawl",
    name: "Firecrawl",
    url: "https://www.firecrawl.dev/pricing",
    posts: [
      { title: "TinyFish vs Firecrawl", url: "https://www.tinyfish.ai/blog/tinyfish-vs-firecrawl" },
      { title: "8 Best Firecrawl Alternatives", url: "https://tinyfish.ai/blog/firecrawl-alternatives" },
    ],
  },
  {
    id: "apify",
    name: "Apify",
    url: "https://apify.com/pricing",
    posts: [
      { title: "7 Apify Alternatives for AI Web Agents", url: "https://www.tinyfish.ai/blog/apify-alternatives" },
    ],
  },
  {
    id: "browser-use",
    name: "Browser Use",
    url: "https://browser-use.com/pricing",
    posts: [
      { title: "TinyFish vs Browser Use", url: "https://www.tinyfish.ai/blog/tinyfish-vs-browser-use" },
      { title: "Best Browser Use Alternatives", url: "https://tinyfish.ai/blog/browser-use-alternatives" },
    ],
  },
  {
    id: "exa",
    name: "Exa",
    url: "https://exa.ai/pricing",
    posts: [
      { title: "8 Best Exa Alternatives", url: "https://tinyfish.ai/blog/exa-alternatives" },
    ],
  },
];

export const MONITOR_PREFIX = "Growth Kit: ";
export const MONITOR_PURPOSE =
  "A plan price, free tier, usage limit, included credits or headline feature changes.";
/** Daily at 9:00 New York time. */
export const MONITOR_CRON = "CRON_TZ=America/New_York 0 9 * * *";
