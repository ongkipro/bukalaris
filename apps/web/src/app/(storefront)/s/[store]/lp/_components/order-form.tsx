"use client";

import { CsrfField } from "@/lib/auth-csrf-form";

import { ensureInit, fire } from "@/components/pixels/runtime";
import { QuantityInput } from "@/components/quantity-input";
import { countStep } from "@/components/visit-counter";
import { rupiah } from "@/lib/format";
import type { BrowserSignals } from "@bukalaris/db";
import { bulkOffer, unitPriceAt } from "@bukalaris/db/quantity-price";
import { useRef } from "react";
import { useFormStatus } from "react-dom";

export type OrderVariant = { id: number; catalogId: string; title: string; price: number; bulkMinQuantity: number | null; bulkPrice: number | null; stock: number; trackStock?: boolean; sale?: { price: number; left: number | null } | null };
/** What each of `quantity` pieces costs now: the lowest of the running flash price and the price of that quantity (T-213). */
const priceNow = (v: OrderVariant, quantity = 1) => Math.min(v.sale?.price ?? v.price, unitPriceAt(v, quantity));
/** The price of a quantity, unless the flash sale is as cheap already. */
const step = (v: OrderVariant) => { const b = bulkOffer(v); return b && b.price < priceNow(v) ? b : null; };

/**
 * Platform order component of a landing page (UI-4 "locked element"): variant + quantity
 * only, no buyer fields. The Server Action adds the line to the store cart and hands off to
 * hosted checkout; before the page unloads, the AddToCart browser leg fires with the id the
 * server leg receives (`/api/signals`, keepalive), mirroring the storefront cart page (T-38).
 */
export function OrderForm({
  action,
  store,
  storeHome,
  product,
  productKind = "physical",
  variants,
  signals,
  paused,
  preview,
}: {
  action?: (f: FormData) => Promise<void>;
  store: string;
  storeHome?: string;
  /** Catalog id, for the store's own counters. */
  product?: string;
  productKind?: "physical" | "digital";
  variants: OrderVariant[];
  signals: BrowserSignals | null;
  /** The store is paused: said in place of the button, and the form sends nothing. */
  paused?: string | undefined;
  /** Seller preview: real controls, no submission. */
  preview?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const sellable = variants.filter((v) => v.trackStock === false || v.stock > 0);
  const first = sellable[0];
  if (!first)
    return (
      <div role="status" className="lp-card lp-soft grid gap-2 p-4">
        <p className="font-medium">Stok habis. Hubungi penjual untuk informasi stok berikutnya.</p>
        {!preview && storeHome && (
          <a href={storeHome} className="lp-link lp-sm inline-flex min-h-8 w-fit items-center">Lihat produk lain di toko</a>
        )}
      </div>
    );

  const onSubmit = () => {
    if (product) countStep(store, "cart", product);
    if (!signals) return;
    const f = formRef.current;
    if (!f) return;
    const variantId = Number(new FormData(f).get("variantId"));
    const quantity = Math.min(Math.max(Number(new FormData(f).get("quantity")) || 1, 1), 99);
    const v = variants.find((x) => x.id === variantId);
    if (!v) return;
    const eventId = crypto.randomUUID();
    ensureInit(signals);
    fire("AddToCart", eventId, { items: [{ id: v.catalogId, quantity, price: priceNow(v, quantity) }], value: priceNow(v, quantity) * quantity });
    void fetch("/api/signals", {
      method: "POST",
      headers: { "content-type": "application/json" },
      keepalive: true,
      body: JSON.stringify({ store, event: "AddToCart", eventId, items: [{ id: v.catalogId, quantity }], url: location.href }),
    }).catch(() => {});
  };

  return (
    <form ref={formRef} action={preview || paused ? undefined : action} onSubmit={preview || paused ? (e) => e.preventDefault() : onSubmit} className="grid gap-5">
      {!preview && <CsrfField />}
      {productKind === "digital" && (
        <div className="grid gap-1" data-testid="lp-digital-notice">
          <span className="w-fit rounded-md border px-2 py-0.5 text-xs font-medium">Produk digital</span>
          <p className="lp-xs lp-muted">Tanpa pengiriman fisik; tautan akses tampil di halaman status pesanan setelah pembayaran prabayar terverifikasi.</p>
        </div>
      )}
      <fieldset className="grid min-w-0 gap-2">
        <legend className="lp-sm mb-2 font-semibold">Pilih varian</legend>
        {variants.map((v) => (
          <label key={v.id} className="lp-option">
            <input type="radio" name="variantId" value={v.id} defaultChecked={v.id === first.id} disabled={v.trackStock !== false && v.stock === 0} required />
            <span className="min-w-0 flex-[1_1_7rem]">
              <span className="block font-medium break-words">{v.title}</span>
              <span className="lp-xs lp-muted block tabular-nums">{v.trackStock === false ? "Tersedia" : v.stock > 0 ? `Stok ${v.stock}` : "Stok habis"}{v.sale && v.sale.left !== null && ` · sisa ${v.sale.left} dengan harga ini`}</span>
              {step(v) && <span className="lp-xs lp-muted block tabular-nums" data-testid="lp-bulk">Beli {step(v)!.min} pcs atau lebih, {rupiah(step(v)!.price)}/pcs</span>}
            </span>
            <span className="ml-auto text-right font-semibold whitespace-nowrap tabular-nums">
              {v.sale && <s className="lp-xs lp-muted block font-normal"><span className="sr-only">Harga normal </span>{rupiah(v.price)}</s>}
              {rupiah(priceNow(v))}
            </span>
          </label>
        ))}
      </fieldset>
      {paused ? <p role="status" className="lp-soft rounded-xl p-4 font-medium" data-testid="paused-buy">{paused}</p> : <div className="grid gap-3 @[40rem]:flex @[40rem]:items-end">
        <div className="grid gap-1.5 @[40rem]:w-auto">
          <label htmlFor="lp-qty" className="lp-sm font-semibold">Jumlah</label>
          <QuantityInput id="lp-qty" name="quantity" min={1} max={99} defaultValue={1} required />
        </div>
        <Submit preview={preview} />
      </div>}
      <p className="lp-xs lp-muted">Alamat, kurir dan pembayaran dipilih di halaman checkout. Harga dan stok dihitung ulang saat pesanan dibuat.</p>
    </form>
  );
}

function Submit({ preview }: { preview?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="lp-btn w-full @[40rem]:flex-1" disabled={pending || preview} aria-busy={pending || undefined} aria-describedby={preview ? "lp-preview-note" : undefined}>
      {pending ? "Menyiapkan checkout…" : "Lanjut ke checkout"}
    </button>
  );
}
