import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * D-53: a `?error=` notice travels sealed. `withError` writes `v1.<message>.<expiry>.<mac>` (the message in base64url, the expiry in base-36
 * seconds, HMAC-SHA256 over a labelled payload), and a page shows the message only while the MAC holds and the notice is fresh, so a crafted
 * link cannot put its own words in the page's alert. Pure Node primitive, tested from `packages/db/test/notice-token.test.ts`.
 */
export const NOTICE_TTL_MS = 30 * 60_000;
const MAX_CODE_POINTS = 500;
const MAX_VALUE = 4_096;

const tag = (key: string, message: string, exp: number) =>
  createHmac("sha256", key).update(JSON.stringify(["bukalaris:notice", 1, message, exp])).digest("base64url");

/** Derived from `BETTER_AUTH_SECRET` by domain separation: no new secret, and a rotation only turns the notices in flight generic. */
export function noticeKey(env: NodeJS.ProcessEnv): string {
  const base = env.BETTER_AUTH_SECRET ?? "";
  if (base.length < 32) throw new Error("Notice signing key is not configured");
  return createHmac("sha256", base).update("bukalaris-notice").digest("hex");
}

export function sealNotice(message: string, key: string, nowMs: number): string {
  const text = Array.from(message).slice(0, MAX_CODE_POINTS).join("");
  const exp = Math.floor((nowMs + NOTICE_TTL_MS) / 1000);
  return `v1.${Buffer.from(text, "utf8").toString("base64url")}.${exp.toString(36)}.${tag(key, text, exp)}`;
}

/** `path` with the sealed message in `?error=`, the one writer of that parameter (`withError`): the query goes before a `#fragment` (split at the first `#`). */
export function noticeHref(path: string, message: string, key: string, nowMs: number): string {
  const at = path.indexOf("#");
  const base = at < 0 ? path : path.slice(0, at);
  return `${base}${base.includes("?") ? "&" : "?"}error=${encodeURIComponent(sealNotice(message, key, nowMs))}${at < 0 ? "" : path.slice(at)}`;
}

/** The sealed message, or null for anything else: forged, altered, expired, malformed, oversized or not a string. */
export function openNotice(value: unknown, key: string, nowMs: number): string | null {
  if (typeof value !== "string" || value.length > MAX_VALUE) return null;
  const m = /^v1\.([A-Za-z0-9_-]*)\.([0-9a-z]{1,8})\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!m) return null;
  const exp = parseInt(m[2]!, 36);
  if (exp * 1000 < nowMs) return null;
  const text = Buffer.from(m[1]!, "base64url").toString("utf8");
  const want = Buffer.from(tag(key, text, exp));
  const got = Buffer.from(m[3]!);
  return got.length === want.length && timingSafeEqual(got, want) ? text : null;
}
