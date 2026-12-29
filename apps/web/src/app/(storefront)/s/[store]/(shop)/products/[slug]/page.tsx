import { Notice } from "@/components/notice";
import { QuantityInput } from "@/components/quantity-input";
import { CsrfField } from "@/lib/auth-csrf-form";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SignalEvent } from "@/components/pixels/runtime";
import { pausedText } from "@/components/store-pause";
import { VisitCounter } from "@/components/visit-counter";
import { rupiah, tanggal } from "@/lib/format";
import { mediaUrl } from "@/lib/media";
import { signalsFor } from "@/lib/signals";
import { bankTransferReady, bulkOffer, canonicalSlug, cardFlashPrices, coverImages, flashPrices, getPublishedProduct, listPublishedProductPage, productReviews, productRatings, publishedProductImages, storeTakesCod, type StorefrontScope } from "@bukalaris/db";
import { storefrontHome } from "@/lib/storefront";
import { ChevronLeftIcon, ShoppingCartIcon, ZapIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { GalleryRail } from "../../_components/product-gallery";
import { ProductGrid, SaleBadge, SalePercent } from "../../_components/product-grid";
import { RatingLink, ReviewSection, reviewJsonLd } from "../../_components/product-reviews";
import { ProductSpecs, productSpecs } from "../../_components/product-specs";
import { ShareButton } from "../../_components/share-button";
import { StoreImage } from "../../_components/store-image";
import { VariantShown } from "../../_components/variant-shown";
import { shareMeta, storeShell, waLink } from "../../_lib";
import { addToCart } from "../../actions";
import { Countdown } from "../../promo/countdown";

export async function generateMetadata({ params }: PageProps<"/s/[store]/products/[slug]">): Promise<Metadata> {
  const { store, slug } = await params;
  const { scope } = await storeShell(store);
  const p = await getPublishedProduct(scope, slug);
  if (!p) return { title: scope.storeName };
  const [image] = await publishedProductImages(scope, p.id);
  const minPrice = Math.min(...p.variants.map((v) => v.price));
  const description = p.description?.trim() || `${p.title} di ${scope.storeName} — mulai ${rupiah(minPrice)}.`;
  return shareMeta(store, { title: `${p.title} — ${scope.storeName}`, path: `/products/${canonicalSlug(p)}`, description, image });
}

const PHOTO_SIZES = "(min-width: 1152px) 616px, (min-width: 816px) 54vw, 100vw";

/** A long description in two parts, cut at the end of a line or a sentence; one part when it is short or has no such place. */
function foldText(text: string): [string, string?] {
  const head = text.length > 600 ? /^[\s\S]{160,}(?:\n|[^\s\d][.!?](?=\s))/.exec(text.slice(0, 480))?.[0] : undefined;
  return head ? [head, text.slice(head.length).replace(/^ +/, "")] : [text];
}

/** "Produk lain": the store's newest other products, with what their cards need. */
async function otherProducts(scope: StorefrontScope, productId: number) {
  const products = (await listPublishedProductPage(scope, { limit: 9 }, "newest")).products.filter((o) => o.id !== productId).slice(0, 8);
  const ids = products.map((o) => o.id);
  const [covers, flash, ratings] = await Promise.all([coverImages(scope, ids), cardFlashPrices(scope, ids), productRatings(scope, ids)]);
  return { products, covers, flash, ratings };
}

export default async function ProductPage({ params, searchParams }: PageProps<"/s/[store]/products/[slug]">) {
  const { store, slug } = await params;
  const { error, ulasan } = await searchParams;
  const { scope, base, profile } = await storeShell(store);
  const butik = profile.template === "butik";
  const home = base || "/";
  const p = await getPublishedProduct(scope, slug);
  if (!p) notFound();
  if (canonicalSlug(p) !== slug) permanentRedirect(`${base}/products/${canonicalSlug(p)}`);
  const [images, reviews, flash, others] = await Promise.all([
    publishedProductImages(scope, p.id),
    productReviews(scope, p.id, Number(ulasan) || 1),
    flashPrices(scope, [p.id]),
    butik ? null : otherProducts(scope, p.id),
  ]);
  const sellable = p.variants.filter((v) => !v.trackStock || v.stock > 0);
  const signals = await signalsFor(scope.storeId);
  // What a buyer pays now: the running flash price where there is one. The order reads both again.
  const saleOf = (v: { id: number }) => { const f = flash.get(v.id); return f?.inStock ? f : undefined; };
  const priceOf = (v: { id: number; price: number }) => saleOf(v)?.salePrice ?? v.price;
  const prices = p.variants.map(priceOf);
  // Chosen at the start: the cheapest one on sale, whose price the product's card named.
  const first = sellable.reduce<(typeof sellable)[number] | undefined>((a, v) => (a && priceOf(a) <= priceOf(v) ? a : v), undefined);
  const viewed = first ?? p.variants[0];
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const path = `${base}/products/${canonicalSlug(p)}`;
  const publicBase = await storefrontHome(scope.storeSlug);
  const url = `${publicBase}/products/${canonicalSlug(p)}`;
  // C10: said for the dearest and heaviest variant on sale, so it holds for each of them.
  const [cod, transfer] = sellable.length === 0 ? [false, false] : await Promise.all([
    storeTakesCod(scope, { kind: p.kind, price: Math.max(...sellable.map(priceOf)), weightGrams: Math.max(...sellable.map((v) => v.weightGrams ?? 0)) }),
    bankTransferReady(scope.exec, scope.storeId),
  ]);
  const payment = cod ? `Bisa COD di area yang dilayani kurir${transfer ? ", atau transfer bank" : ""}.` : transfer ? "Bisa bayar lewat transfer bank." : "";
  const specs = productSpecs(p);
  const seoDescription = (p.description?.trim().replace(/\s+/g, " ").slice(0, 160)) || `${p.title} di ${scope.storeName} — mulai ${rupiah(Math.min(...p.variants.map((v) => v.price)))}.`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.title,
    description: seoDescription,
    productID: p.catalogId,
    sku: viewed?.catalogId ?? p.catalogId,
    url,
    ...(images.length > 0 && { image: images.map((img) => mediaUrl(publicBase, img.id)) }),
    offers: {
      "@type": p.variants.length > 1 ? "AggregateOffer" : "Offer",
      priceCurrency: "IDR",
      price: min,
      lowPrice: min,
      highPrice: max,
      offerCount: p.variants.length,
      availability: sellable.length > 0 && !profile.closedUntil ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    },
    ...(reviews && reviewJsonLd(reviews)),
  };

  /** One piece per variant, of which the chosen one shows; `null`, because `undefined` does not reach the browser. Sold out there is nothing to choose, so the range stands instead. */
  const perVariant = (piece: (v: { id: number; price: number }) => React.ReactNode) =>
    first && <VariantShown initial={first.id} items={Object.fromEntries(p.variants.map((v) => [v.id, piece(v) ?? null]))} />;
  const range = <>{rupiah(min)}{max > min && ` – ${rupiah(max)}`}</>;

  // The parts both themes share.
  const breadcrumb = (
    <nav aria-label="Jalur halaman" className="sf-back text-sm text-muted-foreground">
      <Link href={home} className="inline-flex min-h-8 items-center gap-1 rounded-sm py-1 transition-colors hover:text-foreground">
        <ChevronLeftIcon className="size-4" aria-hidden />
        <span>Semua produk</span>
      </Link>
    </nav>
  );
  const tracking = (
    <>
      <VisitCounter store={scope.storeSlug} step="product" product={p.catalogId} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      {signals && viewed && <SignalEvent config={signals} store={scope.storeSlug} name="ViewContent" items={[{ id: viewed.catalogId, quantity: 1, price: priceOf(viewed) }]} value={priceOf(viewed)} />}
    </>
  );
  const digitalBadge = p.kind === "digital" && (
    <p className="w-fit rounded-md border bg-muted/50 px-2 py-0.5 text-xs font-medium text-foreground" data-testid="pdp-digital-badge">
      Produk digital
    </p>
  );
  const digitalDelivery = p.kind === "digital" && (
    <p className="text-xs leading-relaxed text-muted-foreground" data-testid="pdp-digital-delivery">
      Produk digital tanpa pengiriman fisik. Tautan akses tampil di halaman status pesanan setelah pembayaran prabayar terverifikasi.
    </p>
  );
  /** The price above follows the choice; without JavaScript it cannot, so there each variant names its own. */
  const noScriptPrice = (v: { id: number; price: number }) => max > min && <span className="tabular-nums text-muted-foreground [@media(scripting:enabled)]:hidden">{rupiah(priceOf(v))}</span>;
  const variants = sellable.length > 0 && (
    <fieldset className="min-w-0">
      <legend className="mb-2.5 text-sm font-semibold">Varian</legend>
      <div className="flex flex-wrap gap-2">
        {p.variants.map((v) => {
          const out = v.trackStock && v.stock === 0;
          const stock = !v.trackStock ? "Tersedia" : out ? "Stok habis" : `Stok ${v.stock}`;
          return (
            <label key={v.id} className="relative flex min-h-11 min-w-14 max-w-full cursor-pointer flex-col justify-center rounded-lg border border-input px-4 py-2 text-center text-sm transition-colors hover:bg-muted/50 has-checked:border-primary has-checked:bg-primary/5 has-checked:ring-1 has-checked:ring-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:cursor-not-allowed has-disabled:border-dashed has-disabled:bg-muted/40 has-disabled:text-muted-foreground">
              <input type="radio" name="variantId" value={v.id} defaultChecked={v.id === first?.id} disabled={out} required className="absolute inset-0 size-full cursor-[inherit] opacity-0" />
              {butik ? (
                <>
                  <span className="font-medium break-words">{v.title}</span>
                  {noScriptPrice(v)}
                  <span className="text-xs tabular-nums text-muted-foreground">{stock}</span>
                </>
              ) : (
                // The stock is named only when it matters for the choice.
                <>
                  <span className="font-medium break-words">{v.title}</span>
                  {noScriptPrice(v)}
                  {v.trackStock && v.stock <= 5 && <span className="tabular-nums text-muted-foreground">{out ? stock : `Sisa ${v.stock}`}</span>}
                </>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
  // T-213: the price of a quantity, left out where a flash sale is cheaper anyway. Named per variant unless every variant has the same one.
  const steps = sellable.flatMap((v) => { const b = bulkOffer(v); return b && b.price < priceOf(v) ? [{ id: v.id, title: v.title, ...b }] : []; });
  const oneStep = steps.length === sellable.length && steps.every((b) => b.min === steps[0]!.min && b.price === steps[0]!.price);
  const quantity = (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-4 @3xl:justify-start">
        <Label htmlFor="quantity" className="min-h-6 font-semibold">Jumlah</Label>
        <QuantityInput id="quantity" name="quantity" min={1} max={99} defaultValue={1} required />
      </div>
      {steps.length > 0 && (
        <ul className="grid gap-0.5 text-sm text-muted-foreground tabular-nums" data-testid="bulk-price">
          {(oneStep ? steps.slice(0, 1) : steps).map((b) => (
            <li key={b.id} className="break-words">{oneStep ? "Beli" : `${b.title}: beli`} {b.min} pcs atau lebih, <span className="font-medium text-foreground">{rupiah(b.price)}/pcs</span></li>
          ))}
        </ul>
      )}
    </div>
  );

  const paused = profile.closedUntil && <p role="status" className="rounded-lg bg-muted px-3.5 py-3 text-sm font-medium" data-testid="paused-buy">{pausedText(profile.closedUntil)}</p>;

  // Butik: large stacked photos beside a quiet buy column.
  if (butik) {
    return (
      <div className="grid gap-4">
        {breadcrumb}
        {/* Below the two-column layout the wrappers vanish (`contents`), so the buy bar is an item of this column and can stick for its whole length. */}
        <article className="sf-pdp flex flex-col gap-5 @3xl:grid @3xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] @3xl:gap-12">
          {tracking}
          <div className="sf-pdp-media relative -mx-4 @2xl:mx-0">
            {/* Phones: one photo at a time, swiped edge to edge. Wider: every photo large, stacked. */}
            <ul aria-label={`Foto ${p.title}`} className="sf-pdp-gallery flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] @2xl:grid @2xl:grid-cols-4 @2xl:gap-2 @2xl:overflow-visible @3xl:grid-cols-5">
              {(images.length > 0 ? images : [null]).map((img, i, all) => (
                <li key={img?.id ?? 0} className={`sf-pdp-slide relative w-full shrink-0 snap-center ${i === 0 ? "@2xl:col-span-full" : ""}`}>
                  {/* 7/12 of the wrap from a 768px container (816px viewport), at most 616px; full width below. Every photo stacks at full column width. */}
                  <StoreImage base={base} image={img} sizes={PHOTO_SIZES} priority={i === 0} className="sf-pdp-img aspect-square w-full @2xl:rounded-xl" fallbackLabel={`Belum ada foto untuk ${p.title}`} />
                  {all.length > 1 && <span className="absolute right-3 bottom-3 rounded-full bg-foreground/75 px-2.5 py-1 text-xs font-medium tabular-nums text-background @2xl:hidden">{i + 1}/{all.length}</span>}
                </li>
              ))}
            </ul>
          </div>
          <div className="sf-pdp-buy contents @3xl:grid @3xl:content-start @3xl:gap-5">
            <div className="grid gap-2">
              {digitalBadge}
              <h1 className="sf-pdp-title text-2xl font-semibold tracking-tight text-balance break-words @3xl:text-3xl">{p.title}</h1>
              {reviews && <RatingLink {...reviews} />}
              <div aria-live="polite" className="flex flex-wrap items-baseline gap-x-2 text-2xl font-bold tracking-tight tabular-nums" data-testid="price">
                {perVariant((v) => {
                  const sale = saleOf(v);
                  return (
                    <>
                      <span>{rupiah(priceOf(v))}</span>
                      {sale && <s className="text-sm font-normal tracking-normal text-muted-foreground"><span className="sr-only">Harga normal </span>{rupiah(sale.basePrice)}</s>}
                      {sale && <SaleBadge {...sale} className="self-center tracking-normal" />}
                    </>
                  );
                }) ?? range}
              </div>
              {perVariant((v) => {
                const sale = saleOf(v);
                return sale && (
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" data-testid="flash-note">
                    <ZapIcon aria-hidden className="size-4 shrink-0 fill-current" />
                    <span className="font-semibold">Flash sale</span>
                    <span>sampai {tanggal(sale.endsAt)}{sale.left !== null && ` · sisa ${sale.left} unit`}</span>
                    <Countdown endsAtIso={sale.endsAt.toISOString()} />
                  </p>
                );
              })}
              {digitalDelivery}
            </div>
            <Notice error={error} />
            {sellable.length === 0 ? (
              <div role="status" className="grid gap-3 rounded-xl bg-muted/50 p-4">
                <div className="grid gap-1">
                  <p className="font-semibold">Stok habis.</p>
                  <p className="text-sm text-muted-foreground">Semua varian produk ini sedang tidak tersedia.</p>
                </div>
                <Link href={home} className={buttonVariants({ variant: "outline", className: "h-11 w-full sm:w-fit" })}>
                  Lihat produk lain
                </Link>
              </div>
            ) : (
              <form action={addToCart.bind(null, store, `/products/${slug}`)} className="contents @3xl:grid @3xl:gap-5">
                <CsrfField />
                {variants}
                {paused || <>
                {quantity}
                <div className="sticky bottom-0 z-10 order-last -mx-4 grid grid-cols-2 gap-2 border-t bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] @2xl:mx-0 @2xl:px-0 @3xl:static @3xl:order-none @3xl:grid-cols-1 @3xl:border-0 @3xl:p-0 @5xl:grid-cols-2" data-testid="buy-bar">
                  <SubmitButton name="intent" value="cart" variant="outline" pendingText="Menambahkan…" size="lg" className="h-12 px-3 text-base font-semibold"><ShoppingCartIcon data-icon="inline-start" aria-hidden className="@sm:hidden" /><span><span className="sr-only @sm:not-sr-only">Tambah ke </span><span className="inline-block first-letter:uppercase @sm:first-letter:normal-case">keranjang</span></span></SubmitButton>
                  <SubmitButton name="intent" value="buy" pendingText="Memproses…" size="lg" className="h-12 px-3 text-base font-semibold">Beli sekarang</SubmitButton>
                </div>
                </>}
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {payment && <span data-testid="payment-note">{payment} </span>}
                  {p.kind === "digital" ? "Metode pembayaran dipilih di halaman checkout." : "Ongkir dan metode pembayaran dipilih di halaman checkout."}
                  {profile.whatsapp && (
                    <>
                      {" "}Ada pertanyaan?{" "}
                      <a href={waLink(profile.whatsapp, scope.storeName, { title: p.title, url })} rel="noopener noreferrer" target="_blank" className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4">Tanya penjual</a>
                    </>
                  )}
                </p>
              </form>
            )}
            <ShareButton title={p.title} url={url} className="-my-2 text-xs text-muted-foreground" />
            {p.description && (
              <section aria-labelledby="deskripsi" className="grid gap-2 border-t pt-5">
                <h2 id="deskripsi" className="text-base font-semibold">Deskripsi</h2>
                <p className="whitespace-pre-line text-sm leading-relaxed text-pretty @3xl:text-base">{p.description}</p>
              </section>
            )}
            {specs.length > 0 && (
              <section aria-labelledby="spesifikasi" className="grid gap-2 border-t pt-5">
                <h2 id="spesifikasi" className="text-base font-semibold">Spesifikasi</h2>
                <ProductSpecs specs={specs} />
              </section>
            )}
          </div>
        </article>
        {reviews && <ReviewSection {...reviews} path={path} butik />}
      </div>
    );
  }

  const [text, more] = foldText(p.description?.trim() ?? "");
  const barButton = "h-12 min-w-fit flex-[1_1_0] px-3 text-sm font-semibold @3xl:w-full @3xl:flex-none @3xl:px-4";
  const h2 = "text-lg font-semibold tracking-tight @3xl:text-xl";

  // Etalase. On a phone the wrappers vanish (`contents`), so the buy bar is an item of the page itself and sticks for its whole length. Wide: balanced
  // photo and buy column above, with description and specs paired cleanly below so neither column floats beside an empty half.
  return (
    <div className="flex flex-col gap-(--sf-section)">
      <article className="contents @3xl:grid @3xl:grid-cols-2 @3xl:items-start @3xl:gap-x-8 @3xl:gap-y-(--sf-section) @5xl:grid-cols-[minmax(0,11fr)_minmax(0,9fr)] @5xl:gap-x-12">
        {tracking}
        <div className="sf-photo relative -mb-3 grid gap-2 @3xl:col-start-1 @3xl:mb-0">
          {breadcrumb}
          <div className={`-mx-(--sf-gutter) @2xl:mx-0 ${images.length > 1 ? "@5xl:grid @5xl:grid-cols-[4.5rem_minmax(0,1fr)] @5xl:gap-3" : ""}`}>
            <ul id="foto" aria-label={`Foto ${p.title}`} className={`relative flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] motion-safe:scroll-smooth @2xl:rounded-lg ${images.length > 1 ? "@5xl:col-start-2 @5xl:row-start-1" : ""}`}>
              {(images.length > 0 ? images : [null]).map((img, i, all) => (
                <li key={img?.id ?? 0} id={`foto-${i + 1}`} className="relative w-full shrink-0 snap-center scroll-mt-[calc(var(--sf-head)+1rem)]">
                  <StoreImage base={base} image={img} sizes={PHOTO_SIZES} priority={i === 0} className="aspect-square w-full" fallbackLabel={`Belum ada foto untuk ${p.title}`} />
                  {all.length > 1 && <span className="absolute right-3 bottom-3 rounded-full bg-foreground/75 px-2.5 py-1 text-xs font-medium tabular-nums text-background @3xl:hidden">{i + 1}/{all.length}</span>}
                </li>
              ))}
            </ul>
            {images.length > 1 && <GalleryRail key={p.id} galleryId="foto" thumbs={images.map((img) => <StoreImage key={img.id} base={base} image={{ ...img, alt: "" }} sizes="64px" className="aspect-square w-full" />)} />}
          </div>
        </div>

        {/* Buy column beside the photo on tablet and desktop, aligned with the photo's top edge. */}
        <div className="grid gap-5 @max-3xl:contents @3xl:sticky @3xl:top-[calc(var(--sf-head)+1rem)] @3xl:col-start-2 @3xl:row-start-1 @3xl:-mx-1 @3xl:mt-8 @3xl:max-h-[calc(100dvh-var(--sf-head)-2rem)] @3xl:self-start @3xl:overflow-y-auto @3xl:p-1">
          <div className="grid gap-2 @max-3xl:-mb-3">
            {digitalBadge}
            <h1 className="text-2xl leading-tight font-semibold tracking-tight text-pretty break-words @5xl:text-[1.75rem]">{p.title}</h1>
            {reviews && <RatingLink {...reviews} />}
            <div aria-live="polite" className="flex flex-wrap items-baseline gap-x-2 text-sm tabular-nums has-[s]:text-(--sale)" data-testid="price">
              {perVariant((v) => {
                const sale = saleOf(v);
                return (
                  <>
                    <span className="text-2xl font-semibold tracking-tight">{rupiah(priceOf(v))}</span>
                    {sale && <><SalePercent {...sale} className="font-medium" /><s className="text-muted-foreground"><span className="sr-only">Harga normal </span>{rupiah(sale.basePrice)}</s></>}
                  </>
                );
              }) ?? <span className="text-2xl font-semibold tracking-tight">{range}</span>}
            </div>
            {perVariant((v) => {
              const sale = saleOf(v);
              return sale && (
                // The end as a date until the countdown runs, and for good without JavaScript. Once the sale is over the countdown says so alone.
                <p className="group text-sm tabular-nums text-muted-foreground" data-testid="flash-note">
                  <span className="group-has-[[data-testid=countdown]:not([role=timer])]:hidden">Flash sale berakhir </span><span className="group-has-[[data-testid=countdown]]:hidden">{tanggal(sale.endsAt)}</span> <Countdown endsAtIso={sale.endsAt.toISOString()} />
                  {sale.left !== null && sale.left <= 5 && `, sisa ${sale.left} unit`}
                </p>
              );
            })}
            {digitalDelivery}
            <Notice error={error} />
          </div>
          {sellable.length === 0 ? (
            <div role="status" className="grid gap-3">
              <div className="grid gap-1">
                <p className="font-semibold">Stok habis.</p>
                <p className="text-sm text-muted-foreground">Semua varian produk ini sedang tidak tersedia.</p>
              </div>
              <Link href={home} className={buttonVariants({ variant: "outline", className: "h-11 w-full sm:w-fit" })}>
                Lihat produk lain
              </Link>
            </div>
          ) : (
            <form action={addToCart.bind(null, store, `/products/${slug}`)} className="contents">
              <CsrfField />
              <div className="grid gap-5">
                {variants}
                {paused || quantity}
              </div>
              {!paused && <div className="sticky bottom-0 z-10 order-last -mx-(--sf-gutter) flex gap-2 border-t bg-background px-(--sf-gutter) pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] @2xl:mx-0 @2xl:px-0 @3xl:static @3xl:order-none @3xl:grid @3xl:grid-cols-1 @3xl:gap-2.5 @3xl:border-0 @3xl:p-0" data-testid="buy-bar" data-bottom-bar>
                <SubmitButton name="intent" value="cart" variant="outline" pendingText="Tunggu…" size="lg" className={barButton}><span><span className="sr-only @xs:not-sr-only">Tambah ke </span><span className="inline-block first-letter:uppercase @xs:first-letter:normal-case">keranjang</span></span></SubmitButton>
                <SubmitButton name="intent" value="buy" pendingText="Tunggu…" size="lg" className={barButton}>Beli sekarang</SubmitButton>
              </div>}
            </form>
          )}
          <div className="grid gap-1 text-sm text-muted-foreground @3xl:border-t @3xl:border-border/70 @3xl:pt-4">
            {(payment || p.kind !== "digital") && (
              <p className="leading-relaxed">{payment && <span data-testid="payment-note">{payment} </span>}{p.kind !== "digital" && "Ongkir dihitung di checkout."}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-6">
              {profile.whatsapp && <a href={waLink(profile.whatsapp, scope.storeName, { title: p.title, url })} rel="noopener noreferrer" target="_blank" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">Tanya penjual</a>}
              <ShareButton title={p.title} url={url} />
            </div>
          </div>
        </div>

        {(text || specs.length > 0) && (
          <div className={`grid gap-(--sf-section) border-t border-border pt-(--sf-section) @3xl:col-span-full ${text && specs.length > 0 ? "@3xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] @3xl:items-start @3xl:gap-x-10 @5xl:gap-x-12" : ""}`}>
            {text && (
              <section aria-labelledby="deskripsi" className="grid content-start gap-3">
                <h2 id="deskripsi" className={h2}>Deskripsi</h2>
                <div className="max-w-prose min-w-0 text-sm leading-relaxed">
                  <p className="break-words whitespace-pre-line text-pretty">{text}</p>
                  {more && (
                    // The summary is drawn under the text it opens; its room is the bottom padding.
                    <details className="group relative pb-11">
                      <summary className="absolute bottom-0 left-0 flex min-h-11 cursor-pointer list-none items-center rounded-sm font-medium underline underline-offset-4 [&::-webkit-details-marker]:hidden">
                        <span className="group-open:hidden">Selengkapnya</span>
                        <span className="hidden group-open:inline">Ringkas</span>
                      </summary>
                      <p className="break-words whitespace-pre-line text-pretty">{more}</p>
                    </details>
                  )}
                </div>
              </section>
            )}
            {specs.length > 0 && (
              <section aria-labelledby="spesifikasi" className="grid content-start gap-3">
                <h2 id="spesifikasi" className={h2}>Spesifikasi</h2>
                <ProductSpecs specs={specs} />
              </section>
            )}
          </div>
        )}
      </article>
      {reviews && <ReviewSection {...reviews} path={path} />}
      {others && others.products.length > 0 && (
        <section aria-labelledby="produk-lain" className="grid gap-5 border-t border-border pt-(--sf-section)">
          <h2 id="produk-lain" className={h2}>Produk lain</h2>
          <ProductGrid base={base} {...others} priorityCount={0} />
        </section>
      )}
    </div>
  );
}
