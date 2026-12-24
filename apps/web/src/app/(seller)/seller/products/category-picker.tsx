"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { searchTaxonomyAction } from "./taxonomy-actions";

type Category = { id: number; path: string };

/**
 * T-44 (UX-10): Google category of a product. One click takes the deterministic suggestion; "Cari kategori" opens a searchable
 * dialog over the reference taxonomy. The chosen id travels in a hidden field; the server reads the path from the taxonomy.
 */
export function CategoryPicker({ initial, suggestion }: { initial: Category | null; suggestion: Category | null }) {
  const [selected, setSelected] = useState<Category | null>(initial);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; hits: Category[] | "error" } | null>(null);
  const [pending, startTransition] = useTransition();
  const statusId = useId();
  const field = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const t = setTimeout(
      () =>
        startTransition(async () => {
          try {
            setFound({ q, hits: await searchTaxonomyAction(q) });
          } catch {
            setFound({ q, hits: "error" }); // expired session or a server error: say so in the dialog, keep the page
          }
        }),
      250,
    );
    return () => clearTimeout(t);
  }, [query]);
  // Results of an older query are never shown for a shorter or different one.
  const result = query.trim().length >= 2 && found?.q === query.trim() ? found.hits : null;
  const hits = Array.isArray(result) ? result : null;
  const status = pending
    ? "Mencari…"
    : result === "error"
      ? "Pencarian gagal. Muat ulang halaman lalu coba lagi."
      : hits === null
        ? "Ketik minimal 2 huruf."
        : hits.length === 0
          ? "Tidak ada kategori yang cocok."
          : `${hits.length} kategori ditemukan.`;

  // "Batalkan" of the form; its own field goes back by itself.
  useEffect(() => {
    const form = field.current?.form;
    const back = (e: Event) => { if (!e.defaultPrevented) setSelected(initial); };
    form?.addEventListener("reset", back);
    return () => form?.removeEventListener("reset", back);
  }, [initial]);

  const choose = (c: Category | null, fromDialog = false) => {
    setSelected(c);
    if (field.current) {
      field.current.value = String(c?.id ?? "");
      field.current.dispatchEvent(new Event("input", { bubbles: true })); // the save bar listens to it
    }
    setOpen(false);
    // The suggestion and clear buttons disappear once used: keep keyboard focus on the picker (the dialog restores its own trigger).
    if (!fromDialog) requestAnimationFrame(() => searchButton.current?.focus());
  };

  return (
    <div className="grid gap-2" data-testid="category-picker">
      <span className="text-sm font-medium" id={`${statusId}-label`}>Kategori Google</span>
      <input ref={field} type="text" hidden readOnly name="googleCategoryId" defaultValue={initial?.id ?? ""} />
      <p className="text-sm break-words" aria-labelledby={`${statusId}-label`} aria-live="polite" data-testid="category-selected">
        {selected ? (
          <>
            {selected.path} <span className="font-mono text-xs text-muted-foreground tabular-nums">#{selected.id}</span>
          </>
        ) : (
          <span className="text-muted-foreground">Belum dipilih</span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {suggestion && suggestion.id !== selected?.id && (
          <Button type="button" variant="secondary" size="sm" className="h-auto min-h-7 max-w-full py-1 text-left whitespace-normal" onClick={() => choose(suggestion)} data-testid="category-use-suggestion">
            Pakai saran: {suggestion.path.split(" > ").at(-1)}
          </Button>
        )}
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger render={<Button ref={searchButton} type="button" variant="outline" size="sm" />}>Cari kategori</DialogTrigger>
          <DialogContent className="max-h-[85dvh] grid-rows-[auto_auto_minmax(0,1fr)] sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Pilih kategori Google</DialogTitle>
              <DialogDescription>Cari dalam bahasa Inggris, misalnya “shirts”, atau nomor kategori.</DialogDescription>
            </DialogHeader>
            <Input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari kategori…"
              aria-label="Cari kategori Google"
              aria-describedby={`${statusId}-status`}
              maxLength={100}
            />
            <div className="min-h-0 overflow-y-auto">
              <p id={`${statusId}-status`} className="py-2 text-sm text-muted-foreground" aria-live="polite">
                {status}
              </p>
              {!pending && hits && hits.length > 0 && (
                <ul className="grid gap-1" data-testid="category-results">
                  {hits.map((h) => (
                    <li key={h.id}>
                      <button
                        type="button"
                        onClick={() => choose({ id: h.id, path: h.path }, true)}
                        className="w-full rounded-md px-2 py-1.5 text-left text-sm break-words hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                      >
                        {h.path} <span className="font-mono text-xs text-muted-foreground tabular-nums">#{h.id}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </DialogContent>
        </Dialog>
        {selected && (
          <Button type="button" variant="ghost" size="sm" onClick={() => choose(null)}>
            Hapus kategori
          </Button>
        )}
      </div>
    </div>
  );
}
