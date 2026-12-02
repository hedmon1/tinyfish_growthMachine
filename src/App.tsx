import { useEffect, useState } from "react";
import { clearCode, getCode, money, useSpend } from "./api";
import CompetitorWatch from "./CompetitorWatch";
import CreatorFinder from "./CreatorFinder";
import EventFinder from "./EventFinder";
import Gate from "./Gate";

type Tab = "creators" | "events" | "watch";
const TABS: { id: Tab; label: string }[] = [
  { id: "creators", label: "Creator Finder" },
  { id: "events", label: "Hackathons & Clubs" },
  { id: "watch", label: "Competitor Watch" },
];
const tabFromHash = (): Tab => TABS.find((t) => `#${t.id}` === location.hash)?.id ?? "creators";

export default function App() {
  const [unlocked, setUnlocked] = useState(() => getCode() !== "");
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const spend = useSpend();

  useEffect(() => {
    const lock = () => {
      clearCode();
      setUnlocked(false);
    };
    const follow = () => setTab(tabFromHash());
    window.addEventListener("gk-locked", lock);
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("gk-locked", lock);
      window.removeEventListener("hashchange", follow);
    };
  }, []);

  useEffect(() => {
    history.replaceState(null, "", `#${tab}`);
  }, [tab]);

  if (!unlocked) return <Gate onUnlock={() => setUnlocked(true)} />;

  return (
    <div className="page">
      <header className="top">
        <div className="brand">
          <span className="mark" aria-hidden />
          <span className="brand-name">Growth Kit</span>
          <span className="brand-sub">for TinyFish</span>
        </div>
        <div className="spend" title="Money spent in this browser session">
          <span>TinyFish {money(spend.tinyfish)}</span>
          <span>AI {money(spend.ai, 4)}</span>
        </div>
      </header>

      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>

      {/* All tabs stay mounted so results survive switching tabs. */}
      <main>
        <div hidden={tab !== "creators"}>
          <CreatorFinder />
        </div>
        <div hidden={tab !== "events"}>
          <EventFinder />
        </div>
        <div hidden={tab !== "watch"}>
          <CompetitorWatch />
        </div>
      </main>

      <footer className="foot">
        <details>
          <summary>How it works</summary>
          <p>
            <b>Creator Finder</b> runs TinySearch over public TikTok and Instagram posts from the last six months,
            reads each creator's public profile with TinyFetch while logged out, keeps accounts with 200 to 100k
            followers, and asks an AI model to score fit for TinyFish's Ambassador Program. Search and Fetch are free,
            so a search costs about a cent of AI. Contact details are only what creators list in their own bio.
            Outreach is drafted on request and never sent by this app.
          </p>
          <p>
            <b>Hackathons &amp; Clubs</b> searches Devpost, MLH, Luma and the open web for upcoming AI and student
            hackathons, or for university AI and computer science clubs with sponsor pages. It reads each page with
            TinyFetch, pulls out dates, size, sponsor tiers and the sponsorship contact, drops events that already ended,
            and scores sponsorship fit. Contacts are kept only if they appear on the page. A sponsorship email is drafted
            on request and never sent by this app.
          </p>
          <p>
            <b>Competitor Watch</b> keeps a daily TinyMonitor Page Monitor on five competitor pricing pages. When a page
            changes, it shows the diff, says whether the change matters, and names the TinyFish comparison post to
            update. Five pages checked daily cost about $0.75 a month.
          </p>
        </details>
        <p className="fine">Built on TinyFish APIs. Not an official TinyFish product.</p>
      </footer>
    </div>
  );
}
