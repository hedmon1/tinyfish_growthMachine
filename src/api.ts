import { useSyncExternalStore } from "react";
import type { Spend } from "../shared/types";

const CODE_KEY = "gk-access-code";
const SPEND_KEY = "gk-spend";

export const getCode = () => localStorage.getItem(CODE_KEY) ?? "";
export const setCode = (code: string) => localStorage.setItem(CODE_KEY, code);
export const clearCode = () => localStorage.removeItem(CODE_KEY);

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// Session spend, shown in the header. Every response that carries `spend` adds to it.
let spend: Spend = (() => {
  try {
    return JSON.parse(sessionStorage.getItem(SPEND_KEY) ?? "") as Spend;
  } catch {
    return { tinyfish: 0, ai: 0 };
  }
})();
const listeners = new Set<() => void>();

function addSpend(s: Spend | undefined) {
  if (!s || (!s.tinyfish && !s.ai)) return;
  spend = { tinyfish: spend.tinyfish + (s.tinyfish || 0), ai: spend.ai + (s.ai || 0) };
  sessionStorage.setItem(SPEND_KEY, JSON.stringify(spend));
  listeners.forEach((l) => l());
}

export function useSpend(): Spend {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => spend,
  );
}

export async function api<T>(name: string, body?: unknown, code = getCode()): Promise<T> {
  const res = await fetch(`/.netlify/functions/${name}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "x-access-code": code,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: (T & { error?: string; spend?: Spend }) | null = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON answer, handled below.
  }
  if (!res.ok || !data) {
    if (res.status === 401 && name !== "auth-check") window.dispatchEvent(new Event("gk-locked"));
    throw new ApiError(res.status, data?.error ?? `The server answered ${res.status}. Try again.`);
  }
  addSpend(data.spend);
  return data;
}

export function money(n: number, digits = 3): string {
  return `$${n.toFixed(digits)}`;
}

export function compact(n: number | null): string {
  if (n === null) return "?";
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

export function when(iso: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? `Today ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
    : d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
