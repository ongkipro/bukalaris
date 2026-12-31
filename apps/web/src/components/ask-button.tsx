"use client";

import { ConfirmDialog, type Ask } from "@/components/confirm-dialog";
import { NoScript } from "@/components/no-script";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField, useCsrfToken } from "@/lib/auth-csrf-form";
import { LoaderCircleIcon } from "lucide-react";
import { useId, useState, useTransition, type ReactNode } from "react";

/** One action that needs a sentence with it (why an order is held or cancelled): a button, and the question in a dialog (D-88). `action` is bound to the record.
 *  Without JavaScript the same question is a form in a closed native details. */
export function AskButton({ action, label, icon, title, message, ask, danger = false }: { action: (form: FormData) => Promise<unknown>; label: string; icon?: ReactNode; title: string; message?: string; ask: Ask; danger?: boolean }) {
  const csrf = useCsrfToken();
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  return (
    <>
      <Button type="button" variant={danger ? "destructive" : "outline"} className="noscript:hidden" disabled={busy} aria-busy={busy || undefined} onClick={() => setOpen(true)}>
        {busy ? <LoaderCircleIcon data-icon="inline-start" aria-hidden className="motion-safe:animate-spin" /> : icon && <span aria-hidden data-icon="inline-start">{icon}</span>}
        {label}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        message={message}
        ask={ask}
        confirmLabel={label}
        danger={danger}
        onConfirm={(answer) => {
          const form = new FormData();
          form.set(ask.name, answer ?? "");
          if (csrf) form.set("_csrf", csrf);
          start(async () => { await action(form); });
        }}
      />
      <NoScript>
        <PlainAsk action={action} label={label} title={title} message={message} ask={ask} danger={danger} />
      </NoScript>
    </>
  );
}

/** The question of a dialog as a form in a closed native details, for a page without JavaScript. */
export function PlainAsk({ action, label, title, message, ask, danger = false, children }: { action: (form: FormData) => Promise<unknown>; label: string; title: string; message?: string | undefined; ask?: Ask | undefined; danger?: boolean | undefined; children?: ReactNode }) {
  const id = useId();
  return (
    <details>
      <summary className="flex min-h-8 cursor-pointer items-center text-sm font-medium underline underline-offset-4">{label}</summary>
      <form action={action as (form: FormData) => Promise<void>} className="grid gap-2 pt-2">
        <CsrfField />
        {children}
        <p className="text-sm font-medium">{title}</p>
        {message && <p className="text-sm text-muted-foreground">{message}</p>}
        {ask && <Label htmlFor={id}>{ask.label}</Label>}
        {ask && <Textarea id={id} name={ask.name} rows={3} required minLength={ask.minLength ?? 5} maxLength={ask.maxLength ?? 500} placeholder={ask.placeholder} />}
        <Button type="submit" variant={danger ? "destructive" : "outline"} className="justify-self-start">{label}</Button>
      </form>
    </details>
  );
}
