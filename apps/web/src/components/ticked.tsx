"use client";

import { Button } from "@/components/ui/button";
import { useEffect, useRef, useState } from "react";

const boxes = (el: Element | null, name: string) => [...(el?.closest("form")?.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]`) ?? [])];

/** " (3)" on a submit button: how many boxes called `name` are ticked in its form. Nothing without JavaScript; the server refuses an empty choice. */
export function TickedCount({ name }: { name: string }) {
  const at = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    const form = at.current?.closest("form");
    if (!form) return;
    const count = () => setN(boxes(at.current, name).filter((b) => b.checked).length);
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
  }, [name]);
  return <span ref={at}>{n > 0 && ` (${n})`}</span>;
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
