import { useState } from "react";

export type Phase =
  | { kind: "idle" }
  | { kind: "searching" }
  | { kind: "reading"; done: number; total: number }
  | { kind: "scoring"; count: number }
  | { kind: "done" }
  | { kind: "error"; message: string };

export function scoreTier(score: number): "high" | "mid" | "low" {
  return score >= 80 ? "high" : score >= 50 ? "mid" : "low";
}

export const REQUEST_MAX = 300;

/** Free-text "special request" that steers search and scoring. */
export function RequestBox({
  id,
  value,
  onChange,
  placeholder,
  disabled,
  onSubmit,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  disabled: boolean;
  onSubmit: () => void;
}) {
  return (
    <label className="field request" htmlFor={id}>
      <span>
        Special request <span className="muted">(optional)</span>
      </span>
      <input
        id={id}
        type="text"
        value={value}
        maxLength={REQUEST_MAX}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !disabled) onSubmit();
        }}
      />
    </label>
  );
}

const MATCH_LABEL = {
  yes: "Matches your request",
  partly: "Partly matches",
  no: "Doesn't match",
  unknown: "Can't tell from the page",
} as const;

export function MatchTag({ match, note }: { match?: keyof typeof MATCH_LABEL; note?: string }) {
  if (!match) return null;
  return (
    <p className={`match ${match}`}>
      <b>{MATCH_LABEL[match]}</b>
      {note ? `. ${note.replace(/\.$/, "")}.` : ""}
    </p>
  );
}

export const isBusy = (p: Phase) => p.kind === "searching" || p.kind === "reading" || p.kind === "scoring";

export function Progress({ phase, noun }: { phase: Phase; noun: { reading: string; scoring: string } }) {
  if (phase.kind === "idle" || phase.kind === "done") return null;
  if (phase.kind === "error") return <p className="error">{phase.message}</p>;
  const label =
    phase.kind === "searching"
      ? "Searching the web"
      : phase.kind === "reading"
        ? `Reading ${noun.reading}: ${phase.done} of ${phase.total}`
        : `Scoring ${phase.count} ${noun.scoring}`;
  const pct = phase.kind === "searching" ? 10 : phase.kind === "reading" ? 15 + (75 * phase.done) / phase.total : 92;
  return (
    <div className="progress" role="status" aria-live="polite">
      <span>{label}</span>
      <div className="bar">
        <div style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Runs `fn` over items in batches, at most `parallel` batches at once, reporting progress. */
export async function inBatches<T, R>(
  items: T[],
  size: number,
  parallel: number,
  fn: (batch: T[]) => Promise<R[]>,
  onProgress: (done: number) => void,
): Promise<R[]> {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  const out: R[] = [];
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(parallel, batches.length) }, async () => {
      while (next < batches.length) {
        const batch = batches[next++];
        out.push(...(await fn(batch)));
        done += batch.length;
        onProgress(done);
      }
    }),
  );
  return out;
}

/** State for an on-demand AI draft: nothing is generated until `make` runs. */
export function useDraft(request: () => Promise<string>) {
  const [draft, setDraft] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [error, setError] = useState("");
  async function make() {
    setDrafting(true);
    setError("");
    try {
      setDraft(await request());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDrafting(false);
    }
  }
  return { draft, drafting, error, make };
}

export function DraftPanel({ d }: { d: ReturnType<typeof useDraft> }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (!d.draft) return;
    await navigator.clipboard.writeText(d.draft);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <>
      {d.draft !== null && (
        <div className="draft">
          <textarea readOnly value={d.draft} rows={Math.min(14, d.draft.split("\n").length + 3)} />
          <div className="draft-actions">
            <button onClick={copy}>{copied ? "Copied" : "Copy"}</button>
            <button onClick={d.make} disabled={d.drafting}>
              {d.drafting ? "Writing" : "Rewrite"}
            </button>
          </div>
        </div>
      )}
      {d.error && <p className="error">{d.error}</p>}
    </>
  );
}

export function downloadFile(name: string, text: string, type = "text/csv") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function Skipped({ items }: { items: { key: string; href: string; label: string; detail: string }[] }) {
  if (items.length === 0) return null;
  return (
    <details className="skipped">
      <summary>{items.length} not shown</summary>
      <ul>
        {items.map((s) => (
          <li key={s.key}>
            <a href={s.href} target="_blank" rel="noreferrer">
              {s.label}
            </a>{" "}
            <span className="muted">{s.detail}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
