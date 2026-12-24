"use client";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { useCsrfToken } from "@/lib/auth-csrf-form";
import { angka } from "@/lib/format";
import { cn } from "cn";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { saveStockAction } from "./actions";

/**
 * The stock of one row, changed where it is read (P-08). The form opens over the list, so no row moves, and afterwards the row says "3 jadi 8". `children`
 * are the server's own fields (`StockFields`), the same as on the page a browser without JavaScript gets from the link.
 */
export function StockEdit({ variantId, name, stock, lowLimit = 0, href, keep, children }: { variantId: number; name: string; stock: number; lowLimit?: number; href: string; /** The tab holds only rows in this state: the row stays until the next visit, so its answer can be read. */ keep: boolean; children: ReactNode }) {
  const csrf = useCsrfToken();
  const form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const [done, setDone] = useState<{ before: number; after: number; seen: number }>();
  // An older answer is forgotten once the server draws a number of its own.
  const now = done && (keep ? done.seen === stock : done.after === stock || done.seen === stock) ? done : undefined;
  const current = now?.after ?? stock;
  return (
    <span className="inline-flex items-center justify-end gap-1 tabular-nums">
      {now && now.before !== now.after && <span role="status" className="text-xs text-muted-foreground">{angka(now.before)} jadi<span className="sr-only"> {angka(now.after)}</span></span>}
      <Popover open={open} onOpenChange={(next) => { setOpen(next); setError(""); }}>
        <PopoverTrigger
          nativeButton={false}
          render={<a href={href} aria-label={`Ubah stok ${name}, sekarang ${angka(current)}`} className={cn("-mr-2 inline-flex min-h-8 min-w-10 items-center justify-end rounded-md px-2 font-semibold ring-inset hover:bg-background hover:ring-1 hover:ring-input max-sm:min-h-11", current === 0 ? "text-destructive" : current <= lowLimit && "text-warning")} />}
          onClick={(e) => e.preventDefault()}
        >
          <span data-testid="stock">{current}</span>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-4">
          <form
            ref={form}
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (busy) return;
              const data = new FormData(e.currentTarget);
              data.set("seen", String(current));
              if (csrf) data.set("_csrf", csrf);
              start(async () => {
                const result = await saveStockAction(variantId, keep, data).catch(() => ({ error: "Belum tersimpan. Coba lagi." }));
                if ("error" in result) {
                  setError(result.error);
                  if ("stock" in result && result.stock !== undefined) setDone({ before: result.stock, after: result.stock, seen: stock });
                  return;
                }
                setDone({ ...result, seen: stock });
                setOpen(false);
              });
            }}
          >
            <PopoverTitle className="truncate" title={name}>{name}</PopoverTitle>
            {children}
            {error && <p role="alert" className="text-destructive">{error}</p>}
            <Button type="submit" disabled={busy} aria-busy={busy || undefined} className="max-sm:h-11">{busy ? "Menyimpan…" : "Simpan"}</Button>
          </form>
        </PopoverContent>
      </Popover>
    </span>
  );
}
