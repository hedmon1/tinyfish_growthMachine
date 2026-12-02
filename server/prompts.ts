import type { Candidate, Profile } from "../shared/types";
import type { Competitor } from "../shared/competitors";
import type { Niche } from "../shared/niches";

export const TINYFISH_CONTEXT = `TinyFish (tinyfish.ai) sells web agents and APIs that let AI agents search, read and act on real websites: TinyAgent (goal-driven browser agent), TinySearch and TinyFetch (free web search and page reading), TinyBrowser and TinyMonitor (scheduled page and topic tracking). It grows through developers: a free Ambassador Program (a $5 credit for each builder you refer, and they get $5 too, plus bounties and event support), a Student Program ($35 in free credits with a school email), hackathons and a $2M accelerator.`;

const STYLE = `Write plainly. No em dashes or en dashes, no hype words (game-changer, revolutionary, unlock, supercharge), no emojis, no exclamation marks.`;

export function scoreMessages(niche: Niche, items: { key: string; candidate: Candidate; profile: Profile }[]) {
  const creators = items.map(({ key, candidate, profile }) => ({
    key,
    platform: candidate.platform,
    handle: profile.handle,
    name: profile.name,
    followers: profile.followers,
    bio: profile.bio,
    topics: profile.topics,
    post_that_matched: `${candidate.evidence.title}. ${candidate.evidence.snippet}`.slice(0, 400),
  }));
  return [
    {
      role: "system" as const,
      content: `You score social media creators for TinyFish's growth team, who want creators to make user-generated content about TinyFish and join its Ambassador Program.

${TINYFISH_CONTEXT}

Target niche: ${niche.label}. ${niche.brief}

Scoring guide:
- 80 to 100: regularly builds with AI, agents, automation or code on camera, speaks to builders, could credibly demo TinyFish.
- 50 to 79: partly relevant, for example general AI tools content with some building, or a builder who posts rarely.
- 0 to 49: off niche, for example AI news aggregation, motivation, finance, giveaways, faceless repost accounts or celebrities.
Judge only from the data given. Do not reward follower count; small accounts are fine.

Return only JSON: {"results":[{"key":"...","score":0,"reason":"..."}]} with one entry per creator.
Each reason is one sentence of at most 18 words saying what they make and why they fit or not. ${STYLE}`,
    },
    { role: "user" as const, content: JSON.stringify(creators) },
  ];
}

export function draftMessages(niche: Niche, candidate: Candidate, profile: Profile) {
  const student = niche.id === "students";
  return [
    {
      role: "system" as const,
      content: `You write a first-touch direct message from TinyFish's growth team to a creator on ${candidate.platform === "tiktok" ? "TikTok" : "Instagram"}.

${TINYFISH_CONTEXT}

Rules:
- 60 to 90 words. Sign off as "[Your name], TinyFish".
- Open with one specific, true detail from their post or bio. Never invent facts about them.
- One sentence on what TinyFish does, in terms that matter to their content.
- Invite them to the Ambassador Program at tinyfish.ai/ambassadors${student ? ", and mention the Student Program at tinyfish.ai/students" : ""}. Say what they get.
- End with a low-effort question they can answer in one line.
- ${STYLE}
Return only the message text.`,
    },
    {
      role: "user" as const,
      content: JSON.stringify({
        handle: profile.handle,
        name: profile.name,
        followers: profile.followers,
        bio: profile.bio,
        topics: profile.topics,
        post_title: candidate.evidence.title,
        post_snippet: candidate.evidence.snippet,
      }),
    },
  ];
}

export function judgeMessages(competitor: Competitor, diff: string, tinyfishSummary: string | null) {
  return [
    {
      role: "system" as const,
      content: `You watch competitor pricing pages for TinyFish's growth team.

${TINYFISH_CONTEXT}

TinyFish posts that compare against ${competitor.name}:
${competitor.posts.map((p) => `- ${p.title}: ${p.url}`).join("\n")}

You get a unified diff of ${competitor.name}'s pricing page (${competitor.url}). Lines starting with - were removed, + were added.
Decide if the change matters: true only when a plan price, free tier, usage limit, included credits, plan name or headline feature changed. Rotating testimonials, dates, logos, cookie banners and layout text do not matter.

Return only JSON: {"relevant":true,"summary":"...","action":"..."}
- summary: at most 20 words, what changed, with the old and new numbers when present.
- action: at most 24 words, what TinyFish's growth team should do now. Name the specific TinyFish post to update when one applies.
When relevant is false, summary says briefly what changed and action is "No action needed."
${STYLE}`,
    },
    {
      role: "user" as const,
      content: `${tinyfishSummary ? `TinyMonitor's own note: ${tinyfishSummary}\n\n` : ""}${diff}`,
    },
  ];
}
