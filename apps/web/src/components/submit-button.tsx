"use client";

import { Button } from "@/components/ui/button";
import { LoaderCircleIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

/**
 * Submit button with a pending state: label swaps to `pendingText` with a spinner, the control is disabled and `aria-busy`
 * while the Server Action runs, so a slow save never looks like a dead click (UI-8 "button pending state").
 */
export function SubmitButton({ children, pendingText = "Menyimpan…", disabled, ...props }: ComponentProps<typeof Button> & { pendingText?: string }) {
  const { pending, data } = useFormStatus();
  // Several submit buttons in one form (`name`/`value`, e.g. "Simpan draf" and "Simpan & terbitkan"): all are disabled while the
  // action runs, but only the pressed one (its value is in the submitted form data) swaps to the pending label.
  const name = props.name === undefined ? undefined : String(props.name);
  const pressed = !name || !data?.has(name) || data.get(name) === String(props.value ?? "");
  const busy = pending && pressed;
  return (
    <Button type="submit" {...props} disabled={disabled || pending} aria-busy={busy || undefined}>
      {busy ? <><LoaderCircleIcon data-icon="inline-start" aria-hidden className="motion-safe:animate-spin" />{pendingText}</> : children}
    </Button>
  );
}
