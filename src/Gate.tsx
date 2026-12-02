import { useState, type FormEvent } from "react";
import { ApiError, api, setCode } from "./api";

export default function Gate({ onUnlock }: { onUnlock: () => void }) {
  const [code, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api("auth-check", undefined, code.trim());
      setCode(code.trim());
      onUnlock();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? "That code didn't work." : (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="gate">
      <form onSubmit={submit} className="gate-card">
        <div className="brand">
          <span className="mark" aria-hidden />
          <span className="brand-name">Growth Kit</span>
          <span className="brand-sub">for TinyFish</span>
        </div>
        <label htmlFor="code">Access code</label>
        <input
          id="code"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={code}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="primary" disabled={busy || !code.trim()}>
          {busy ? "Checking" : "Open"}
        </button>
        {error && <p className="error">{error}</p>}
      </form>
    </div>
  );
}
