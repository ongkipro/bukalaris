import { CopyButton } from "@/components/copy-button";
import { buttonVariants } from "@/components/ui/button";
import { rupiah, tanggal } from "@/lib/format";
import { cardFlashPrices, coverImages, freeShippingFrom, productRatings, storefrontPromotions } from "@bukalaris/db";
import { ChevronLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { afterFlash, FlashStrip, ROW } from "../_components/flash-strip";
import { FreeShipping } from "../_components/free-shipping";
import { Hero } from "../_components/hero";
import { collectionPill, EmptyState, ProductGrid, SaleBadge } from "../_components/product-grid";
import { StoreImage } from "../_components/store-image";
import { GRID_PAGE, gridHref, storeShell } from "../_lib";
import { Countdown } from "./countdown";

export async function generateMetadata({ params }: PageProps<"/s/[store]/promo">): Promise<Metadata> {
  const { store } = await params;
  const { scope } = await storeShell(store);
  const promo = await storefrontPromotions(scope);
  return { title: promo ? `${promo.hub.title} — ${scope.storeName}` : scope.storeName };
}

type Promo = NonNullable<Awaited<ReturnType<typeof storefrontPromotions>>>;
type Voucher = Promo["vouchers"][number];

/** Etalase: one voucher as a line, what it gives at the left and its code to copy at the right. */
function VoucherRow({ v }: { v: Voucher }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 text-sm tabular-nums" data-testid="promo-voucher">
      <p className="grid">
        <strong className="text-base font-semibold">{voucherText(v)}</strong>
        <span className="text-muted-foreground">{v.minPurchaseIdr > 0 ? `Min. belanja ${rupiah(v.minPurchaseIdr)}` : "Tanpa minimum belanja"}, sampai {tanggal(v.endsAt)}</span>
      </p>
      <div className="flex -mr-2 min-w-0 items-center gap-3 [&_button]:h-11 [&_button]:px-0 [&_button]:text-sm [&_button]:text-foreground">
        <span className="min-w-0 font-mono break-all text-muted-foreground">{v.code}</span>
        <CopyButton value={v.code} label={`kode ${v.code}`} />
      </div>
    </li>
  );
}

const voucherText = (v: { kind: "percent" | "fixed" | "free_shipping"; value: number; maxDiscountIdr: number | null }) =>
  v.kind === "free_shipping" ? "Gratis ongkir kurir" : v.kind === "fixed" ? `Potongan ${rupiah(v.value)}` : `Diskon ${(v.value / 100).toLocaleString("id-ID")}%${v.maxDiscountIdr ? `, maksimal ${rupiah(v.maxDiscountIdr)}` : ""}`;

export default async function PromoPage({ params }: PageProps<"/s/[store]/promo">) {
  const { store } = await params;
  const { scope, base, profile } = await storeShell(store);
  const promo = await storefrontPromotions(scope);
  if (!promo) notFound();
  const ids = [...new Set([...promo.products.map((p) => p.id), ...promo.flashes.map((f) => f.productId)])];
  const [covers, flash, ratings] = await Promise.all([coverImages(scope, ids), cardFlashPrices(scope, ids), productRatings(scope, ids)]);
  const freeFrom = await freeShippingFrom(scope);
  const freeShipping = freeFrom !== null && <FreeShipping from={freeFrom} />;
  const empty = !freeShipping && promo.vouchers.length === 0 && promo.flashes.length === 0 && promo.products.length === 0;
  const emptyState = (
    <EmptyState
      title="Belum ada promo yang berlaku."
      hint="Cek lagi nanti atau lihat semua produk toko."
      action={<Link href={base || "/"} className={buttonVariants({ variant: "outline", className: "h-11 px-5" })}>Lihat semua produk</Link>}
    />
  );
  if (profile.template !== "butik") {
    const h2 = "text-lg font-semibold tracking-tight @3xl:text-xl";
    // A voucher for the whole store names no products of its own: whole rows of what the flash sale above does not show already, and the way to the rest.
    const others = promo.products.filter((p) => !promo.flashes.some((f) => f.productId === p.id));
    const some = others.length >= ROW && promo.vouchers.some((v) => v.scope === "all" && v.kind !== "free_shipping");
    const products = some ? others.slice(0, Math.floor(others.length / ROW) * ROW) : afterFlash(promo.products, promo.flashes, true);
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-(--sf-section)">
        <div className="grid gap-4">
          <Hero base={base} image={promo.banner} title={promo.hub.title} subtitle={promo.hub.subtitle} ctaLabel={promo.hub.bannerCtaLabel} ctaHref={promo.hub.bannerCtaHref} as="h1" className={promo.banner ? "-mt-(--sf-main-pt) @2xl:mt-0" : ""} />
          {freeShipping && <div className="text-muted-foreground">{freeShipping}</div>}
        </div>
        {empty && emptyState}
        {promo.flashes.length > 0 && <FlashStrip base={base} items={promo.flashes} covers={covers} all />}
        {promo.vouchers.length > 0 && (
          <section aria-labelledby="voucher" className="grid gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 id="voucher" className={h2}>Voucher toko</h2>
              <p className="text-sm text-muted-foreground">Masukkan kode di checkout</p>
            </div>
            <ul className="divide-y border-y">{promo.vouchers.map((v) => <VoucherRow key={v.code} v={v} />)}</ul>
          </section>
        )}
        {(products.length > 0 || promo.featured.length > 0) && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
            {products.length > 0 && (
              <section aria-labelledby="discounted" className="grid gap-5">
                <div className="flex items-baseline justify-between gap-4">
                  <h2 id="discounted" className={h2}>Produk dengan voucher</h2>
                  {some && <Link href={`${gridHref(base || "/", "default", null, GRID_PAGE * 2)}#produk`} className="inline-flex min-h-7 shrink-0 items-center text-sm font-medium underline-offset-4 hover:underline">Lihat semua<span className="sr-only"> produk</span></Link>}
                </div>
                <ProductGrid base={base} products={products} covers={covers} flash={flash} ratings={ratings} template={profile.template} priorityCount={0} />
              </section>
            )}
            {promo.featured.length > 0 && (
              <nav aria-label="Koleksi promo">
                <ul className="flex flex-wrap gap-x-6 text-sm">{promo.featured.map((c) => <li key={c.id}><Link href={`${base}/collections/${c.slug}`} className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline">{c.title}</Link></li>)}</ul>
              </nav>
            )}
          </div>
        )}
      </div>
    );
  }
  return (
    <section className="grid gap-7">
      <nav aria-label="Jalur halaman" className="text-sm text-muted-foreground">
        <Link href={base || "/"} className="inline-flex min-h-8 items-center gap-1 rounded-sm py-1 transition-colors hover:text-foreground">
          <ChevronLeftIcon className="size-4" aria-hidden />
          Beranda
        </Link>
      </nav>
      <header className="grid gap-2">
        {promo.banner && <StoreImage base={base} image={promo.banner} sizes="(min-width: 1152px) 1104px, 100vw" priority className="mb-2 aspect-[3/1] w-full rounded-xl" />}
        <h1 className="text-2xl font-semibold tracking-tight text-balance break-words @2xl:text-3xl">{promo.hub.title}</h1>
        {promo.hub.subtitle && <p className="max-w-prose text-pretty text-muted-foreground">{promo.hub.subtitle}</p>}
        {promo.hub.bannerCtaLabel && promo.hub.bannerCtaHref && <Link href={`${base}${promo.hub.bannerCtaHref}`} className="inline-flex min-h-11 w-fit items-center rounded-full border border-input px-4 text-sm font-medium hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">{promo.hub.bannerCtaLabel}</Link>}
      </header>
      {freeShipping}
      {empty && emptyState}
      {promo.flashes.length > 0 && (
        <section aria-labelledby="flash" className="grid gap-3">
          <h2 id="flash" className="text-xl font-semibold tracking-tight @2xl:text-2xl">Flash sale</h2>
          <ul className="grid gap-x-8 gap-y-6 @2xl:grid-cols-2">
            {promo.flashes.map((f) => {
              const left = f.stockCap === null ? null : f.stockCap - f.soldCount;
              return (
                <li key={f.id} className="flex items-start gap-4 text-sm" data-testid="flash-item">
                  <div className="relative w-28 shrink-0 overflow-hidden rounded-xl bg-muted @2xl:w-32">
                    <StoreImage base={base} image={covers.get(f.productId)} sizes="128px" className="aspect-square w-full" />
                    <SaleBadge basePrice={f.basePrice} salePrice={f.salePrice} className="absolute top-2 left-2" />
                  </div>
                  <div className="grid min-w-0 flex-1 gap-1.5">
                    <Link href={`${base}/products/${f.productSlug ?? f.productCatalogId}`} className="w-fit min-h-6 rounded-sm py-0.5 font-semibold break-words underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{f.productTitle} · {f.variantTitle}</Link>
                    <p className="flex flex-wrap items-baseline gap-2">
                      <strong className="text-lg font-bold tabular-nums">{rupiah(f.salePrice)}</strong>
                      <s className="text-muted-foreground tabular-nums"><span className="sr-only">Harga normal </span>{rupiah(f.basePrice)}</s>
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">Berakhir {tanggal(f.endsAt)}{left !== null && f.stockCap ? ` · sisa ${left} dari ${f.stockCap} unit` : ""}</p>
                    <p className="text-xs font-medium tabular-nums"><Countdown endsAtIso={f.endsAt.toISOString()} /></p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {promo.vouchers.length > 0 && (
        <section aria-labelledby="voucher" className="grid gap-3">
          <h2 id="voucher" className="text-xl font-semibold tracking-tight @2xl:text-2xl">Voucher toko</h2>
          <ul className="grid gap-3 @2xl:grid-cols-2">
            {promo.vouchers.map((v) => (
              <li key={v.code} className="grid content-between gap-2 rounded-xl bg-muted/60 p-4 text-sm" data-testid="promo-voucher">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="min-w-0 break-all font-mono text-sm tracking-tight sm:text-base">{v.code}</strong>
                  <CopyButton value={v.code} label={`kode ${v.code}`} />
                </div>
                <p className="font-semibold tabular-nums">{voucherText(v)}{v.minPurchaseIdr > 0 ? ` · minimum belanja ${rupiah(v.minPurchaseIdr)}` : ""}</p>
                <p className="text-xs leading-relaxed text-muted-foreground tabular-nums">Berlaku sampai {tanggal(v.endsAt)}. Masukkan kode di checkout; kuota dicek saat pesanan dibuat.</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {promo.featured.length > 0 && <nav aria-label="Koleksi promo"><ul className="sf-collections-list flex flex-wrap gap-2">{promo.featured.map((c) => <li key={c.id} className="sf-collections-item"><Link href={`${base}/collections/${c.slug}`} className={`sf-collection-link ${collectionPill}`}>{c.title}</Link></li>)}</ul></nav>}
      {promo.products.length > 0 && <section aria-labelledby="discounted" className="grid gap-3"><h2 id="discounted" className="text-xl font-semibold tracking-tight @2xl:text-2xl">Produk dengan voucher</h2><ProductGrid base={base} products={promo.products} covers={covers} flash={flash} template={profile.template} /></section>}
    </section>
  );
}
