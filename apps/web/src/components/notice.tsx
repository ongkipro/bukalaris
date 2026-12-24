import { CsrfField } from "@/lib/auth-csrf-form";
import { readNotice, readUndo } from "@/lib/errors";
import { isUndo } from "@/lib/notice-token.mts";
import { SubmitButton } from "./submit-button";
import { NoticeMessage } from "./notice-message";

/**
 * Result message for redirect-based form actions (`?error=` / `?saved=1`).
 * Exactly one `role="alert"` / `role="status"` per page: specs and screen readers both rely on that.
 * `error` is the raw `?error=` value: its text shows only when `withError` sealed it (D-53), anything else shows `NOTICE_FALLBACK`.
 * `alert` is text the page composed itself on the server, never from the URL.
 * `undo`: the surface's undo action (`undoAction`). A `?saved=` value sealed by `withUndo` then shows its own sentence with "Urungkan"; the button is a
 * plain form, stays until the next page and is outside the live region, so the sentence is announced once.
 */
export function Notice({ error, alert, saved, savedText = "Tersimpan.", undo }: { error?: string | string[]; alert?: string; saved?: string | string[]; savedText?: string; undo?: ((f: FormData) => Promise<void>) | undefined }) {
  const text = alert ?? readNotice(error);
  if (text) return <NoticeMessage tone="error">{text}</NoticeMessage>;
  if (isUndo(saved)) {
    const done = undo && readUndo(saved);
    if (!done) return null;
    return (
      <div data-notice="undo">
        <NoticeMessage tone="success">{done.message}</NoticeMessage>
        <form action={undo}>
          <CsrfField />
          <input type="hidden" name="undo" value={saved} />
          <SubmitButton variant="ghost" size="sm" pendingText="Mengurungkan…">Urungkan</SubmitButton>
        </form>
      </div>
    );
  }
  // A sentence that asks for a next step stays readable in the page; "Tersimpan." does not need to.
  if (saved) return <NoticeMessage tone="success" toast={savedText.length <= 90}>{savedText}</NoticeMessage>;
  return null;
}

/** Legacy class for storefront quantity inputs (content track); seller/admin use `<Input>`/`<NativeSelect>`. */
export const fieldClass = "h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm";
