"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { cn } from "cn";

const step = "inline-flex size-11 shrink-0 items-center justify-center text-foreground outline-none transition-colors hover:bg-muted active:bg-muted disabled:opacity-40";

/**
 * A quantity with minus and plus buttons around the real number field, which keeps working on its own without JavaScript.
 * `autoSubmit`: the name of the submit button (`value` of `intent`) to press shortly after the last step (cart lines). A typed number waits for
 * that button or Enter; the field then carries `data-typed`.
 */
export function QuantityInput({ autoSubmit, className, ...props }: Omit<ComponentProps<"input">, "type"> & { autoSubmit?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [typed, setTyped] = useState<string>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const move = (by: 1 | -1) => {
    const el = input.current;
    if (!el) return;
    const before = el.value;
    if (by > 0) el.stepUp();
    else el.stepDown();
    if (el.value === before || !autoSubmit) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const button = el.form?.querySelector<HTMLButtonElement>(`button[name="intent"][value="${autoSubmit}"]`);
      if (button && !button.disabled) el.form!.requestSubmit(button);
    }, 600);
  };
  return (
    <span data-typed={typed !== undefined && typed !== String(props.defaultValue) ? "" : undefined} className={cn("inline-flex min-h-11 w-fit items-stretch overflow-hidden rounded-lg border border-input bg-background has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring", className)}>
      <button type="button" onClick={() => move(-1)} className={step} aria-label="Kurangi jumlah"><MinusIcon aria-hidden className="size-4" /></button>
      <input ref={input} type="number" inputMode="numeric" {...props} onInput={autoSubmit ? (e) => setTyped(e.currentTarget.value) : undefined} className="w-11 [appearance:textfield] bg-transparent text-center text-base font-medium tabular-nums outline-none! [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
      <button type="button" onClick={() => move(1)} className={step} aria-label="Tambah jumlah"><PlusIcon aria-hidden className="size-4" /></button>
    </span>
  );
}
