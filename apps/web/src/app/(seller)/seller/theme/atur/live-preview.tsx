"use client";

import { differs } from "@/components/form-guard";
import { cn } from "cn";
import { MonitorIcon, SmartphoneIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

const DEVICES = [["phone", "HP", SmartphoneIcon], ["desktop", "Komputer", MonitorIcon]] as const;
/** Width a computer's page is laid out at; it is then made smaller to fit. */
const DESKTOP = 1280;

/**
 * The store's home beside the form `form`: `children` as saved, and after a change what `render` draws from the unsaved fields. One request at a time;
 * changes made meanwhile are drawn by the next one. `saved` names what is stored: a draft of an earlier state is dropped with it.
 */
export function LivePreview({ form: formId, saved, render, children }: { form: string; saved: string; render: (f: FormData) => Promise<ReactNode>; children: ReactNode }) {
  const [draft, setDraft] = useState<{ of: string; node: ReactNode } | null>(null);
  const [failed, setFailed] = useState(false);
  const [device, setDevice] = useState<(typeof DEVICES)[number][0]>("phone");
  const frame = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  // Every answer renders the page again and brings a new `render`: as a dependency of the effect it would ask for the next drawing, without end.
  const drawn = useEffectEvent((f: FormData) => render(f));

  useEffect(() => {
    const form = document.getElementById(formId);
    if (!(form instanceof HTMLFormElement)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let [busy, again, gone] = [false, false, false];
    const draw = async () => {
      if (busy) return void (again = true);
      busy = true;
      do {
        again = false;
        const f = new FormData(form);
        f.delete("logo"); // a new logo shows in its own field until it is saved
        try {
          const node = await drawn(f);
          if (gone) return;
          setDraft({ of: saved, node });
          setFailed(false);
        } catch {
          if (gone) return;
          setFailed(true);
        }
      } while (again);
      busy = false;
    };
    const later = (e: Event) => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!(e.type === "reset" && e.defaultPrevented)) void draw(); }, 300);
    };
    form.addEventListener("input", later);
    form.addEventListener("reset", later);
    if (differs(form)) void draw(); // changed before the script was ready, or filled in again by the browser
    return () => {
      gone = true;
      clearTimeout(timer);
      form.removeEventListener("input", later);
      form.removeEventListener("reset", later);
    };
  }, [formId, saved]);

  // The page scrolls inside the scaled box, not around it: what sticks to its top and bottom then stays there.
  useEffect(() => {
    const [outer, inner] = [frame.current, screen.current];
    if (!outer || !inner || device === "phone") return;
    const fit = () => {
      const scale = Math.min(1, outer.clientWidth / DESKTOP);
      Object.assign(inner.style, { width: `${DESKTOP}px`, height: `${outer.clientHeight / scale}px`, transform: `scale(${scale})` });
    };
    const seen = new ResizeObserver(fit);
    seen.observe(outer);
    return () => {
      seen.disconnect();
      Object.assign(inner.style, { width: "", height: "", transform: "" });
    };
  }, [device]);

  return (
    <section id="pratinjau" aria-labelledby="pratinjau-judul" className="grid min-w-0 scroll-mt-20 gap-3 min-[72rem]:sticky min-[72rem]:top-20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="pratinjau-judul" className="text-base font-semibold">Pratinjau</h2>
        <div role="group" aria-label="Ukuran layar" className="flex rounded-lg bg-foreground/[0.06] p-1 text-sm noscript:hidden">
          {DEVICES.map(([value, label, Icon]) => (
            <button key={value} type="button" aria-pressed={device === value} onClick={() => setDevice(value)} className={cn("inline-flex min-h-7 items-center gap-1.5 rounded-md px-2.5 font-medium text-muted-foreground transition-colors hover:text-foreground max-sm:min-h-9", device === value && "bg-card text-foreground shadow-xs")}>
              <Icon aria-hidden className="size-4" />{label}
            </button>
          ))}
        </div>
      </div>
      <p aria-live="polite" className={failed ? "text-sm text-destructive" : "sr-only"}>{failed && "Pratinjau belum bisa diperbarui. Isianmu tetap aman."}</p>
      <div ref={frame} className="h-[min(48rem,calc(100dvh-11rem))] overflow-hidden rounded-xl">
        <div ref={screen} role="region" aria-label="Pratinjau toko" tabIndex={0} data-device={device} className={cn("relative h-full overflow-y-auto overscroll-contain rounded-xl", device === "phone" ? "mx-auto max-w-[24.375rem]" : "origin-top-left")}>
          {draft?.of === saved ? draft.node : children}
        </div>
      </div>
    </section>
  );
}
