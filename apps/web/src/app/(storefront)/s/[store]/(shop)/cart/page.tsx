import { Notice } from "@/components/notice";

import { CsrfField } from "@/lib/auth-csrf-form";
import { QuantityInput } from "@/components/quantity-input";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { addToCartSignal } from "@/components/pixels/add-to-cart";
import { pausedText } from "@/components/store-pause";
import { VisitCounter } from "@/components/visit-counter";
import { rupiah } from "@/lib/format";
import { canonicalSlug, coverImages, flashPrices, freeShippingFrom, freeShippingLeft } from "@bukalaris/db";
import { ChevronLeftIcon, ShoppingBagIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { FreeShipping } from "../_components/free-shipping";
import { EmptyState } from "../_components/product-grid";
import { StoreImage } from "../_components/store-image";
import { storeCart, storeShell } from "../_lib";
import { updateCart } from "../actions";

export const metadata = { title: "Keranjang" };

/** Etalase says how many are left from this many on; the number is the real stock. */
const LOW_STOCK = 5;

export default async function CartPage({ params, searchParams }: PageProps<"/s/[store]/cart">) {
  const { store } = await params;
  const { error, added } = await searchParams;
  const { scope, base, profile } = await storeShell(store);
  const butik = profile.template === "butik";
  const cart = await storeCart(store);
  const ids = cart.lines.map((l) => l.productId);
  const [covers, flash, freeFrom] = await Promise.all([coverImages(scope, ids), flashPrices(scope, ids), freeShippingFrom(scope)]);
  // The order takes the lowest of the two prices: a flash sale above the price of this quantity (T-213) is no saving.
  const saleOf = (l: (typeof cart.lines)[number]) => { const f = l.available ? flash.get(l.variantId) : undefined; return f && f.salePrice < l.price ? f : undefined; };
  // Checkout applies the flash price again, or refuses more units than the sale has left.
  const subtotal = cart.lines.reduce((n, l) => n + (saleOf(l)?.salePrice ?? l.price) * l.quantity, 0);
  const freeLeft = freeFrom === null ? null : freeShippingLeft(freeFrom, cart.lines.filter((l) => l.available).map((l) => ({ ...l, price: saleOf(l)?.salePrice ?? l.price })));
  const freeShipping = freeFrom !== null && freeLeft !== null && <FreeShipping from={freeFrom} left={freeLeft} className={butik ? "" : "col-span-full @max-3xl:order-first"} />;
  const addedEvent = await addToCartSignal(scope, cart.lines.map((l) => ({ variantId: l.variantId, price: saleOf(l)?.salePrice ?? l.price })), typeof added === "string" ? added : "");
  const addedLine = typeof added === "string" ? cart.lines.find((l) => added.startsWith(`${l.variantId}:`)) : undefined;
  const count = cart.lines.reduce((n, l) => n + l.quantity, 0);
  const home = base || "/";
  const shippingNote = cart.lines.some((l) => l.productKind === "physical")
    ? "Ongkir dan metode pembayaran dipilih di halaman checkout."
    : "Pesanan digital tanpa ongkir. Metode pembayaran dipilih di halaman checkout.";
  const more = <Link href={home} className={buttonVariants({ variant: "ghost", className: "h-11 text-muted-foreground" })}>Lanjut belanja</Link>;
  return (
    <section className="grid gap-6">
      <h1 className={`text-2xl font-semibold tracking-tight ${butik ? "@3xl:text-3xl" : "@3xl:text-[1.75rem]"}`}>Keranjang</h1>
      <Notice error={error} />
      {addedEvent}
      {addedLine && <VisitCounter store={scope.storeSlug} step="cart" product={addedLine.productCatalogId} />}
      {cart.lines.length === 0 ? (
        <EmptyState
          icon={butik && <ShoppingBagIcon className="size-6" />}
          title="Keranjang masih kosong."
          hint={butik ? "Pilih produk dulu, lalu kembali ke sini untuk checkout." : undefined}
          action={<Link href={home} className={buttonVariants({ size: "lg", className: "h-11 px-6 font-semibold" })}>Lihat produk</Link>}
        />
      ) : (
        // Etalase on a narrow container is a flex column, so the total can stick to the bottom of the screen and still ends below the last line.
        <div className={butik ? "grid items-start gap-5 @3xl:grid-cols-[minmax(0,1fr)_20rem] @3xl:gap-8" : "flex flex-col gap-5 @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_18.5rem] @3xl:items-start @3xl:gap-8 @5xl:grid-cols-[minmax(0,1fr)_21rem] @5xl:gap-12"}>
          <div className="grid min-w-0 gap-2">
            <ul className={butik ? "divide-y border-y" : "divide-y border-y"}>
              {cart.lines.map((l) => {
                const sale = saleOf(l);
                const was = sale || l.price < l.normalPrice ? l.normalPrice : null;
                const nextStep = l.available && l.bulk && l.quantity < l.bulk.min && l.bulk.price < (sale?.salePrice ?? l.price) ? l.bulk : null;
                const href = `${base}/products/${canonicalSlug({ catalogId: l.productCatalogId, slug: l.productSlug })}`;
                const image = <StoreImage base={base} image={covers.get(l.productId)} sizes={butik ? "80px" : "96px"} className={`aspect-square w-full rounded-lg ${butik ? "border border-border/60" : ""}`} />;
                return (
                  <li key={l.variantId} className={`grid gap-x-3 gap-y-2.5 py-4 @xl:gap-x-4 ${butik ? "grid-cols-[4rem_minmax(0,1fr)] @xl:grid-cols-[5rem_minmax(0,1fr)_auto]" : "grid-cols-[5rem_minmax(0,1fr)] @max-3xl:[&_:is(a,button,input)]:scroll-mb-28 @xl:grid-cols-[6rem_minmax(0,1fr)_auto]"}`}>
                    {/* An unpublished product has no page to link to. */}
                    {l.available ? <Link href={href} tabIndex={-1} className="@xl:row-span-2">{image}</Link> : <div className="@xl:row-span-2">{image}</div>}
                    <div className="min-w-0 wrap-anywhere">
                      {l.available ? <Link href={href} className="font-medium underline-offset-4 hover:underline">{l.productTitle}</Link> : <span className="font-medium">{l.productTitle}</span>}
                      {l.productKind === "digital" && <span className="ml-1.5 inline-block rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">Digital</span>}
                      {butik ? (
                        <p className="mt-0.5 text-sm tabular-nums text-muted-foreground">{l.variantTitle} · {rupiah(sale?.salePrice ?? l.price)}{was !== null && <> <s className="text-xs"><span className="sr-only">Harga normal </span>{rupiah(was)}</s></>}</p>
                      ) : (
                        <>
                          <p className="mt-0.5 text-sm text-muted-foreground">{l.variantTitle}</p>
                          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
                            <strong className={`font-semibold ${sale ? "text-(--sale)" : ""}`}>{rupiah(sale?.salePrice ?? l.price)}</strong>
                            {was !== null && <s className="text-sm text-muted-foreground"><span className="sr-only">Harga normal </span>{rupiah(was)}</s>}
                            {l.available && l.trackStock && l.quantity <= l.stock && l.stock <= LOW_STOCK && <span className="text-sm text-muted-foreground">Sisa {l.stock}</span>}
                          </p>
                        </>
                      )}
                      {!sale && was !== null && <p className="mt-0.5 text-xs text-muted-foreground" data-testid="bulk-applied">Harga grosir</p>}
                      {nextStep && <p className="mt-0.5 text-xs text-muted-foreground tabular-nums" data-testid="bulk-next">Beli {nextStep.min} pcs atau lebih jadi {rupiah(nextStep.price)}/pcs</p>}
                      {sale && sale.left !== null && l.quantity > sale.left && <p className="mt-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-sm text-destructive" role="alert">Harga promo tersisa {sale.left} unit; kurangi jumlah sebelum checkout.</p>}
                      {!l.available && <p className="mt-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-sm text-destructive">{l.variantHidden ? "Varian" : "Produk"} ini sedang tidak dijual. Hapus dari keranjang.</p>}
                      {l.available && l.trackStock && l.quantity > l.stock && <p className="mt-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-sm text-destructive" role="alert">Stok tersisa {l.stock}; kurangi jumlah sebelum checkout.</p>}
                    </div>
                    {/* Etalase: one piece costs what the line above already says. */}
                    {(butik || l.quantity > 1) && (
                      <p className={`col-start-2 tabular-nums @xl:col-start-3 @xl:row-start-1 @xl:text-right ${butik ? "font-semibold" : "text-sm font-semibold @xl:text-base"}`}>
                        <span className={`text-sm font-normal text-muted-foreground ${butik ? "@xl:sr-only" : ""}`}>Total </span>
                        {rupiah((sale?.salePrice ?? l.price) * l.quantity)}
                      </p>
                    )}
                    <form action={updateCart.bind(null, store)} className={`col-span-full flex flex-wrap items-center @xl:col-span-2 @xl:col-start-2 ${butik ? "gap-2 pl-[4.75rem] @xl:pl-0" : "flex-row-reverse gap-1 @[22.25rem]:col-start-2"}`}>
                      <CsrfField />
                      <input type="hidden" name="variantId" value={l.variantId} />
                      {l.available && (
                        <>
                          <label htmlFor={`qty-${l.variantId}`} className="sr-only">Jumlah {l.productTitle}</label>
                          <QuantityInput id={`qty-${l.variantId}`} name="quantity" min={0} max={99} defaultValue={l.quantity} autoSubmit="update" className="peer" />
                          {/* First in the form, so Enter in the quantity field updates and never removes. Etalase: the steps save themselves, so the button
                              shows only after a typed number, and always without scripts. */}
                          <SubmitButton name="intent" value="update" pendingText="…" variant="ghost" className={`h-11 px-3 ${butik ? "text-muted-foreground" : "[@media(scripting:enabled)]:not-peer-data-typed:hidden"}`}>Ubah</SubmitButton>
                        </>
                      )}
                      <SubmitButton name="intent" value="remove" formNoValidate pendingText="…" variant="ghost" className={`h-11 min-w-11 text-muted-foreground hover:text-destructive ${butik ? "ml-auto" : "-ml-3 mr-auto px-3"}`} aria-label={`Hapus ${l.productTitle} · ${l.variantTitle}`}>
                        {butik ? "Hapus" : <><Trash2Icon aria-hidden /><span className="@max-sm:sr-only">Hapus</span></>}
                      </SubmitButton>
                    </form>
                  </li>
                );
              })}
            </ul>
            {!butik && (
              <div className="flex flex-wrap items-center justify-between gap-x-4">
                <p className="text-sm text-muted-foreground">{shippingNote}</p>
                <Link href={home} className="inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-medium underline-offset-4 hover:underline"><ChevronLeftIcon className="-ml-1.5 size-4" aria-hidden />Lanjut belanja</Link>
              </div>
            )}
          </div>
          {/* `top` clears the sticky store header with its navigation row. */}
          <section aria-labelledby="ringkasan" data-bottom-bar className={butik
            ? "grid gap-3 rounded-xl bg-muted/40 p-4 @3xl:sticky @3xl:top-32 @3xl:p-5"
            : "sticky bottom-0 z-10 -mx-(--sf-gutter) grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-t bg-background px-(--sf-gutter) pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] @3xl:top-[calc(var(--sf-head)+1rem)] @3xl:bottom-auto @3xl:mx-0 @3xl:grid-cols-1 @3xl:gap-4 @3xl:rounded-lg @3xl:border @3xl:border-border @3xl:bg-background @3xl:p-6"}>
            <h2 id="ringkasan" className={`text-base font-semibold ${butik ? "" : "@max-3xl:sr-only"}`}>Ringkasan belanja</h2>
            <p className={butik ? "flex flex-wrap items-baseline justify-between gap-x-4 border-b pb-3" : "grid gap-0.5 @3xl:flex @3xl:flex-wrap @3xl:items-baseline @3xl:justify-between @3xl:gap-x-4 @3xl:border-b @3xl:border-border @3xl:pb-4"}>
              <span className="text-sm text-muted-foreground">Subtotal ({count} barang)</span>
              <strong className="text-xl font-bold tabular-nums" data-testid="cart-subtotal">{rupiah(subtotal)}</strong>
            </p>
            {freeShipping}
            {butik && <p className="text-xs leading-relaxed text-muted-foreground">{shippingNote}</p>}
            {profile.closedUntil ? (
              <p role="status" className="col-span-full text-sm font-medium" data-testid="paused-buy">{pausedText(profile.closedUntil)}</p>
            ) : cart.lines.every((l) => l.available) ? (
              <Link href={`/checkout?store=${scope.storeSlug}`} className={buttonVariants({ size: "lg", className: `h-12 text-base font-semibold ${butik ? "" : "@max-3xl:px-8"}` })}>Checkout</Link>
            ) : (
              <p className="col-span-full rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">Hapus dulu barang yang sedang tidak dijual untuk melanjutkan ke checkout.</p>
            )}
            {butik && more}
          </section>
        </div>
      )}
    </section>
  );
}
