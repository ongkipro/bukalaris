"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const lines = (s: string) => s.replace(/\r\n?/g, "\n"); // a stored description has the line ends of a submitted form
/** Compared with what the server rendered, so typing something back, a finished save and a reset all count as unchanged. */
export const differs = (form: HTMLFormElement) =>
  [...form.elements].some((el) => {
    if (el instanceof HTMLTextAreaElement) return lines(el.value) !== lines(el.defaultValue);
    if (el instanceof HTMLSelectElement) {
      const options = [...el.options];
      // Without a default the browser itself chooses the first option.
      const first = el.multiple || options.some((o) => o.defaultSelected) ? undefined : options.find((o) => !o.disabled);
      return options.some((o) => o.selected !== (o.defaultSelected || o === first));
    }
    if (!(el instanceof HTMLInputElement) || el.type === "hidden") return false;
    return el.type === "checkbox" || el.type === "radio" ? el.checked !== el.defaultChecked : el.value !== el.defaultValue;
  });

/**
 * While `unsaved()` says so, leaving asks first: the browser in its own words when the page unloads, and `ask` with the address for a link of the console.
 * A panel of this page (`?panel=`), a new tab and a download leave everything as it is.
 */
export function useLeaveGuard(unsaved: () => boolean, ask: (href: string) => void) {
  const latest = useRef({ unsaved, ask });
  useEffect(() => { latest.current = { unsaved, ask }; });
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => { if (latest.current.unsaved()) e.preventDefault(); };
    // Before the router sees the click; another site unloads the page.
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.origin !== location.origin || a.pathname === location.pathname || !latest.current.unsaved()) return;
      e.preventDefault();
      e.stopImmediatePropagation(); // nor does a second guard on the page ask again
      latest.current.ask(a.pathname + a.search + a.hash);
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
  const [href, setHref] = useState<string | null>(null);
  const router = useRouter();
  useLeaveGuard(() => {
    const form = mark.current?.closest("form");
    return !!form && !leaving.current && differs(form);
  }, setHref);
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
        open={href !== null}
        onOpenChange={(open) => { if (!open) setHref(null); }}
        title="Tinggalkan halaman ini?"
        message="Perubahan yang belum disimpan akan hilang."
        confirmLabel="Tinggalkan"
        onConfirm={() => {
          leaving.current = true;
          if (href) router.push(href);
        }}
      />
    </span>
  );
}
