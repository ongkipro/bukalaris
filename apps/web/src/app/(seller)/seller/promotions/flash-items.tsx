"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { rupiah } from "@/lib/format";
import { PlusIcon, XIcon } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import type { PromotionFormState } from "./actions";

export type FlashVariant = { id: number; productId: number; product: string; title: string; price: number; hidden: boolean };
export type FlashItem = { variantId: number; salePriceIdr: number; stockCap: number | null };
type Row = { variantId: number; sale: string; cap: string };

const MATCHES = 6;
const MAX = 100; // variants in one sale, as `flashInput` takes them
const COLUMNS = "sm:grid-cols-[minmax(0,1fr)_8.5rem_4rem_7rem_2.25rem]";
const subscribe = () => () => {};
const digits = (text: string) => text.replace(/\D/g, "");
const percentOff = (price: number, sale: number) => `−${(((price - sale) / price) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`;

/**
 * The variants of one flash sale (C41): a product search adds every variant of a product at once. A variant of a saved sale stays (the service refuses its
 * removal). The field names are the ones `savePromotionAction` reads by position. Without JavaScript a new sale has one plain row.
 */
export function FlashItems({ prefix, variants, items = [], state }: { prefix: string; variants: FlashVariant[]; items?: FlashItem[]; state: PromotionFormState }) {
  const typed = state.values ?? {};
  const [rows, setRows] = useState<Row[]>(() => items.map((r, i) => ({ variantId: r.variantId, sale: typed[`salePriceIdr_${i}`] ?? String(r.salePriceIdr), cap: typed[`stockCap_${i}`] ?? String(r.stockCap ?? "") })));
  const [text, setText] = useState("");
  const [percent, setPercent] = useState("");
  const [result, setResult] = useState(state);
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  if (result !== state) {
    setResult(state);
    if (state.saved && items.length === 0) setRows([]); // the panel stays open for the next new sale
  }
  const error = state.errors?.items;

  if (!hydrated && rows.length === 0) {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        {error && <p role="alert" className="text-destructive sm:col-span-3">{error}</p>}
        <div className="grid min-w-0 content-start gap-2">
          <Label htmlFor={`${prefix}-variant`}>Varian</Label>
          <NativeSelect id={`${prefix}-variant`} name="variantId" defaultValue={typed.variantId ?? ""} required>
            <option value="">Pilih varian</option>
            {variants.filter((v) => !v.hidden).map((v) => <option key={v.id} value={v.id}>{v.product} · {v.title} · {rupiah(v.price)}</option>)}
          </NativeSelect>
        </div>
        <div className="grid min-w-0 content-start gap-2">
          <Label htmlFor={`${prefix}-price`}>Harga flash sale (Rp)</Label>
          <Input id={`${prefix}-price`} name="salePriceIdr_0" type="number" min={0} step={1} required defaultValue={typed.salePriceIdr_0} />
        </div>
        <div className="grid min-w-0 content-start gap-2">
          <Label htmlFor={`${prefix}-cap`}>Batas unit (opsional)</Label>
          <Input id={`${prefix}-cap`} name="stockCap_0" type="number" min={1} step={1} defaultValue={typed.stockCap_0} />
        </div>
      </div>
    );
  }

  const used = new Set(rows.map((r) => r.variantId));
  const wanted = text.trim().toLowerCase();
  const matches = new Map<number, { product: string; left: FlashVariant[] }>();
  if (wanted) {
    for (const v of variants) {
      if (v.hidden || !v.product.toLowerCase().includes(wanted)) continue;
      const m = matches.get(v.productId) ?? { product: v.product, left: [] };
      if (!used.has(v.id)) m.left.push(v);
      matches.set(v.productId, m);
    }
  }
  const found = [...matches.entries()];
  const add = (left: FlashVariant[]) => {
    setRows([...rows, ...left.map((v) => ({ variantId: v.id, sale: "", cap: "" }))]);
    setText("");
  };
  const rest = variants.filter((v) => !v.hidden && !used.has(v.id));
  const room = Math.max(0, MAX - rows.length);
  const off = Number(percent);
  /** Every row gets a price that ends in 00, or in whole rupiah where that would be nothing; each can still be changed. */
  const cut = () => {
    if (off < 1 || off > 99) return;
    setRows(rows.map((r) => {
      const price = (variants.find((v) => v.id === r.variantId)?.price ?? 0) * (100 - off) / 100;
      return price > 0 ? { ...r, sale: String(Math.floor(price / 100) * 100 || Math.max(1, Math.floor(price))) } : r;
    }));
  };
  const change = (variantId: number, over: Partial<Row>) => setRows(rows.map((r) => (r.variantId === variantId ? { ...r, ...over } : r)));

  return (
    <div className="grid min-w-0 gap-4">
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="grid gap-2">
        <Label htmlFor={`${prefix}-search`}>Tambah produk</Label>
        <Input
          id={`${prefix}-search`}
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault(); // Enter picks the only match; it never saves a half-filled sale
            if (found.length === 1 && found[0]![1].left.length) add(found[0]![1].left);
          }}
          placeholder="Cari nama produk"
          autoComplete="off"
        />
        {wanted && (
          <ul aria-label="Produk yang cocok" className="grid">
            {found.slice(0, MATCHES).map(([id, m]) => (
              <li key={id}>
                <button type="button" disabled={!m.left.length} onClick={() => add(m.left)} className="flex min-h-10 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted disabled:opacity-60 disabled:hover:bg-transparent">
                  <PlusIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 break-words">{m.product}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{m.left.length ? `${m.left.length} varian` : "Sudah masuk"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {wanted && found.length !== 0 && found.length > MATCHES && <p className="text-xs text-muted-foreground">Masih ada produk lain. Ketik nama yang lebih lengkap.</p>}
        <p role="status" className={wanted && !found.length ? "text-muted-foreground" : "sr-only"}>{wanted && !found.length ? "Tidak ada produk yang cocok." : ""}</p>
        {rest.length > 0 && room > 0 && <Button type="button" variant="outline" className="justify-self-start" onClick={() => add(rest.slice(0, room))}>Tambah semua produk</Button>}
        {rest.length > 0 && room === 0 && <p role="status" className="text-xs text-muted-foreground">Maksimal {MAX} varian per flash sale. {rest.length} varian lain belum masuk.</p>}
      </div>
      {rows.length > 0 && (
        <div className="grid gap-2">
          <Label htmlFor={`${prefix}-percent`}>Potongan untuk semua (%)</Label>
          <div className="flex gap-2">
            <Input
              id={`${prefix}-percent`}
              inputMode="numeric"
              autoComplete="off"
              maxLength={2}
              placeholder="10"
              value={percent}
              onChange={(e) => setPercent(digits(e.target.value))}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); cut(); } }}
              className="w-20 text-right tabular-nums"
            />
            <Button type="button" variant="outline" disabled={off < 1} onClick={cut}>Terapkan</Button>
          </div>
        </div>
      )}
      {rows.length > 0 && (
        <div className="grid min-w-0">
          <div aria-hidden className={`hidden gap-3 pb-2 text-xs text-muted-foreground sm:grid ${COLUMNS}`}>
            <span>Varian</span><span>Harga flash sale (Rp)</span><span className="text-right">Potongan</span><span>Batas unit</span>
          </div>
          <ul aria-label="Varian flash sale" className="grid divide-y border-t">
            {rows.map((row, i) => {
              const v = variants.find((x) => x.id === row.variantId);
              const name = v ? `${v.product} · ${v.title}` : `Varian ${row.variantId}`;
              const sale = row.sale === "" ? null : Number(row.sale);
              const tooHigh = v !== undefined && sale !== null && sale >= v.price;
              const saved = items.some((x) => x.variantId === row.variantId);
              return (
                <li key={row.variantId} data-testid="flash-item-row" className={`grid grid-cols-2 items-start gap-3 py-3 ${COLUMNS}`}>
                  <input type="hidden" name="variantId" value={row.variantId} />
                  <p className="min-w-0 break-words max-sm:col-span-2">
                    {name}
                    {v && <span className="block text-xs text-muted-foreground">Harga normal {rupiah(v.price)}</span>}
                  </p>
                  <div className="grid min-w-0 content-start gap-2">
                    <Label htmlFor={`${prefix}-price-${row.variantId}`} className="sm:sr-only">Harga flash sale (Rp)<span className="sr-only"> {name}</span></Label>
                    <Input id={`${prefix}-price-${row.variantId}`} name={`salePriceIdr_${i}`} inputMode="numeric" autoComplete="off" required value={row.sale} onChange={(e) => change(row.variantId, { sale: digits(e.target.value) })} aria-invalid={tooHigh} aria-describedby={tooHigh ? `${prefix}-high-${row.variantId}` : undefined} className="text-right tabular-nums" />
                    {tooHigh && <p id={`${prefix}-high-${row.variantId}`} className="text-xs text-destructive">Harus di bawah harga normal.</p>}
                  </div>
                  <p data-testid="flash-percent" className="flex h-9 items-center justify-end tabular-nums text-muted-foreground max-sm:order-last max-sm:justify-start">
                    {v && sale !== null && !tooHigh ? <><span className="sr-only">Potongan </span>{percentOff(v.price, sale)}</> : <span aria-hidden>—</span>}
                  </p>
                  <div className="grid min-w-0 content-start gap-2">
                    <Label htmlFor={`${prefix}-cap-${row.variantId}`} className="sm:sr-only">Batas unit<span className="sr-only"> {name}</span></Label>
                    <Input id={`${prefix}-cap-${row.variantId}`} name={`stockCap_${i}`} inputMode="numeric" autoComplete="off" value={row.cap} onChange={(e) => change(row.variantId, { cap: digits(e.target.value) })} placeholder="Tanpa batas" className="text-right tabular-nums" />
                  </div>
                  {!saved && (
                    <Button type="button" variant="ghost" size="icon" className="text-muted-foreground max-sm:order-last max-sm:justify-self-end" onClick={() => setRows(rows.filter((r) => r.variantId !== row.variantId))}>
                      <XIcon aria-hidden /><span className="sr-only">Keluarkan {name}</span>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
