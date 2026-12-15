import { DomainError, JobManageError } from "@bukalaris/db";
import { ZodError } from "zod";
import { noticeKey, openNotice, sealNotice } from "./notice-token.mts";

/** User-safe message for expected failures; anything else is rethrown (never swallowed). */
export function userError(err: unknown): string {
  if (err instanceof DomainError || err instanceof JobManageError) return err.message;
  if (err instanceof ZodError) return err.issues[0]?.message ?? "Data tidak valid.";
  throw err;
}

/** The redirect target with the message sealed into `?error=` (D-53): only the server can write a notice a page will show. */
export const withError = (path: string, message: string) =>
  `${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(sealNotice(message, noticeKey(process.env), Date.now()))}`;

/** Shown for an `?error=` value the server did not seal or that has expired: the request failed, but its text is not trusted. */
export const NOTICE_FALLBACK = "Permintaan tidak dapat diproses. Ulangi langkah terakhir.";

/** The text for an `?error=` value: its message when sealed and fresh, the fallback for anything else present, undefined when absent. */
export function readNotice(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  return openNotice(value, noticeKey(process.env), Date.now()) || NOTICE_FALLBACK;
}
