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
            <b>Creator Finder:</b> TinySearch finds public TikTok and Instagram posts, TinyFetch reads each profile, AI
            scores fit. Keeps 200 to 100k followers.
          </p>
          <p>
            <b>Hackathons &amp; Clubs:</b> TinySearch finds upcoming hackathons or club sponsor pages, TinyFetch reads
            them, AI scores sponsorship fit. Contacts come only from the page.
          </p>
          <p>
            <b>Competitor Watch:</b> TinyMonitor checks 5 pricing pages daily. AI flags pricing changes and the post to
            update.
          </p>
          <p>Nothing is sent from this app.</p>
        </details>
        <p className="fine">Built on TinyFish APIs. Not an official TinyFish product.</p>
      </footer>
    </div>
  );
}
