"use client";

import { CopyButton } from "@/components/copy-button";
import { SubmitButton } from "@/components/submit-button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { useActionState } from "react";
import { statusLinkAction, type StatusLinkState } from "./actions";

/** The buyer's status link, made when the member asks for it (each one is recorded), then sent or copied. */
export function StatusLink({ orderId }: { orderId: number }) {
  const [state, action] = useActionState<StatusLinkState, FormData>(statusLinkAction.bind(null, orderId), null);
  if (state?.link)
    return (
      <p role="status" className="flex flex-wrap items-center gap-x-2">
        <a href={state.link.chat} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center underline underline-offset-4" data-testid="send-status-link">Kirim tautan status</a>
        <CopyButton value={state.link.url} label="tautan status" />
      </p>
    );
  return (
    <form action={action} className="grid justify-items-start gap-1">
      <CsrfField />
      <SubmitButton variant="outline" size="sm" pendingText="Membuat…">Buat tautan status</SubmitButton>
      {state?.error && <p role="alert" className="text-destructive">{state.error}</p>}
    </form>
  );
}
