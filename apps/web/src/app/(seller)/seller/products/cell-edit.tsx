"use client";

import { Input } from "@/components/ui/input";
import { useCsrfToken } from "@/lib/auth-csrf-form";
import { angka, rupiah } from "@/lib/format";
import { cn } from "cn";
import { LoaderCircleIcon } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { saveCellAction } from "./cell-actions";

/**
 * A price or a stock changed where it is read (P-03): click, type, and Enter or leaving the field saves it, because a phone keypad may have no Enter; Escape
 * puts the old number back. The number the seller saw goes along, so one that moved meanwhile is shown and not overwritten. Without JavaScript the number is plain text and the product's own form changes it.
 */
export function CellEdit({ field, name, productId, variantId, value, className }: { field: "price" | "stock"; /** Names the row: "Kaos Polos". */ name: string; productId: number; variantId: number; value: number; className?: string }) {
  const csrf = useCsrfToken();
  const button = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, start] = useTransition();
  const note = useRef<HTMLSpanElement>(null);
  const word = field === "price" ? "Harga" : "Stok";
  const shown = field === "price" ? rupiah(value) : angka(value);
  // The number's button exists again only after the render that takes the field away.
  const refocus = useRef(false);
  useEffect(() => {
    if (draft !== null || !refocus.current) return;
    refocus.current = false;
    button.current?.focus();
  }, [draft]);
  const close = () => {
    refocus.current = true;
    setDraft(null);
  };
  /** `left`: the seller is somewhere else already, so the focus stays there and a refusal comes into view. */
  const save = (left = false) => {
    if (busy || draft === null) return;
    const form = new FormData();
    if (csrf) form.set("_csrf", csrf);
    form.set("variantId", String(variantId));
    form.set(`seen_${field}_${variantId}`, String(value));
    form.set(`${field}_${variantId}`, draft);
    start(async () => {
      const result = await saveCellAction(productId, form).catch(() => ({ error: "Belum tersimpan. Coba lagi." }) as Awaited<ReturnType<typeof saveCellAction>>);
      if (result.error) {
        setMessage(result.error);
        if (left) requestAnimationFrame(() => note.current?.scrollIntoView({ block: "center" }));
        return;
      }
      const now = result.moved?.[0]?.[field];
      setMessage(now === undefined ? "" : `Sudah berubah jadi ${field === "price" ? rupiah(now) : angka(now)}.`);
      if (left) setDraft(null);
      else close();
    });
  };
  return (
    <span className={cn("inline-grid justify-items-end", className)}>
      {draft === null ? (
        <button
          ref={button}
          type="button"
          aria-label={`Ubah ${word.toLowerCase()} ${name}, sekarang ${shown}`}
          onClick={() => { setDraft(String(value)); setMessage(""); }}
          className="-mr-2 inline-flex min-h-8 cursor-text items-center rounded-md px-2 tabular-nums ring-inset hover:bg-background hover:ring-1 hover:ring-input max-sm:min-h-11 max-sm:min-w-11 noscript:pointer-events-none"
        >
          {shown}
        </button>
      ) : (
        <span className="relative -mr-2 block">
          <Input
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            data-saves-itself
            onBlur={() => {
              if (busy || refocus.current) return; // Escape: a browser may report the field it removes as left
              if (draft === String(value)) setDraft(null);
              else save(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); save(); }
              if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setMessage(""); close(); }
            }}
            readOnly={busy}
            aria-busy={busy || undefined}
            aria-label={`${word} ${name}`}
            aria-invalid={!!message || undefined}
            inputMode="numeric"
            enterKeyHint="done"
            autoComplete="off"
            className={cn("h-8 px-2 text-right tabular-nums max-sm:h-11", field === "price" ? "w-32" : "w-20")}
          />
          {busy && <LoaderCircleIcon aria-hidden className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground motion-safe:animate-spin" />}
        </span>
      )}
      <span ref={note} role="status" className="max-w-40 text-right text-xs whitespace-normal text-destructive empty:hidden">{message}</span>
    </span>
  );
}
