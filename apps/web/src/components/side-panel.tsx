"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { fieldDiffers, lines, useLeaveGuard, type Leaving } from "@/components/form-guard";
import { NoScript } from "@/components/no-script";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { XIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

const PARAM = "panel";
const FIELD = "input:not([type=hidden],:disabled),select:not(:disabled),textarea:not(:disabled)";

/** Moves the address without asking the server again; the router keeps `useSearchParams` in step. A result of an earlier save belongs to the page before. */
function setPanel(name: string | null) {
  const url = new URL(window.location.href);
  for (const key of [PARAM, "saved", "error"]) url.searchParams.delete(key);
  if (name) url.searchParams.set(PARAM, name);
  window.history[name ? "pushState" : "replaceState"](null, "", url);
}

/**
 * D-88: adding and editing happen beside the list, not in a card that folds out inside another card. The open panel is part of the address
 * (`?panel=<name>`): it can be linked (Ctrl/⌘ K does), the back button closes it, and an action that redirects without the parameter closes it too.
 * With `trigger` the content is already on the page and opens at once; without it the page renders the panel only for its own `?panel=` (editing one of
 * many rows). A form inside: `<form className={panelFormClass}><PanelBody>…</PanelBody><PanelFooter>…</PanelFooter></form>`, with errors returned in
 * place (`useActionState`) so nothing typed is lost. Once a value differs, Escape, the X, the back button and a link ask "Buang isian?", and a click
 * beside the panel does nothing (D-103). Closing gives the focus back to the button that opened it or to the row marked `current`. Without JavaScript the
 * content is a plain section of the page.
 */
export function SidePanel({ name, title, description, trigger, triggerVariant = "default", triggerSize = "default", wide = false, children }: { name: string; title: string; description?: ReactNode; trigger?: ReactNode; triggerVariant?: "default" | "outline" | "ghost" | "link"; triggerSize?: "default" | "sm" | "xs"; wide?: boolean; children: ReactNode }) {
  const open = useSearchParams().get(PARAM) === name;
  const router = useRouter();
  const popup = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const typed = useRef<"no" | "yes" | "sent">("no");
  /** What a text field held before it was typed in: React moves the default of a controlled field along with its value, so the default alone cannot tell. */
  const before = useRef(new Map<HTMLInputElement | HTMLTextAreaElement, string>());
  const chosen = useRef("");
  const hidden = () => [...(popup.current?.querySelectorAll<HTMLInputElement>("input[type=hidden]") ?? [])].map((el) => el.value).join("\n");
  const refused = () => typed.current === "sent" && !!popup.current?.querySelector("form [role=alert]");
  /** What was sent counts as saved, unless the answer in the panel is an error. Something typed and taken away again is not a change. */
  const dirty = () => refused() || (typed.current === "yes" && (
    [...before.current].some(([el, value]) => el.isConnected && lines(el.value) !== lines(value)) || hidden() !== chosen.current || [...(popup.current?.querySelectorAll(FIELD) ?? [])].some(fieldDiffers)
  ));
  const onType = (el: EventTarget) => {
    if (typed.current !== "yes" && !refused()) {
      before.current.clear();
      chosen.current = hidden();
    }
    typed.current = "yes";
    if ((el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !["checkbox", "radio", "file"].includes(el.type))) && !before.current.has(el)) before.current.set(el, el.defaultValue);
  };
  /** How the reader wanted to leave while something was typed. */
  const [leaving, setLeaving] = useState<"close" | Leaving | null>(null);
  useLeaveGuard(() => open && dirty(), setLeaving, true);
  useEffect(() => {
    if (!open) return;
    typed.current = "no";
    opener.current = document.querySelector<HTMLElement>('tr[aria-current="true"] :is(a, button)') ?? opener.current;
  }, [open]);
  const leave = () => {
    typed.current = "no";
    if (leaving === "back") window.history.back();
    else if (leaving === "close") setPanel(null);
    else if (leaving) router.push(leaving.href);
  };
  return (
    <>
      {trigger && (
        <a
          href={`?${PARAM}=${encodeURIComponent(name)}`}
          aria-haspopup="dialog"
          className={buttonVariants({ variant: triggerVariant, size: triggerSize })}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            opener.current = e.currentTarget;
            setPanel(name);
          }}
        >
          {trigger}
        </a>
      )}
      <Sheet
        open={open}
        onOpenChange={(next, details) => {
          if (next) return;
          if (dirty()) {
            details.cancel();
            if (details.reason !== "outside-press") setLeaving("close");
            return;
          }
          setPanel(null);
        }}
      >
        <SheetContent showCloseButton={false} ref={popup} initialFocus={(by) => (by !== "touch" && popup.current?.querySelector<HTMLElement>(FIELD)) || true} finalFocus={() => (opener.current?.isConnected ? opener.current : true)} className={cn("gap-0", wide && "sm:max-w-2xl")} onInputCapture={(e) => onType(e.target)} onSubmit={() => { typed.current = "sent"; }}>
          <header className="flex items-start gap-3 border-b px-5 py-4">
            <div className="grid min-w-0 flex-1 gap-1">
              <SheetTitle className="text-lg font-semibold text-balance">{title}</SheetTitle>
              {description && <SheetDescription className="text-pretty">{description}</SheetDescription>}
            </div>
            <SheetClose render={<Button variant="ghost" size="icon" className="-mr-2 shrink-0 max-sm:size-11" />}>
              <XIcon aria-hidden />
              <span className="sr-only">Tutup</span>
            </SheetClose>
          </header>
          {children}
          <ConfirmDialog open={leaving !== null} onOpenChange={(next) => { if (!next) setLeaving(null); }} title="Buang isian?" message="Yang sudah kamu ketik di panel ini akan hilang." cancelLabel="Lanjut isi" confirmLabel="Buang" onConfirm={leave} />
        </SheetContent>
      </Sheet>
      {open && (
        <NoScript>
          <section className="grid gap-4 border-t pt-6">
            <h2 className="text-base font-semibold">{title}</h2>
            {children}
          </section>
        </NoScript>
      )}
    </>
  );
}
