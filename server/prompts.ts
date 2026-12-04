import type { Candidate, EventLead, EventPage, Profile } from "../shared/types";
import type { Competitor } from "../shared/competitors";
import type { EventKind, Region } from "../shared/events";
import type { Niche } from "../shared/niches";
import { requestRules } from "./request";

export const TINYFISH_CONTEXT = `TinyFish (tinyfish.ai) sells web agents and APIs that let AI agents search, read and act on real websites: TinyAgent (goal-driven browser agent), TinySearch and TinyFetch (free web search and page reading), TinyBrowser and TinyMonitor (scheduled page and topic tracking). It grows through developers: a free Ambassador Program (a $5 credit for each builder you refer, and they get $5 too, plus bounties and event support), a Student Program ($35 in free credits with a school email), hackathons and a $2M accelerator.`;

/** Example values are real values: cheaper models copy placeholder text literally. */
const matchFields = (request: string | null) => (request ? `,"match":"partly","match_note":"Meets part of the request"` : "");

const requestContext = (request: string | null, angle: string) =>
  request ? `\n- The growth team was looking for: "${request}". ${angle}` : "";

const STYLE = `Write plainly. No em dashes or en dashes, no hype words (game-changer, revolutionary, unlock, supercharge), no emojis, no exclamation marks.`;

export function scoreMessages(
  niche: Niche,
  items: { key: string; candidate: Candidate; profile: Profile }[],
  request: string | null = null,
) {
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
Judge only from the data given. Do not reward follower count; small accounts are fine.${requestRules(request, "creator")}

Return only JSON: {"results":[{"key":"...","score":0,"reason":"..."${matchFields(request)}}]} with one entry per creator.
Each reason is one sentence of at most 18 words saying what they make and why they fit or not. ${STYLE}`,
    },
    { role: "user" as const, content: JSON.stringify(creators) },
  ];
}

export function draftMessages(niche: Niche, candidate: Candidate, profile: Profile, request: string | null = null) {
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
- End with a low-effort question they can answer in one line.${requestContext(request, "If they fit it, make that the angle of the message, without claiming facts the data doesn't show.")}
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

export function eventScoreMessages(
  kind: EventKind,
  region: Region,
  pages: EventPage[],
  today: string,
  request: string | null = null,
) {
  const target =
    kind === "hackathons"
      ? "upcoming hackathons, especially AI, agent, automation or developer-tool hackathons, student hackathons and hackathons that list sponsor tiers or partner prizes"
      : "university AI, machine learning, data science or computer science student clubs that take company sponsors";
  return [
    {
      role: "system" as const,
      content: `You qualify sponsorship targets for TinyFish's growth team. Today is ${today}.

${TINYFISH_CONTEXT}

TinyFish sponsors to put its APIs in builders' hands: free credits for participants, a "best use of TinyFish" prize, workshops, and a path into its accelerator.

Looking for: ${target}.${region.phrase ? ` Region: ${region.phrase}, but keep good online events open to that region.` : ""}

For each page, extract facts that appear on the page and score sponsorship fit 0 to 100:
- 80 to 100: builders who would use web agents or APIs, upcoming or active this year, open to sponsors (tiers, prospectus, partner prizes or a sponsor contact).
- 50 to 79: relevant audience but unclear sponsor path, small, or not AI focused.
- 0 to 49: weak fit, for example non-technical, high school only, material from a past year, or a hackathon run by one company to promote its own product or platform (those rarely take outside sponsors, and a rival's logo there is unwelcome).
Set is_target false only for pages that are not about one specific hackathon or club: listing pages of many events, news articles, and company product pages. A sponsor page or prospectus for one specific hackathon or club is a target. Weak fit, a company-run hackathon, a high school audience, a missing request match or old material are not reasons for is_target false: keep is_target true and give a low score with the reason. Lower the score and say so when the material is clearly from a past year.${requestRules(request, "page")}

Return only JSON in exactly this shape, one entry per page (the values shown are an example):
{"results":[{"url":"https://example.devpost.com/","is_target":true,"name":"Example AI Hackathon","kind":"hackathon","organizer":"Example University","start_date":"2027-03-12","end_date":"2027-03-14","location":"Melbourne","format":"hybrid","audience":"1,010 students","sponsorship":"Bronze $1,000 to Gold $5,000, API demo slot at Gold","contact":"sponsors@example.com","score":72,"reason":"Large student hackathon with API sponsor tiers."${matchFields(request)}}]}
Field rules:
- url: the page url exactly as given to you.
- kind: exactly "hackathon" or exactly "club".
- start_date, end_date: YYYY-MM-DD, or null when the page doesn't give the full date with year.
- format: exactly "in person", "online" or "hybrid", or null.
- audience: size as the page states it, or null.
- sponsorship: what the page offers sponsors, with tier names and prices, at most 25 words, or null.
- contact: a sponsorship email or contact URL copied exactly from the page, or null.
- reason: one sentence, at most 20 words, on why it fits or not.${request ? '\n- match: exactly "yes", "partly", "no" or "unknown".' : ""}
Never invent dates, numbers or contacts. Use null when the page doesn't say. ${STYLE}`,
    },
    {
      role: "user" as const,
      content: JSON.stringify(pages.map((p) => ({ url: p.url, title: p.title, text: p.text }))),
    },
  ];
}

export function eventDraftMessages(lead: EventLead, request: string | null = null) {
  return [
    {
      role: "system" as const,
      content: `You write a first sponsorship email from TinyFish's growth team to the organizers of a ${lead.kind}.

${TINYFISH_CONTEXT}

Rules:
- First line is "Subject: ..." (under 9 words), then a blank line, then the body.
- Body 90 to 140 words. Sign off as "[Your name], TinyFish".
- Open with one specific, true detail about them from the facts given. Never invent facts.
- Offer what TinyFish can bring: free TinyFish API credits for every ${lead.kind === "hackathon" ? "participant" : "member"}, a "Best use of TinyFish" prize of [prize amount], a hands-on workshop on building web agents, and for standout teams an intro to the TinyFish Accelerator. Keep [prize amount] as a placeholder; never write a number for it.
- If their sponsor tiers are known, say which one TinyFish would like to discuss, or ask for their prospectus if none is known.
- End by asking for a 15-minute call.${requestContext(request, "If they fit it, tie the pitch to it, without claiming facts you weren't given.")}
- ${STYLE}
Return only the email text.`,
    },
    {
      role: "user" as const,
      content: JSON.stringify({
        name: lead.name,
        organizer: lead.organizer,
        dates: [lead.startDate, lead.endDate].filter(Boolean).join(" to ") || null,
        location: lead.location,
        format: lead.format,
        audience: lead.audience,
        sponsorship: lead.sponsorship,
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
- summary: at most 12 words, what changed, with the old and new numbers when present. Example: "Scale plan $49 to $59 a month."
- action: at most 10 words. Example: "Update the pricing table in TinyFish vs Firecrawl."
When relevant is false, summary says briefly what changed and action is "No action needed."
${STYLE}`,
    },
    {
      role: "user" as const,
      content: `${tinyfishSummary ? `TinyMonitor's own note: ${tinyfishSummary}\n\n` : ""}${diff}`,
    },
  ];
}

export function historyMessages(
  competitor: Competitor,
  diffs: { from: string; to: string; removed: string[]; added: string[] }[],
) {
  const body = diffs
    .map((d) =>
      [
        `=== ${d.from} to ${d.to} ===`,
        "Removed lines:",
        ...(d.removed.length ? d.removed.map((l) => `- ${l}`) : ["(none)"]),
        "Added lines:",
        ...(d.added.length ? d.added.map((l) => `+ ${l}`) : ["(none)"]),
      ].join("\n"),
    )
    .join("\n\n");
  return [
    {
      role: "system" as const,
      content: `You read changes to ${competitor.name}'s pricing page (${competitor.url}) for TinyFish's growth team.

Each block compares two dated copies of the page and shows only the pricing lines that were removed and added. Text before ">" is the line above, for context.

For each block, decide if a pricing detail really changed: a plan price, free tier, usage limit, included credits, per-unit rate, plan added or removed, or plan renamed. If the same numbers only moved or were reworded, or the lines are testimonials, FAQ text or banners, skip the block.

Return only JSON. Example:
{"changes":[{"from":"2026-09-12","to":"2026-10-03","summary":"Scale plan $199 to $249 a month."}]}
- from and to: the block's two dates, copied exactly.
- summary: at most 14 words, with the old and new numbers.
- One entry per block at most. Skipped blocks get no entry.
If no block has a real pricing change, return {"changes":[]}.
${STYLE}`,
    },
    { role: "user" as const, content: body },
  ];
}
