"use client";

import { Input } from "@/components/ui/input";
import { angka, rupiah } from "@/lib/format";
import { useEffect, useRef, useState } from "react";

/** The cost of one variant in the product's own form, with what is left of its price under it while typing. Only the owner's page draws it. */
export function CostField({ variantId, name, price, cost, disabled }: { variantId: number; /** Names the row: "Kaos Polos". */ name: string; price: number; /** Null = not filled in. */ cost: number | null; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(cost === null ? "" : String(cost));
  useEffect(() => {
    const form = input.current?.form;
    const later = () => setTimeout(() => setTyped(input.current?.value ?? "")); // a reset event comes before the field changes
    form?.addEventListener("reset", later);
    return () => form?.removeEventListener("reset", later);
  }, []);
  const digits = typed.trim();
  const left = /^(?:\d{1,13}|\d{1,3}(?:\.\d{3}){1,4})$/.test(digits) ? price - Number(digits.replaceAll(".", "")) : null; // the rule of the service
  const id = `cost_${variantId}`;
  return (
    <span className="grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-x-3 gap-y-1 sm:inline-grid sm:grid-cols-[7rem]">
      <span aria-hidden className="text-left text-xs text-muted-foreground sm:hidden">Harga modal (Rp)</span>
      <Input
        ref={input}
        name={id}
        defaultValue={cost ?? ""}
        onChange={(e) => setTyped(e.target.value)}
        disabled={disabled}
        aria-label={`Harga modal ${name}`}
        aria-describedby={`${id}-margin`}
        inputMode="numeric"
        autoComplete="off"
        maxLength={17}
        className="text-right tabular-nums max-sm:h-11"
      />
      <span id={`${id}-margin`} data-testid="variant-margin" className={`col-span-full text-right text-xs tabular-nums empty:hidden ${left !== null && left < 0 ? "text-destructive" : "text-muted-foreground"}`}>
        {left !== null && `Margin ${left < 0 ? "−" : ""}${rupiah(Math.abs(left))}${price > 0 ? ` · ${left < 0 ? "−" : ""}${angka(Math.round((Math.abs(left) / price) * 100))}%` : ""}`}
      </span>
    </span>
  );
}
