"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { LoaderCircleIcon } from "lucide-react";
import { useRef, useState, type ComponentProps } from "react";
import { useFormStatus } from "react-dom";

/**
 * Submit button for destructive actions: a dialog names the object before the form posts (D-88; the browser's own confirm before that).
 * The confirm button repeats the words of the button that asked; `confirmLabel` only when the title uses another verb.
 * `onlyWhen={{ field, equals }}` makes one form confirm only for its destructive branch (e.g. the role
 * select set to "remove"); declarative because server components cannot pass functions to client ones.
 * The server re-validates regardless; this is a guard against slips, not authorization. Without JavaScript the form posts directly.
 */
export function ConfirmSubmit({ message, title, confirmLabel, onlyWhen, children, disabled, ...props }: { message: string; title?: string; confirmLabel?: string; onlyWhen?: { field: string; equals: string } } & ComponentProps<typeof Button>) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const { pending } = useFormStatus();
  return (
    <>
      <Button
        type="submit"
        {...props}
        ref={button}
        disabled={disabled || pending}
        aria-busy={pending || undefined}
        onClick={(e) => {
          if (onlyWhen) {
            const control = e.currentTarget.form?.elements.namedItem(onlyWhen.field);
            const value = control && "value" in control ? String((control as { value: unknown }).value) : undefined;
            if (value !== onlyWhen.equals) return;
          }
          // A field the browser would refuse is shown first; asking about a form that cannot be sent would be one question too many.
          if (e.currentTarget.form && !e.currentTarget.form.reportValidity()) return e.preventDefault();
          e.preventDefault();
          setLabel(confirmLabel ?? (e.currentTarget.getAttribute("aria-label") || e.currentTarget.textContent.trim()));
          setOpen(true);
        }}
      >
        {pending && <LoaderCircleIcon data-icon="inline-start" aria-hidden className="motion-safe:animate-spin" />}
        {children}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title ?? message}
        message={title ? message : undefined}
        confirmLabel={label}
        danger={props.variant !== "default" && props.variant !== undefined}
        onConfirm={() => button.current?.form?.requestSubmit(button.current)}
      />
    </>
  );
}
