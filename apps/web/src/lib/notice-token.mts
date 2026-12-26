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

/**
 * A redirect target built from an action argument, which the browser sends and TypeScript does not check: "/" when it would climb out of its page
 * (a `..` segment, a backslash, an encoded slash) or lead to another host (`//`, a scheme, a control character a browser drops). Every redirect helper of
 * `errors.ts` passes through here.
 */
export function innerPath(path: string): string {
  const [route = ""] = path.split(/[?#]/, 1);
  return /^\/(?!\/)/.test(route) && !/[\x00-\x1f\x7f\\]|%2f|%5c|\/(\.|%2e){1,2}(\/|$)/i.test(route) ? path : "/";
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

/**
 * F-15: a result with "Urungkan". The sentence, what it was about and the state before it travel in one sealed `?saved=` value
 * (`u1.<json>.<expiry>.<mac>`, its own label, so neither kind of token passes for the other). The form posts the token back unread by the browser;
 * a token that was altered, has expired or belongs to another store opens as null, so nothing is shown and nothing happens.
 */
export type Undo = { message: string; /** Which handler of the surface takes it back. */ kind: string; target: number; former: string; /** The state the change left: when it is another by now, nothing is taken back. */ left: string; store: number; /** The page to return to. */ back: string };
const UNDO_MESSAGE_MAX = 90;
const undoTag = (key: string, body: string, exp: string) => createHmac("sha256", key).update(JSON.stringify(["bukalaris:undo", 1, body, exp])).digest("base64url");

export function sealUndo(undo: Undo, key: string, nowMs: number): string {
  const text = Array.from(undo.message);
  const message = text.length > UNDO_MESSAGE_MAX ? `${text.slice(0, UNDO_MESSAGE_MAX - 1).join("")}…` : undo.message;
  const body = Buffer.from(JSON.stringify({ ...undo, message }), "utf8").toString("base64url");
  const exp = Math.floor((nowMs + NOTICE_TTL_MS) / 1000).toString(36);
  return `u1.${body}.${exp}.${undoTag(key, body, exp)}`;
}

/** Whether a `?saved=` value claims to be one of these; only `openUndo` says whether it is. */
export const isUndo = (value: unknown): value is string => typeof value === "string" && value.startsWith("u1.");

export function openUndo(value: unknown, key: string, nowMs: number, store?: number): Undo | null {
  if (typeof value !== "string" || value.length > MAX_VALUE) return null;
  const m = /^u1\.([A-Za-z0-9_-]+)\.([0-9a-z]{1,8})\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!m || parseInt(m[2]!, 36) * 1000 < nowMs) return null;
  const want = Buffer.from(undoTag(key, m[1]!, m[2]!));
  const got = Buffer.from(m[3]!);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const undo = JSON.parse(Buffer.from(m[1]!, "base64url").toString("utf8")) as Undo;
  return store === undefined || undo.store === store ? undo : null;
}
