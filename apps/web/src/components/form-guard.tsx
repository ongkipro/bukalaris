"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { guardBack } from "@/lib/back-guard.mts";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export const lines = (s: string) => s.replace(/\r\n?/g, "\n"); // a stored description has the line ends of a submitted form
/** Compared with what the server rendered, so typing something back, a finished save and a reset all count as unchanged. */
export const fieldDiffers = (el: Element) => {
  if (el instanceof HTMLTextAreaElement) return lines(el.value) !== lines(el.defaultValue);
  if (el instanceof HTMLSelectElement) {
    const options = [...el.options];
    // Without a default the browser itself chooses the first option.
    const first = el.multiple || options.some((o) => o.defaultSelected) ? undefined : options.find((o) => !o.disabled);
    return options.some((o) => o.selected !== (o.defaultSelected || o === first));
  }
  if (!(el instanceof HTMLInputElement) || el.type === "hidden" || el.dataset.savesItself !== undefined) return false; // `CellEdit` saves on its own
  return el.type === "checkbox" || el.type === "radio" ? el.checked !== el.defaultChecked : el.value !== el.defaultValue;
};
export const differs = (form: HTMLFormElement) => [...form.elements].some(fieldDiffers);

/** A link on this page to another starting text (`?mulai=`, new pages) or another theme (`?tema=`): it fills the fields anew. A panel of the page does not. */
const refills = (a: HTMLAnchorElement) => ["mulai", "tema"].some((k) => new URLSearchParams(a.search).get(k) !== new URLSearchParams(location.search).get(k));

/** Where the reader was going: a link of the console, or one step back. */
export type Leaving = { href: string } | "back";

/**
 * While `unsaved()` says so, leaving asks first: the browser in its own words when the page unloads, and `ask` for a link of the console or the back
 * button. A panel of this page (`?panel=`), a new tab and a download leave everything as it is. `panel`: this is such a panel, which any step back closes.
 */
export function useLeaveGuard(unsaved: () => boolean, ask: (to: Leaving) => void, panel = false) {
  const latest = useRef({ unsaved, ask });
  useEffect(() => { latest.current = { unsaved, ask }; });
  // When the back button is heard of, the address is the earlier one already.
  const here = useRef<{ url: string; path: string; state: unknown }>(null);
  const address = `${usePathname()}?${useSearchParams()}`;
  useEffect(() => { here.current = { url: window.location.href, path: window.location.pathname, state: window.history.state }; }, [address]);
  useEffect(() => guardBack((e) => {
    const at = here.current;
    if (!at || (!panel && window.location.pathname === at.path) || !latest.current.unsaved()) return false;
    // The router must not see this step: the address is put in place again and the question comes first.
    e.stopImmediatePropagation();
    window.history.pushState(at.state, "", at.url);
    latest.current.ask("back");
    return true;
  }, panel), [panel]);
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => { if (latest.current.unsaved()) e.preventDefault(); };
    // Before the router sees the click; another site unloads the page.
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.origin !== location.origin || (a.pathname === location.pathname && !refills(a)) || !latest.current.unsaved()) return;
      e.preventDefault();
      e.stopImmediatePropagation(); // nor does a second guard on the page ask again
      a.closest<HTMLElement>("[popover]")?.hidePopover?.(); // the phone's menu lies over everything, the question too
      latest.current.ask({ href: a.pathname + a.search + a.hash });
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, []);
}

/** Inside a form: leaving the page while a field differs from its saved value asks first. `SaveBar` brings it along. */
export function FormGuard() {
  const mark = useRef<HTMLSpanElement>(null);
  const leaving = useRef(false);
  const [to, setTo] = useState<Leaving | null>(null);
  const router = useRouter();
  useLeaveGuard(() => {
    const form = mark.current?.closest("form");
    return !!form && !leaving.current && differs(form);
  }, setTo);
  useEffect(() => {
    const form = mark.current?.closest("form");
    if (!form) return;
    const onSubmit = () => { leaving.current = true; };
    const onInput = () => { leaving.current = false; };
    form.addEventListener("submit", onSubmit);
    form.addEventListener("input", onInput);
    return () => {
      form.removeEventListener("submit", onSubmit);
      form.removeEventListener("input", onInput);
    };
  }, []);
  return (
    <span ref={mark} className="contents">
      <ConfirmDialog
        open={to !== null}
        onOpenChange={(open) => { if (!open) setTo(null); }}
        title="Tinggalkan halaman ini?"
        message="Perubahan yang belum disimpan akan hilang."
        confirmLabel="Tinggalkan"
        onConfirm={() => {
          leaving.current = true;
          if (to === "back") window.history.back();
          else if (to) router.push(to.href);
        }}
      />
    </span>
  );
}
