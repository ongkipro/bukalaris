"use client";

import { ConfirmSubmit } from "@/components/confirm-submit";
import { CopyButton } from "@/components/copy-button";
import { NoticeMessage } from "@/components/notice-message";
import { SubmitButton } from "@/components/submit-button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { useActionState } from "react";
import { createFeedTokenAction, type FeedTokenState } from "./actions";

/** Issue (or regenerate) the store's feed token; the two feed URLs are shown exactly once, in the action result. */
export function FeedTokenForm({ hasToken }: { hasToken: boolean }) {
  const [state, action] = useActionState<FeedTokenState, FormData>(createFeedTokenAction, null);
  if (state?.urls) {
    return (
      <section role="status" aria-labelledby="feed-once" className="grid min-w-0 gap-3 rounded-lg bg-success-soft p-4">
        <h3 id="feed-once" className="font-medium">URL feed dibuat</h3>
        <p className="text-sm">
          Tempel di Commerce Manager dan Merchant Center. URL <strong>hanya ditampilkan sekali</strong>; kalau hilang, buat ulang token.
        </p>
        <dl className="grid gap-2 text-sm">
          <div className="grid gap-1">
            <dt className="text-muted-foreground">Meta (CSV)</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <code data-testid="feed-url-meta" className="min-w-0 flex-1 rounded-md bg-background p-2 text-xs break-all select-all">{state.urls.meta}</code>
              <CopyButton value={state.urls.meta} label="URL feed Meta" />
            </dd>
          </div>
          <div className="grid gap-1">
            <dt className="text-muted-foreground">Google (RSS XML)</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <code data-testid="feed-url-google" className="min-w-0 flex-1 rounded-md bg-background p-2 text-xs break-all select-all">{state.urls.google}</code>
              <CopyButton value={state.urls.google} label="URL feed Google" />
            </dd>
          </div>
        </dl>
      </section>
    );
  }
  return (
    <form action={action} className="grid gap-2">
      <CsrfField />
      {state?.error && (
        <NoticeMessage tone="error" id="feed-error">{state.error}</NoticeMessage>
      )}
      {hasToken ? (
        <ConfirmSubmit variant="outline" className="justify-self-start" aria-describedby={state?.error ? "feed-error" : undefined} title="Buat ulang token feed?" message="URL lama berhenti bekerja seketika dan harus diganti di Meta dan Google.">Buat ulang token feed</ConfirmSubmit>
      ) : (
        <SubmitButton className="justify-self-start" aria-describedby={state?.error ? "feed-error" : undefined} pendingText="Membuat…">Buat token feed</SubmitButton>
      )}
    </form>
  );
}
