import { timingSafeEqual } from "node:crypto";
import { HttpError, requireEnv } from "./http";

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/** Every browser-facing endpoint calls this. It fails closed if ACCESS_CODE is unset. */
export function checkAccess(req: Request): void {
  const expected = requireEnv("ACCESS_CODE");
  const given = req.headers.get("x-access-code") ?? "";
  if (!safeEqual(given, expected)) throw new HttpError(401, "Wrong access code.");
}

/** The TinyMonitor webhook carries a token in its query string instead. */
export function checkWebhookToken(req: Request): void {
  const expected = requireEnv("WEBHOOK_TOKEN");
  const given = new URL(req.url).searchParams.get("token") ?? "";
  if (!safeEqual(given, expected)) throw new HttpError(401, "Wrong webhook token.");
}
