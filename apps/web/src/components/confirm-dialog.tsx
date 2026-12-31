"use client";

import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useId, useRef, type RefObject } from "react";

/** A sentence the service needs with the action (why an order is cancelled): asked in the same dialog. */
export type Ask = { name: string; label: string; placeholder?: string; minLength?: number; maxLength?: number; /** Ready answers; a click puts one in the field, where it can still be changed. */ choices?: readonly string[] };

/** Ready answers above a text field: a click puts one in the field, where it can still be changed. */
export const ReadyAnswers = ({ choices, field }: { choices: readonly string[]; field: RefObject<HTMLTextAreaElement | null> }) => (
  <div role="group" aria-label="Alasan siap pakai" className="flex flex-wrap gap-2">
    {choices.map((c) => <Button key={c} type="button" variant="outline" size="sm" className="max-sm:h-11" onClick={() => { if (field.current) { field.current.value = c; field.current.focus(); } }}>{c}</Button>)}
  </div>
);

/** One question before an action that is hard to undo (D-88): it names the object, the safe answer has the focus, Escape is `cancelLabel`. */
export function ConfirmDialog({ open, onOpenChange, title, message, cancelLabel = "Batal", confirmLabel, danger = true, ask, onConfirm }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; message?: string; cancelLabel?: string; confirmLabel: string; danger?: boolean; ask?: Ask; onConfirm: (answer?: string) => void }) {
  const id = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const answer = useRef<HTMLTextAreaElement>(null);
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent initialFocus={ask ? answer : cancel}>
        <div className="grid gap-1.5">
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {message && <AlertDialogDescription>{message}</AlertDialogDescription>}
        </div>
        {ask && (
          <div className="grid gap-2">
            <Label htmlFor={id}>{ask.label}</Label>
            {ask.choices && <ReadyAnswers choices={ask.choices} field={answer} />}
            <Textarea ref={answer} id={id} rows={3} required minLength={ask.minLength ?? 5} maxLength={ask.maxLength ?? 500} placeholder={ask.placeholder} />
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogClose render={<Button ref={cancel} variant="outline" className="max-sm:h-11" />}>{cancelLabel}</AlertDialogClose>
          <Button
            data-confirm=""
            variant={danger ? "destructive" : "default"}
            className="max-sm:h-11"
            onClick={() => {
              if (!open) return; // the second click of a double click lands while the dialog closes
              if (answer.current && !answer.current.reportValidity()) return;
              const typed = answer.current?.value.trim();
              onOpenChange(false);
              onConfirm(typed);
            }}
          >
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
