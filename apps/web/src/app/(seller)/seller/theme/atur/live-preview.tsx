"use client";

import { differs } from "@/components/form-guard";
import { StatusBadge } from "@/components/status-badge";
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
  const [pending, setPending] = useState(false);
  const [dirtyState, setDirtyState] = useState<{ of: string; dirty: boolean }>({ of: saved, dirty: false });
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
    const syncDirty = () => setDirtyState({ of: saved, dirty: differs(form) });
    const draw = async () => {
      if (busy) return void (again = true);
      busy = true;
      setPending(true);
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
      if (!gone) setPending(false);
    };
    const later = (e: Event) => {
      if (e.type === "reset") setTimeout(() => { if (!e.defaultPrevented && !gone) syncDirty(); });
      else syncDirty();
      clearTimeout(timer);
      timer = setTimeout(() => { if (!(e.type === "reset" && e.defaultPrevented)) void draw(); }, 300);
    };
    form.addEventListener("input", later);
    form.addEventListener("reset", later);
    if (differs(form)) {
      syncDirty();
      void draw(); // changed before the script was ready, or filled in again by the browser
    }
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

  const dirty = dirtyState.of === saved && dirtyState.dirty;
  return (
    <section id="pratinjau" aria-labelledby="pratinjau-judul" className="grid min-w-0 scroll-mt-20 gap-3 min-[72rem]:sticky min-[72rem]:top-20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="pratinjau-judul" className="text-base font-semibold">Pratinjau</h2>
          {dirty && <StatusBadge label="Belum disimpan" tone="warning" />}
          <span aria-live="polite" className={pending ? "text-xs text-muted-foreground" : "sr-only"}>{pending && "Memperbarui…"}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="#beranda" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline min-[72rem]:hidden">Kembali ke pengaturan</a>
          <div role="group" aria-label="Ukuran layar" className="flex rounded-lg bg-foreground/[0.06] p-1 text-sm noscript:hidden">
            {DEVICES.map(([value, label, Icon]) => (
              <button key={value} type="button" aria-pressed={device === value} onClick={() => setDevice(value)} className={cn("inline-flex min-h-7 items-center gap-1.5 rounded-md px-2.5 font-medium text-muted-foreground transition-colors hover:text-foreground max-sm:min-h-11", device === value && "bg-card text-foreground shadow-xs")}>
                <Icon aria-hidden className="size-4" />{label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p aria-live="polite" className={failed ? "text-sm text-destructive" : "sr-only"}>{failed && "Pratinjau belum bisa diperbarui. Isianmu tetap aman."}</p>
      <div ref={frame} className={cn("h-[min(48rem,calc(100dvh-11rem))] overflow-hidden rounded-xl", pending && "opacity-75 transition-opacity motion-reduce:transition-none")}>
        <div ref={screen} role="region" aria-label="Pratinjau toko" tabIndex={0} data-device={device} className={cn("relative h-full overflow-y-auto overscroll-contain rounded-xl", device === "phone" ? "mx-auto max-w-[24.375rem]" : "origin-top-left")}>
          {draft?.of === saved ? draft.node : children}
        </div>
      </div>
    </section>
  );
}

/** Width toggle (`HP` / `Komputer`) for standalone preview pages without a live form. */
export function PreviewDevice({ label = "Ukuran layar", defaultDevice = "desktop", children }: { label?: string; defaultDevice?: (typeof DEVICES)[number][0]; children: ReactNode }) {
  const [device, setDevice] = useState<(typeof DEVICES)[number][0]>(defaultDevice);
  return (
    <div className="grid min-w-0 gap-3">
      <div className="hidden justify-end sm:flex noscript:hidden">
        <div role="group" aria-label={label} className="flex rounded-lg bg-foreground/[0.06] p-1 text-sm">
          {DEVICES.map(([value, text, Icon]) => (
            <button key={value} type="button" aria-pressed={device === value} onClick={() => setDevice(value)} className={cn("inline-flex min-h-8 items-center gap-1.5 rounded-md px-2.5 font-medium text-muted-foreground transition-colors hover:text-foreground max-md:min-h-11", device === value && "bg-card text-foreground shadow-xs")}>
              <Icon aria-hidden className="size-4" />{text}
            </button>
          ))}
        </div>
      </div>
      <div className={cn("min-w-0", device === "phone" && "mx-auto w-full max-w-[24.375rem]")}>
        {children}
      </div>
    </div>
  );
}
