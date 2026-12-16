import { readNotice } from "@/lib/errors";
import { NoticeMessage } from "./notice-message";

/**
 * Result banner for redirect-based form actions (`?error=` / `?saved=1`).
 * Exactly one `role="alert"` / `role="status"` per page: specs and screen readers both rely on that.
 * `error` is the raw `?error=` value: its text shows only when `withError` sealed it (D-53), anything else shows `NOTICE_FALLBACK`.
 * `alert` is text the page composed itself on the server, never from the URL.
 */
export function Notice({ error, alert, saved, savedText = "Tersimpan." }: { error?: string | string[]; alert?: string; saved?: string | string[]; savedText?: string }) {
  const text = alert ?? readNotice(error);
  if (text) return <NoticeMessage tone="error">{text}</NoticeMessage>;
  if (saved) return <NoticeMessage tone="success">{savedText}</NoticeMessage>;
  return null;
}

/** Legacy class for storefront quantity inputs (content track); seller/admin use `<Input>`/`<NativeSelect>`. */
export const fieldClass = "h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm";
