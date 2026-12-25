"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { differs, FormGuard } from "@/components/form-guard";
import { useRenewHref } from "@/components/read-only";
import { SubmitButton } from "@/components/submit-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import Link from "next/link";
import { useCallback, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

/**
 * The end of a form: its one save button, which becomes a bar at the bottom of the screen with the first change: "Belum disimpan · Batalkan · Simpan".
 * It is the same button in both, so there is always exactly one and without JavaScript it is simply the button at the end. Leaving asks (`FormGuard`).
 * Put it last inside the `<form>`; the form must be a block or a flex column, because in a grid a sticky child cannot leave its own row.
 * In a store whose subscription ran out the bar is the way to renew instead: the server refuses every save there.
 * A `<select>` in the form needs its saved value as `key`: React does not move its default after a save.
 */
export function SaveBar({ children = "Simpan", pendingText, after }: { children?: ReactNode; pendingText?: string; /** A second way to send the same form, such as "Simpan & terbitkan". Enter still presses the first. */ after?: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const subscribe = useCallback((changed: () => void) => {
    const form = bar.current?.closest("form");
    const later = () => setTimeout(changed); // a reset event comes before the fields change
    form?.addEventListener("input", changed);
    form?.addEventListener("reset", later);
    return () => {
      form?.removeEventListener("input", changed);
      form?.removeEventListener("reset", later);
    };
  }, []);
  const unsaved = useSyncExternalStore(subscribe, () => { const form = bar.current?.closest("form"); return !!form && differs(form); }, () => false);
  const renewHref = useRenewHref();
  if (renewHref) return <div data-testid="save-bar"><Link href={renewHref} className={buttonVariants({ variant: "outline" })}>Perpanjang untuk mengubah</Link></div>;
  return (
    <div ref={bar} data-save-bar data-testid="save-bar" className={cn("flex items-center gap-2", after && "flex-wrap", after && unsaved && "justify-end", unsaved && "sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 rounded-xl bg-popover p-2 pl-4 shadow-xl ring-1 ring-foreground/10 animate-in fade-in-0 slide-in-from-bottom-2 duration-(--motion-panel) ease-(--ease-in-view)")}>
      {unsaved && (
        <>
          {/* No width of its own: it must never make the form wider than a phone. On the narrowest ones the bar itself says it. */}
          <span aria-live="polite" className="w-0 grow truncate text-sm font-medium max-[24rem]:sr-only">Belum disimpan</span>
          <Button variant="ghost" className="ml-auto" onClick={() => setAsking(true)}>Batalkan</Button>
        </>
      )}
      <SubmitButton {...(pendingText && { pendingText })}>{children}</SubmitButton>
      {after}
      <FormGuard />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Buang isian?"
        message="Isi formulir kembali seperti terakhir disimpan."
        cancelLabel="Lanjut isi"
        confirmLabel="Buang"
        onConfirm={() => bar.current?.closest("form")?.reset()}
      />
    </div>
  );
}
