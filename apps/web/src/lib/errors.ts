import { DomainError, JobManageError } from "@bukalaris/db";
import { ZodError } from "zod";
import { innerPath, noticeHref, noticeKey, openNotice, openUndo, sealUndo, type Undo } from "./notice-token.mts";

/** User-safe message for expected failures; anything else is rethrown (never swallowed). */
export function userError(err: unknown): string {
  if (err instanceof DomainError || err instanceof JobManageError) return err.message;
  if (err instanceof ZodError) return err.issues[0]?.message ?? "Data tidak valid.";
  // PostgreSQL text holds no NUL (22021), which only a pasted or scripted value has: the form says so instead of the page failing.
  if (err instanceof Error && (err.cause as { code?: unknown } | undefined)?.code === "22021") return "Ada karakter yang tidak bisa disimpan. Ketik ulang isiannya.";
  throw err;
}

/** The redirect target with the message sealed into `?error=` (D-53): only the server can write a notice a page will show. */
export const withError = (path: string, message: string) => noticeHref(innerPath(path), message, noticeKey(process.env), Date.now());

/**
 * The redirect target "saved, back at this section of the page". On split hosts a redirect after an action is a full navigation (D-25), and to
 * the address already open a browser only scrolls to the `#section`: nothing loads, and the form hangs in its pending state although the change
 * is saved. `t` differs every time, so the page loads.
 */
export const savedAt = (path: string, section: string, saved = "1") => {
  const page = innerPath(path);
  return `${page}${page.includes("?") ? "&" : "?"}saved=${saved}&t=${Date.now().toString(36)}#${section}`;
};

/** `path` with its result; a `#row` of the path stays, so the reader comes back to it. */
export const withSaved = (path: string, saved: string) => {
  const [base = "", hash] = innerPath(path).split("#");
  return `${base}${base.includes("?") ? "&" : "?"}saved=${encodeURIComponent(saved)}${hash ? `#${hash}` : ""}`;
};

/** The sealed value itself, for a client part that offers "Urungkan" in its own answer. */
export const undoToken = (undo: Undo) => sealUndo(undo, noticeKey(process.env), Date.now());
/** The redirect target after a change that can be taken back: `undo.back` with the result and its "Urungkan" sealed into `?saved=` (F-15). Compose it on the server, from the state read before the change. */
export const withUndo = (undo: Undo) => withSaved(undo.back, undoToken(undo));
/** What a posted or shown undo token holds; null for anything the server did not seal for this store (`store`: always give it before acting). */
export const readUndo = (value: unknown, store?: number) => openUndo(value, noticeKey(process.env), Date.now(), store);

/** Shown for an `?error=` value the server did not seal or that has expired: the request failed, but its text is not trusted. */
export const NOTICE_FALLBACK = "Permintaan tidak dapat diproses. Ulangi langkah terakhir.";

/** The text for an `?error=` value: its message when sealed and fresh, the fallback for anything else present, undefined when absent. */
export function readNotice(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  return openNotice(value, noticeKey(process.env), Date.now()) || NOTICE_FALLBACK;
}
