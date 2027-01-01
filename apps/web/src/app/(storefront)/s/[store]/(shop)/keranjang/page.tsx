import { Notice } from "@/components/notice";
import { NoticeMessage } from "@/components/notice-message";

import { CsrfField } from "@/lib/auth-csrf-form";
import { QuantityInput } from "@/components/quantity-input";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { addToCartSignal } from "@/components/pixels/add-to-cart";
import { pausedText } from "@/components/store-pause";
import { VisitCounter } from "@/components/visit-counter";
import { rupiah } from "@/lib/format";
import { canonicalSlug, coverImages, flashPrices, freeShippingFrom, freeShippingLeft } from "@bukalaris/db";
import { ChevronLeftIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { FreeShipping } from "../_components/free-shipping";
import { EmptyState } from "../_components/product-grid";
import { StoreImage } from "../_components/store-image";
import { storeCart, storeShell } from "../_lib";
import { updateCart } from "../actions";

export const metadata = { title: "Keranjang" };

/** A line says how many are left from this many on; the number is the real stock. */
const LOW_STOCK = 5;

export default async function CartPage({ params, searchParams }: PageProps<"/s/[store]/keranjang">) {
  const { store } = await params;
  const { error, added } = await searchParams;
  const { scope, base, profile, promo } = await storeShell(store);
  const cart = await storeCart(store);
  const ids = cart.lines.map((l) => l.productId);
  const [covers, flash, freeFrom] = await Promise.all([coverImages(scope, ids), flashPrices(scope, ids), freeShippingFrom(scope)]);
  // The order takes the lowest of the two prices: a flash sale above the price of this quantity (T-213) is no saving.
  const saleOf = (l: (typeof cart.lines)[number]) => { const f = l.available ? flash.get(l.variantId) : undefined; return f && f.salePrice < l.price ? f : undefined; };
  // Checkout applies the flash price again, or refuses more units than the sale has left.
  const subtotal = cart.lines.reduce((n, l) => n + (saleOf(l)?.salePrice ?? l.price) * l.quantity, 0);
  const saved = cart.lines.reduce((n, l) => { const u = saleOf(l)?.salePrice ?? l.price; return n + Math.max(0, l.normalPrice - u) * l.quantity; }, 0);
  const freeLeft = freeFrom === null ? null : freeShippingLeft(freeFrom, cart.lines.filter((l) => l.available).map((l) => ({ ...l, price: saleOf(l)?.salePrice ?? l.price })));
  const freeShipping = freeFrom !== null && freeLeft !== null && <FreeShipping from={freeFrom} left={freeLeft} />;
  const addedEvent = await addToCartSignal(scope, cart.lines.map((l) => ({ variantId: l.variantId, price: saleOf(l)?.salePrice ?? l.price })), typeof added === "string" ? added : "");
  const addedLine = typeof added === "string" ? cart.lines.find((l) => added.startsWith(`${l.variantId}:`)) : undefined;
  const rawQty = typeof added === "string" ? Number(added.split(":")[1]) : NaN;
  const addedQty = Number.isInteger(rawQty) && rawQty > 0 ? rawQty : null;
  const count = cart.lines.reduce((n, l) => n + l.quantity, 0);
  // Checkout refuses this cart only after the whole form is filled in, so the cart says it first.
  const short = cart.lines.some((l) => l.available && l.trackStock && l.quantity > l.stock);
  const home = base || "/";
  const shippingNote = cart.lines.some((l) => l.productKind === "physical")
    ? "Ongkir dan metode pembayaran dipilih di halaman checkout."
    : "Pesanan digital tanpa ongkir. Metode pembayaran dipilih di halaman checkout.";
  return (
    <section className="sf-cart-page grid gap-6">
      <h1 className="text-2xl font-semibold tracking-tight @3xl:text-[1.75rem]">Keranjang</h1>
      <Notice error={error} />
      {addedLine && !error && (
        <NoticeMessage tone="success">
          Ditambahkan ke keranjang: <strong className="font-medium">{addedLine.productTitle}</strong> · {addedLine.variantTitle}{addedQty ? ` (${addedQty} pcs)` : ""}.
        </NoticeMessage>
      )}
      {addedEvent}
      {addedLine && <VisitCounter store={scope.storeSlug} step="cart" product={addedLine.productCatalogId} />}
      {cart.lines.length === 0 ? (
        <EmptyState
          title="Keranjang masih kosong."
          action={
            <div className="flex flex-wrap gap-3">
              <Link href={home} className={buttonVariants({ size: "lg", className: "h-11 px-6 font-semibold" })}>Lihat produk</Link>
              {promo && <Link href={`${base}/promo`} className={buttonVariants({ variant: "outline", size: "lg", className: "h-11 px-5" })}>Lihat promo</Link>}
            </div>
          }
        />
      ) : (
        // A narrow container is a flex column, so the total can stick to the bottom of the screen and still ends below the last line.
        <div className="flex flex-col gap-5 @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_17.5rem] @3xl:items-start @3xl:gap-8 @4xl:grid-cols-[minmax(0,1fr)_19.5rem] @5xl:grid-cols-[minmax(0,1fr)_21rem] @5xl:gap-12">
          <div className="grid min-w-0 gap-3">
            {freeShipping}
            <ul className="divide-y border-y">
              {cart.lines.map((l) => {
                const sale = saleOf(l);
                const was = sale || l.price < l.normalPrice ? l.normalPrice : null;
                const nextStep = l.available && l.bulk && l.quantity < l.bulk.min && l.bulk.price < (sale?.salePrice ?? l.price) ? l.bulk : null;
                const href = `${base}/produk/${canonicalSlug({ catalogId: l.productCatalogId, slug: l.productSlug })}`;
                const image = <StoreImage base={base} image={covers.get(l.productId)} sizes="96px" className="aspect-square w-full rounded-lg" />;
                return (
                  <li key={l.variantId} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 py-4 @max-3xl:[&_:is(a,button,input)]:scroll-mb-28 @xl:grid-cols-[6rem_minmax(0,1fr)_auto] @xl:gap-x-4">
                    {/* An unpublished product has no page to link to. */}
                    {l.available ? <Link href={href} tabIndex={-1} className="@xl:row-span-2">{image}</Link> : <div className="@xl:row-span-2">{image}</div>}
                    <div className="min-w-0 wrap-anywhere">
                      {l.available ? <Link href={href} className="inline-flex min-h-6 items-center font-medium underline-offset-4 hover:underline">{l.productTitle}</Link> : <span className="font-medium">{l.productTitle}</span>}
                      {l.productKind === "digital" && <span className="ml-1.5 inline-block rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">Digital</span>}
                      <p className="mt-0.5 text-sm text-muted-foreground">{l.variantTitle}</p>
                      <p className="mt-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
                        <strong className={`font-semibold ${sale ? "text-(--sale)" : ""}`}>{rupiah(sale?.salePrice ?? l.price)}</strong>
                        {was !== null && <s className="text-sm text-muted-foreground"><span className="sr-only">Harga normal </span>{rupiah(was)}</s>}
                        {l.available && l.trackStock && l.quantity <= l.stock && l.stock <= LOW_STOCK && <span className="text-sm text-muted-foreground">Sisa {l.stock}</span>}
                      </p>
                      {!sale && was !== null && <p className="mt-0.5 text-xs text-muted-foreground" data-testid="bulk-applied">Harga grosir</p>}
                      {nextStep && <p className="mt-0.5 text-xs text-muted-foreground tabular-nums" data-testid="bulk-next">Beli {nextStep.min} pcs atau lebih jadi {rupiah(nextStep.price)}/pcs</p>}
                      {sale && sale.left !== null && l.quantity > sale.left && <p className="mt-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-sm text-destructive" role="alert">Harga promo tersisa {sale.left} unit; kurangi jumlah sebelum checkout.</p>}
                      {!l.available && <p className="mt-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-sm text-destructive">{l.variantHidden ? "Varian" : "Produk"} ini sedang tidak dijual. Hapus dari keranjang.</p>}
                      {l.available && l.trackStock && l.quantity > l.stock && <p className="mt-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-sm text-destructive" role="alert">{l.stock > 0 ? `Stok tersisa ${l.stock}; kurangi jumlah sebelum checkout.` : "Stok habis. Hapus dari keranjang."}</p>}
                    </div>
                    {/* One piece costs what the line above already says. */}
                    {l.quantity > 1 && (
                      <p className="col-start-2 text-sm font-semibold tabular-nums @xl:col-start-3 @xl:row-start-1 @xl:text-right @xl:text-base">
                        <span className="text-sm font-normal text-muted-foreground">Total </span>
                        {rupiah((sale?.salePrice ?? l.price) * l.quantity)}
                      </p>
                    )}
                    <form action={updateCart.bind(null, store)} className="col-span-full flex flex-row-reverse flex-wrap items-center gap-1 @[22.25rem]:col-start-2 @xl:col-span-2 @xl:col-start-2">
                      <CsrfField />
                      <input type="hidden" name="variantId" value={l.variantId} />
                      {l.available && (
                        <>
                          <label htmlFor={`qty-${l.variantId}`} className="sr-only">Jumlah {l.productTitle}</label>
                          <QuantityInput id={`qty-${l.variantId}`} name="quantity" min={0} max={99} defaultValue={l.quantity} autoSubmit="update" className="peer" />
                          {/* First in the form, so Enter in the quantity field updates and never removes. The steps save themselves, so the button
                              shows only after a typed number, and always without scripts. */}
                          <SubmitButton name="intent" value="update" pendingText="…" variant="ghost" className="h-11 px-3 [@media(scripting:enabled)]:not-peer-data-typed:hidden">Ubah</SubmitButton>
                        </>
                      )}
                      <SubmitButton name="intent" value="remove" formNoValidate pendingText="…" variant="ghost" className="mr-auto -ml-3 h-11 min-w-11 px-3 text-muted-foreground hover:text-destructive" aria-label={`Hapus ${l.productTitle} · ${l.variantTitle}`}>
                        <Trash2Icon aria-hidden /><span className="@max-sm:sr-only">Hapus</span>
                      </SubmitButton>
                    </form>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-x-4">
              <p className="text-sm text-muted-foreground">{shippingNote}</p>
              <Link href={home} className="inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-medium underline-offset-4 hover:underline"><ChevronLeftIcon className="-ml-1.5 size-4" aria-hidden />Lanjut belanja</Link>
            </div>
          </div>
          {/* `top` clears the sticky store header with its navigation row. */}
          <section aria-labelledby="ringkasan" data-bottom-bar className="sticky bottom-0 z-10 -mx-(--sf-gutter) grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-t bg-background px-(--sf-gutter) pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgb(0_0_0/0.06)] @max-3xl:-mb-(--sf-section) @3xl:top-[calc(var(--sf-under)+1rem)] @3xl:bottom-auto @3xl:mx-0 @3xl:grid-cols-1 @3xl:gap-4 @3xl:rounded-lg @3xl:border @3xl:border-border @3xl:bg-background @3xl:p-5 @3xl:shadow-none @5xl:p-6">
            <h2 id="ringkasan" className="text-base font-semibold @max-3xl:sr-only">Ringkasan belanja</h2>
            <p className="grid gap-0.5 @3xl:flex @3xl:flex-wrap @3xl:items-baseline @3xl:justify-between @3xl:gap-x-2 @3xl:gap-y-1 @3xl:border-b @3xl:border-border @3xl:pb-4">
              <span className="text-sm text-muted-foreground">Subtotal ({count} barang)</span>
              <strong className="text-xl font-bold tabular-nums" data-testid="cart-subtotal">{rupiah(subtotal)}</strong>
              {saved > 0 && <span className="text-xs font-medium tabular-nums text-(--success) @3xl:w-full">Hemat {rupiah(saved)}</span>}
            </p>
            {profile.closedUntil ? (
              <p role="status" className="col-span-full text-sm font-medium" data-testid="paused-buy">{pausedText(profile.closedUntil)}</p>
            ) : short ? (
              <p className="col-span-full rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" data-testid="cart-short">Sesuaikan dulu jumlah barang yang stoknya kurang untuk melanjutkan ke checkout.</p>
            ) : cart.lines.every((l) => l.available) ? (
              <Link href={`/checkout?store=${scope.storeSlug}`} className={buttonVariants({ size: "lg", className: "h-12 text-base font-semibold @max-3xl:px-8" })}>Checkout</Link>
            ) : (
              <p className="col-span-full rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">Hapus dulu barang yang sedang tidak dijual untuk melanjutkan ke checkout.</p>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
