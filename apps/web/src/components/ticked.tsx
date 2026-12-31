"use client";

import { Button, buttonVariants } from "@/components/ui/button";
import { angka, rupiah } from "@/lib/format";
import { cn } from "cn";
import { useEffect, useRef, useState, type RefObject } from "react";

const boxes = (el: Element | null, name: string) => [...(el?.closest("form")?.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]`) ?? [])];

/** How many boxes called `name` are ticked in the form around `at`, and the sum of their `data-idr`. */
function useTicked(at: RefObject<HTMLElement | null>, name: string) {
  const [ticked, setTicked] = useState({ n: 0, idr: 0 });
  useEffect(() => {
    const form = at.current?.closest("form");
    if (!form) return;
    const count = () => {
      const on = boxes(at.current, name).filter((b) => b.checked);
      setTicked({ n: on.length, idr: on.reduce((sum, b) => sum + Number(b.dataset.idr ?? 0), 0) });
    };
    count();
    let after: ReturnType<typeof setTimeout> | undefined;
    const emptied = () => { after = setTimeout(count); }; // the event comes before the boxes are let go
    form.addEventListener("change", count);
    form.addEventListener("reset", emptied);
    return () => {
      clearTimeout(after);
      form.removeEventListener("change", count);
      form.removeEventListener("reset", emptied);
    };
  }, [at, name]);
  return ticked;
}

/** " (3)" on a submit button. Nothing without JavaScript; the server refuses an empty choice. */
export function TickedCount({ name }: { name: string }) {
  const at = useRef<HTMLSpanElement>(null);
  const { n } = useTicked(at, name);
  return <span ref={at}>{n > 0 && ` (${n})`}</span>;
}

/** "3 dipilih · Rp 540.000", from the `data-idr` of the boxes; `note` says what the amount is. With `jumpHref`, sticks above the bottom edge while rows are ticked. */
export function TickedSum({ name, note, jumpHref, jumpLabel }: { name: string; note: string; jumpHref?: string; jumpLabel?: string }) {
  const at = useRef<HTMLDivElement>(null);
  const { n, idr } = useTicked(at, name);
  const content = n > 0 && <>{angka(n)} dipilih · <strong className="font-semibold tabular-nums">{rupiah(idr)}</strong> <span className="block text-xs text-muted-foreground">{note}</span></>;
  if (jumpHref) {
    return (
      <div
        ref={at}
        data-bulk-bar={n > 0 ? "" : undefined}
        className={cn(n === 0 ? "hidden" : "sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-border bg-popover px-4 py-2.5 shadow-xl ring-1 ring-foreground/10")}
      >
        <p role="status" className="min-w-0 text-sm" data-testid="ticked-sum">{content}</p>
        <a href={jumpHref} className={buttonVariants({ size: "sm", className: "shrink-0 max-sm:min-h-11" })}>{jumpLabel ?? "Lanjut"}</a>
      </div>
    );
  }
  return (
    <div ref={at} className={n === 0 ? "hidden" : undefined}>
      <p role="status" className="text-sm empty:hidden" data-testid="ticked-sum">{content}</p>
    </div>
  );
}

/** Ticks every box called `name` in its form, or lets all of them go. */
export function TickAll({ name, label }: { name: string; label: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={(e) => {
        const all = boxes(e.currentTarget, name);
        const on = all.some((b) => !b.checked);
        for (const b of all) b.checked = on;
        all[0]?.dispatchEvent(new Event("change", { bubbles: true }));
      }}
    >
      {label}
    </Button>
  );
}
