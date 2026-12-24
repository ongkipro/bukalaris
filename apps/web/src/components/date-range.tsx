"use client";

import { daysText } from "@/components/charts/geometry.mts";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeftIcon, CalendarIcon, ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

/**
 * The period of a page: one button that prints the period with its dates (WIB) at every width, and opens the page's presets with two dates below them.
 * Links and a GET form in a `<details>`, so it works without JavaScript; with it, Escape and a click elsewhere close it. The server checks the range, the
 * inputs only help. `current` is the value of a preset, anything else means the dates themselves.
 */
export function DateRange({ action, presets, current, from, to, today, maxDays, keep = [] }: { action: string; presets: readonly { value: string; label: string; href: string }[]; current: string; /** First and last day in force, "2026-12-01"; empty without a period. */ from: string; to: string; today: string; maxDays?: number; /** Other parts of the address the form keeps. */ keep?: readonly (readonly [name: string, value: string])[] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: PointerEvent | KeyboardEvent) => {
      const el = ref.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        el.querySelector("summary")?.focus();
      } else if (el.contains(e.target as Node)) return;
      el.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  const preset = presets.find((p) => p.value === current)?.label;
  return (
    <details ref={ref} className="relative min-w-0 max-w-full text-sm">
      <summary data-testid="period-open" className={buttonVariants({ variant: "outline", className: "max-w-full cursor-pointer list-none [&::-webkit-details-marker]:hidden" })}>
        <CalendarIcon data-icon="inline-start" aria-hidden />
        <span className="truncate" data-testid="period-range">
          <span className="sr-only">Periode: </span>{preset}{preset && from && " · "}
          {from && <span className="font-normal text-muted-foreground tabular-nums">{daysText(from, to, today)} WIB</span>}
        </span>
        <ChevronDownIcon data-icon="inline-end" aria-hidden className="opacity-60" />
      </summary>
      <div className="absolute top-full left-0 z-20 mt-2 grid w-80 max-w-[calc(100vw-2rem)] gap-4 rounded-xl bg-popover p-4 shadow-lg ring-1 ring-foreground/10">
        <nav aria-label="Periode" className="grid grid-cols-2 gap-1 border-b pb-3">
          {presets.map((p) => (
            <Link key={p.value} href={p.href} aria-current={p.value === current ? "page" : undefined} onClick={() => { if (ref.current) ref.current.open = false; }} className="flex min-h-9 items-center rounded-md px-3 font-medium hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground max-sm:min-h-11">{p.label}</Link>
          ))}
        </nav>
        <form method="get" action={action} aria-label="Rentang tanggal" className="grid gap-4">
          {keep.map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <div className="grid grid-cols-2 gap-3 max-[22rem]:grid-cols-1">
            <div className="grid gap-2">
              <Label htmlFor="range-from">Dari</Label>
              <Input key={from} id="range-from" name="from" type="date" required max={today} defaultValue={from} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="range-to">Sampai</Label>
              <Input key={to} id="range-to" name="to" type="date" required max={today} defaultValue={to} />
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">{maxDays && `Paling lama ${maxDays} hari`}</p>
            <button type="submit" className={buttonVariants()}>Terapkan</button>
          </div>
        </form>
      </div>
    </details>
  );
}

/** From one day of a chart back to the period it was opened from. */
export const BackTo = ({ href, label }: { href: string; label: string }) => (
  <Link href={href} data-testid="period-back" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline max-sm:min-h-11 sm:mr-auto">
    <ArrowLeftIcon aria-hidden className="size-4" />Kembali ke {label}
  </Link>
);
