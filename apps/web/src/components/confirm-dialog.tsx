"use client";

import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useId, useRef } from "react";

/** A sentence the service needs with the action (why an order is cancelled): asked in the same dialog. */
export type Ask = { name: string; label: string; placeholder?: string; minLength?: number; maxLength?: number };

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
