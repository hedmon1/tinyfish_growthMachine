import { useEffect, useState } from "react";
import { clearCode, getCode, money, useSpend } from "./api";
import CompetitorWatch from "./CompetitorWatch";
import CreatorFinder from "./CreatorFinder";
import Gate from "./Gate";

type Tab = "creators" | "watch";

export default function App() {
  const [unlocked, setUnlocked] = useState(() => getCode() !== "");
  const [tab, setTab] = useState<Tab>(() => (location.hash === "#watch" ? "watch" : "creators"));
  const spend = useSpend();

  useEffect(() => {
    const lock = () => {
      clearCode();
      setUnlocked(false);
    };
    window.addEventListener("gk-locked", lock);
    return () => window.removeEventListener("gk-locked", lock);
  }, []);

  useEffect(() => {
    history.replaceState(null, "", tab === "watch" ? "#watch" : "#creators");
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
        <button role="tab" aria-selected={tab === "creators"} onClick={() => setTab("creators")}>
          Creator Finder
        </button>
        <button role="tab" aria-selected={tab === "watch"} onClick={() => setTab("watch")}>
          Competitor Watch
        </button>
      </nav>

      <main>{tab === "creators" ? <CreatorFinder /> : <CompetitorWatch />}</main>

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
