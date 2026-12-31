"use client";

import { Nothing } from "@/components/console-section";
import { Thumb } from "@/components/thumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";

export type CollectionProduct = { id: number; title: string; /** Its status, when it is not on sale. */ note: string | null; cover: string | null };
const FOUND = 8;

/**
 * The products of a collection in the order the store shows them (P-09). The order travels as one field with the rest of the form. Without JavaScript the
 * same buttons send the form with the one change they stand for, and the search is a list to choose from.
 */
export function ProductOrder({ initial, products, write }: { initial: number[]; products: CollectionProduct[]; write: boolean }) {
  const field = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const pressed = useRef<HTMLButtonElement>(null);
  const [ids, setIds] = useState(initial);
  const [q, setQ] = useState("");
  const [said, setSaid] = useState("");
  // A row that moved may have taken the focus off its button.
  useEffect(() => { pressed.current?.focus(); pressed.current = null; }, [ids]);
  useEffect(() => {
    const form = field.current?.form;
    const back = () => { setIds(initial); setQ(""); };
    form?.addEventListener("reset", back);
    return () => form?.removeEventListener("reset", back);
  }, [initial]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const change = (e: MouseEvent | null, next: number[], message: string) => {
    e?.preventDefault(); // without scripts the button sends the form
    setIds(next);
    setSaid(message);
    if (!field.current) return;
    field.current.value = next.join(",");
    field.current.dispatchEvent(new Event("input", { bubbles: true })); // the save bar listens to it
  };
  const move = (e: MouseEvent<HTMLButtonElement>, at: number, by: -1 | 1) => {
    const next = [...ids];
    const other = next[at + by];
    if (other === undefined) return e.preventDefault();
    pressed.current = e.currentTarget;
    [next[at], next[at + by]] = [other, next[at]!];
    change(e, next, `${byId.get(ids[at]!)?.title} sekarang urutan ${at + by + 1} dari ${ids.length}.`);
  };
  const rest = products.filter((p) => !ids.includes(p.id));
  const wanted = q.trim().toLowerCase();
  const found = wanted ? rest.filter((p) => p.title.toLowerCase().includes(wanted)) : [];
  const title = (p: CollectionProduct) => <span className="min-w-0 flex-1 text-sm break-words">{p.title}{p.note && <span className="text-muted-foreground"> ({p.note})</span>}</span>;
  return (
    <div className="grid gap-4">
      <input ref={field} type="text" hidden readOnly name="productIds" defaultValue={initial.join(",")} />
      {write && rest.length > 0 && (
        <div className="grid gap-2">
          <Input
            ref={search}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault(); // Enter here would save the collection
              const [first] = found;
              if (first) { change(null, [...ids, first.id], `${first.title} ditambahkan.`); setQ(""); }
            }}
            aria-label="Cari produk"
            placeholder="Cari produk untuk ditambahkan"
            maxLength={100}
            autoComplete="off"
            className="noscript:hidden"
          />
          <p role="status" className="text-xs text-muted-foreground empty:hidden">{wanted && (found.length > FOUND ? `${found.length} produk cocok, ${FOUND} teratas ditampilkan` : found.length ? "" : "Tidak ada produk yang cocok")}</p>
          {found.length > 0 && (
            <ul aria-label="Hasil pencarian" className="grid gap-1">
              {found.slice(0, FOUND).map((p) => (
                <li key={p.id}>
                  <button type="button" aria-label={`Tambahkan ${p.title}`} onClick={() => { change(null, [...ids, p.id], `${p.title} ditambahkan.`); search.current?.focus(); }} className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-muted">
                    <Thumb seed={p.id} src={p.cover} />
                    {title(p)}
                    <PlusIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="hidden items-center gap-2 noscript:flex">
            <NativeSelect name="add" aria-label="Produk untuk ditambahkan" defaultValue="">
              <option value="">Pilih produk</option>
              {rest.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </NativeSelect>
            <Button type="submit" variant="outline">Tambahkan</Button>
          </div>
        </div>
      )}
      {ids.length === 0 ? (
        <Nothing>{write && rest.length > 0 ? "Belum ada produk. Cari di atas untuk menambah." : "Belum ada produk."}</Nothing>
      ) : (
        <div className="grid gap-2">
          <p className="text-xs text-muted-foreground tabular-nums">{ids.length} produk dalam koleksi</p>
          <ol aria-label="Produk dalam koleksi" className="divide-y">
            {ids.map((id, at) => {
              const p = byId.get(id);
              if (!p) return null;
              return (
                <li key={id} data-testid="collection-product" className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 sm:flex-nowrap sm:gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-2 max-sm:basis-full sm:gap-3">
                    <span className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{at + 1}.</span>
                    <Thumb seed={id} src={p.cover} />
                    {title(p)}
                  </div>
                  {write && (
                    <span className="flex shrink-0 items-center text-muted-foreground max-sm:ml-auto">
                      {/* aria-disabled, not disabled: the button keeps the focus when its product reaches the end of the list. */}
                      <Button type="submit" name="change" value={`up:${id}`} variant="ghost" size="icon" aria-label={`Naikkan ${p.title}`} aria-disabled={at === 0 || undefined} onClick={(e) => move(e, at, -1)} className="aria-disabled:opacity-35 max-md:size-11"><ArrowUpIcon aria-hidden /></Button>
                      <Button type="submit" name="change" value={`down:${id}`} variant="ghost" size="icon" aria-label={`Turunkan ${p.title}`} aria-disabled={at === ids.length - 1 || undefined} onClick={(e) => move(e, at, 1)} className="aria-disabled:opacity-35 max-md:size-11"><ArrowDownIcon aria-hidden /></Button>
                      <Button type="submit" name="change" value={`out:${id}`} variant="ghost" size="icon" aria-label={`Keluarkan ${p.title}`} onClick={(e) => { change(e, ids.filter((i) => i !== id), `${p.title} dikeluarkan.`); search.current?.focus(); }} className="max-md:size-11"><XIcon aria-hidden /></Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
      <p className="sr-only" aria-live="polite">{said}</p>
    </div>
  );
}
