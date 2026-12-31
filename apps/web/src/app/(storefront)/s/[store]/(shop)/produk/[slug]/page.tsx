import { Notice } from "@/components/notice";
import { QuantityInput } from "@/components/quantity-input";
import { buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SignalEvent } from "@/components/pixels/runtime";
import { pausedText } from "@/components/store-pause";
import { VisitCounter } from "@/components/visit-counter";
import { rupiah, tanggal } from "@/lib/format";
import { mediaUrl } from "@/lib/media";
import { signalsFor } from "@/lib/signals";
import { bankTransferReady, bulkOffer, canonicalSlug, cardFlashPrices, coverImages, flashPrices, getPublishedProduct, listPublishedProductPage, productReviews, publishedProductImages, storeTakesCod, type StorefrontScope } from "@bukalaris/db";
import { storefrontHome } from "@/lib/storefront";
import { ChevronLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ProductGrid, SalePercent } from "../../_components/product-grid";
import { RatingLink, ReviewSection, reviewJsonLd } from "../../_components/product-reviews";
import { ProductSpecs, productSpecs } from "../../_components/product-specs";
import { ShareButton } from "../../_components/share-button";
import { VariantShown } from "../../_components/variant-shown";
import { shareMeta, storeShell, type ThemeView, waLink } from "../../_lib";
import { BreadcrumbJsonLd } from "../../_components/breadcrumb-json-ld";
import { ProductView } from "../../_themes";
import { cardRatings } from "../../_themes/parts";
import { addToCart } from "../../actions";
import { Countdown } from "../../promo/countdown";

export async function generateMetadata({ params }: PageProps<"/s/[store]/produk/[slug]">): Promise<Metadata> {
  const { store, slug } = await params;
  const { scope } = await storeShell(store);
  const p = await getPublishedProduct(scope, slug);
  if (!p) return { title: scope.storeName };
  const [image] = await publishedProductImages(scope, p.id);
  const minPrice = Math.min(...p.variants.map((v) => v.price));
  const description = p.description?.trim() || `${p.title} di ${scope.storeName} — mulai ${rupiah(minPrice)}.`;
  return shareMeta(store, { title: `${p.title} — ${scope.storeName}`, path: `/produk/${canonicalSlug(p)}`, description, image });
}

/** A long description in two parts, cut at the end of a line or a sentence; one part when it is short or has no such place. */
function foldText(text: string): [string, string?] {
  const head = text.length > 600 ? /^[\s\S]{160,}(?:\n|[^\s\d][.!?](?=\s))/.exec(text.slice(0, 480))?.[0] : undefined;
  return head ? [head, text.slice(head.length).replace(/^ +/, "")] : [text];
}

/** "Produk lain": the store's newest other products, with what their cards need. Two whole rows of a wide page; a wall of photos goes on. */
async function otherProducts(scope: StorefrontScope, productId: number, view: ThemeView) {
  const n = view.look.photo === "asli" ? 20 : Number(view.look.wide) * 2;
  const products = (await listPublishedProductPage(scope, { limit: n + 1 }, "newest")).products.filter((o) => o.id !== productId).slice(0, n);
  const ids = products.map((o) => o.id);
  const [covers, flash, ratings] = await Promise.all([coverImages(scope, ids), cardFlashPrices(scope, ids), cardRatings(scope, view, ids)]);
  return { products, covers, flash, ratings };
}

export default async function ProductPage({ params, searchParams }: PageProps<"/s/[store]/produk/[slug]">) {
  const { store, slug } = await params;
  const { error, ulasan } = await searchParams;
  const { scope, base, profile } = await storeShell(store);
  const home = base || "/";
  const p = await getPublishedProduct(scope, slug);
  if (!p) notFound();
  if (canonicalSlug(p) !== slug) permanentRedirect(`${base}/produk/${canonicalSlug(p)}`);
  const [images, reviews, flash, others] = await Promise.all([
    publishedProductImages(scope, p.id),
    productReviews(scope, p.id, Number(ulasan) || 1),
    flashPrices(scope, [p.id]),
    otherProducts(scope, p.id, profile),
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
  const path = `${base}/produk/${canonicalSlug(p)}`;
  const publicBase = await storefrontHome(scope.storeSlug);
  const url = `${publicBase}/produk/${canonicalSlug(p)}`;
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
      <BreadcrumbJsonLd scope={scope} steps={[{ name: p.title, path: `/produk/${canonicalSlug(p)}` }]} />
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
          return (
            <label key={v.id} className="relative flex min-h-[46px] min-w-14 max-w-full cursor-pointer flex-col justify-center rounded-lg border border-input px-4 py-2 text-center text-sm transition-colors hover:bg-muted/50 has-checked:border-primary has-checked:bg-primary/10 has-checked:ring-1 has-checked:ring-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:cursor-not-allowed has-disabled:border-dashed has-disabled:bg-muted/40 has-disabled:text-muted-foreground">
              <input type="radio" name="variantId" value={v.id} defaultChecked={v.id === first?.id} disabled={out} required className="absolute inset-0 size-full cursor-[inherit] opacity-0" />
              <span className={`font-medium break-words ${out ? "line-through" : ""}`}>{v.title}</span>
              {noScriptPrice(v)}
              {/* The stock is named only when it matters for the choice. */}
              {v.trackStock && v.stock <= 5 && <span className="tabular-nums text-muted-foreground">{out ? "Stok habis" : `Sisa ${v.stock}`}</span>}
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

  const [text, more] = foldText(p.description?.trim() ?? "");
  const h2 = "sf-part-title text-lg font-semibold tracking-tight @3xl:text-xl";
  return (
    <ProductView
      view={profile}
      base={base}
      id={p.id}
      title={p.title}
      images={images}
      tracking={tracking}
      breadcrumb={breadcrumb}
      badge={digitalBadge}
      rating={reviews && <RatingLink {...reviews} />}
      price={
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
      }
      flashNote={perVariant((v) => {
        const sale = saleOf(v);
        return sale && (
          // The end as a date until the countdown runs, and for good without JavaScript. Once the sale is over the countdown says so alone.
          <p className="group text-sm tabular-nums text-muted-foreground" data-testid="flash-note">
            <span className="group-has-[[data-testid=countdown]:not([role=timer])]:hidden">Flash sale berakhir </span><span className="group-has-[[data-testid=countdown]]:hidden">{tanggal(sale.endsAt)}</span> <Countdown endsAtIso={sale.endsAt.toISOString()} />
            {sale.left !== null && sale.left <= 5 && `, sisa ${sale.left} unit`}
          </p>
        );
      })}
      digitalNote={digitalDelivery}
      error={<Notice error={error} />}
      soldOut={
        sellable.length === 0 && (
          <div role="status" className="grid gap-3">
            <div className="grid gap-1">
              <p className="font-semibold">Stok habis.</p>
              <p className="text-sm text-muted-foreground">Semua varian produk ini sedang tidak tersedia.</p>
            </div>
            <Link href={home} className={buttonVariants({ variant: "outline", className: "h-11 w-full sm:w-fit" })}>
              Lihat produk lain
            </Link>
          </div>
        )
      }
      action={addToCart.bind(null, store, `/produk/${slug}`)}
      variants={variants}
      quantity={paused || quantity}
      paused={Boolean(paused)}
      help={
        <div className="grid gap-1 text-sm text-muted-foreground">
          {(payment || p.kind !== "digital") && (
            <p className="leading-relaxed">{payment && <span data-testid="payment-note">{payment} </span>}{p.kind !== "digital" && "Ongkir dihitung di checkout."}</p>
          )}
          <div className="flex flex-wrap items-center gap-x-6">
            {profile.whatsapp && <a href={waLink(profile.whatsapp, scope.storeName, { title: p.title, url })} rel="noopener noreferrer" target="_blank" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">Tanya penjual</a>}
            <ShareButton title={p.title} url={url} />
          </div>
        </div>
      }
      text={p.description?.trim() ?? ""}
      description={
        text && (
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
        )
      }
      specs={
        specs.length > 0 && (
          <section aria-labelledby="spesifikasi" className="grid content-start gap-3">
            <h2 id="spesifikasi" className={h2}>Spesifikasi</h2>
            <ProductSpecs specs={specs} />
          </section>
        )
      }
      reviews={reviews && <ReviewSection {...reviews} path={path} />}
      others={
        others.products.length > 0 && (
          <section aria-labelledby="produk-lain" className="grid gap-5 border-t border-border pt-(--sf-section)">
            <h2 id="produk-lain" className={h2}>Produk lain</h2>
            <ProductGrid base={base} {...others} view={profile} priorityCount={0} />
          </section>
        )
      }
    />
  );
}
