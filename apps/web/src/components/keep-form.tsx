"use client";

import { NoticeMessage } from "@/components/notice-message";
import { CsrfField } from "@/lib/auth-csrf-form";
import { useActionState, useEffect, useRef, type ComponentProps } from "react";

export type KeepFormState = { error?: string };

/**
 * A form that keeps what was typed when its action refuses it. The action answers with `{ error }`, shown at the top, or redirects when it saved.
 * Without JavaScript it posts like any other form.
 */
export function KeepForm({ action, children, ...props }: Omit<ComponentProps<"form">, "action" | "onSubmit" | "onReset"> & { action: (prev: KeepFormState, f: FormData) => Promise<KeepFormState> }) {
  const [state, send] = useActionState(action, {});
  const form = useRef<HTMLFormElement>(null);
  const sending = useRef(false);
  useEffect(() => {
    sending.current = false;
    if (!state.error) return;
    form.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "center" });
    form.current?.dispatchEvent(new Event("input", { bubbles: true })); // still unsaved: SaveBar and FormGuard look again
  }, [state]);
  return (
    <form
      {...props}
      ref={form}
      action={send}
      onSubmit={() => { sending.current = true; }}
      onReset={(e) => { if (sending.current) e.preventDefault(); }} // React empties a form after its action, refused or not
    >
      <CsrfField />
      {state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
      {children}
    </form>
  );
}
