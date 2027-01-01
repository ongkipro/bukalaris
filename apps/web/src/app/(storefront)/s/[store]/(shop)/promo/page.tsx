import { CopyButton } from "@/components/copy-button";
import { buttonVariants } from "@/components/ui/button";
import { rupiah, tanggal } from "@/lib/format";
import { cardFlashPrices, coverImages, freeShippingFrom, storefrontPromotions } from "@bukalaris/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { afterFlash, FlashStrip, fullRow } from "../_components/flash-strip";
import { FreeShipping } from "../_components/free-shipping";
import { Hero } from "../_components/hero";
import { EmptyState, ProductGrid } from "../_components/product-grid";
import { GRID_PAGE, gridHref, shareMeta, storeShell } from "../_lib";
import { cardRatings } from "../_themes/parts";

export async function generateMetadata({ params }: PageProps<"/s/[store]/promo">): Promise<Metadata> {
  const { store } = await params;
  const { scope } = await storeShell(store);
  const promo = await storefrontPromotions(scope);
  if (!promo) return { title: scope.storeName };
  return shareMeta(store, { title: `${promo.hub.title} — ${scope.storeName}`, path: "/promo", description: promo.hub.subtitle, image: promo.banner });
}

type Promo = NonNullable<Awaited<ReturnType<typeof storefrontPromotions>>>;
type Voucher = Promo["vouchers"][number];

/** One voucher as a line, what it gives at the left and its code to copy at the right. */
function VoucherRow({ v }: { v: Voucher }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 text-sm tabular-nums" data-testid="promo-voucher">
      <p className="grid">
        <strong className="text-base font-semibold">{voucherText(v)}</strong>
        <span className="text-muted-foreground">{v.minPurchaseIdr > 0 ? `Min. belanja ${rupiah(v.minPurchaseIdr)}` : "Tanpa minimum belanja"}, sampai {tanggal(v.endsAt)}</span>
      </p>
      <div className="flex min-w-0 items-center gap-3 [&_button]:h-11 [&_button]:rounded-lg [&_button]:border [&_button]:border-(--button-border) [&_button]:px-3.5 [&_button]:text-sm [&_button]:text-foreground">
        <span className="min-w-0 rounded-md border border-dashed border-input bg-muted/60 px-2.5 py-1.5 font-mono text-sm font-semibold tracking-wide break-all text-foreground">{v.code}</span>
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
  const [covers, flash, ratings] = await Promise.all([coverImages(scope, ids), cardFlashPrices(scope, ids), cardRatings(scope, profile, ids)]);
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
  const h2 = "sf-part-title scroll-mt-[calc(var(--sf-under)+1rem)] text-lg font-semibold tracking-tight @3xl:text-xl";
  // A voucher for the whole store names no products of its own: whole rows of what the flash sale above does not show already, and the way to the rest.
  const others = promo.products.filter((p) => !promo.flashes.some((f) => f.productId === p.id));
  const row = fullRow(profile.look);
  const some = others.length >= row && promo.vouchers.some((v) => v.scope === "all" && v.kind !== "free_shipping");
  const products = some ? others.slice(0, Math.floor(others.length / row) * row) : afterFlash(promo.products, promo.flashes, row, true);
  const jumps = [
    promo.flashes.length > 0 && { href: "#flash", label: `Flash sale (${promo.flashes.length})` },
    promo.vouchers.length > 0 && { href: "#voucher", label: `Voucher (${promo.vouchers.length})` },
    products.length > 0 && { href: "#discounted", label: "Produk promo" },
  ].filter((x): x is { href: string; label: string } => Boolean(x));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-(--sf-section)">
      <div className="sf-promo-hero grid gap-4">
        <Hero base={base} image={promo.banner} title={promo.hub.title} subtitle={promo.hub.subtitle} ctaLabel={promo.hub.bannerCtaLabel} ctaHref={promo.hub.bannerCtaHref} as="h1" sizes={profile.template === "minimalis" ? "100vw" : undefined} className={promo.banner ? (profile.template === "minimalis" ? "sf-banner" : "-mt-(--sf-main-pt) @2xl:mt-0") : ""} />
        {freeShipping && <div className="text-muted-foreground">{freeShipping}</div>}
      </div>
      {jumps.length >= 2 && (
        <nav aria-label="Bagian halaman promo" className="-my-2 flex gap-2 overflow-x-auto [scrollbar-width:none] @2xl:flex-wrap">
          {jumps.map((j) => (
            <a key={j.href} href={j.href} className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-muted px-4 text-sm font-medium whitespace-nowrap text-foreground transition-colors hover:bg-border/70">
              {j.label}
            </a>
          ))}
        </nav>
      )}
      {empty && emptyState}
      {promo.flashes.length > 0 && <FlashStrip base={base} items={promo.flashes} covers={covers} all />}
      {promo.vouchers.length > 0 && (
        <section aria-labelledby="voucher" className="sf-promo-vouchers grid gap-3">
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
                {some && <Link href={`${gridHref(base || "/", "default", null, GRID_PAGE * 2)}#produk`} className="-my-2 inline-flex min-h-11 shrink-0 items-center text-sm font-medium underline-offset-4 hover:underline @3xl:my-0 @3xl:min-h-7">Lihat semua<span className="sr-only"> produk</span></Link>}
              </div>
              <ProductGrid base={base} products={products} covers={covers} flash={flash} ratings={ratings} view={profile} priorityCount={0} />
            </section>
          )}
          {promo.featured.length > 0 && (
            <nav aria-label="Koleksi promo" className="grid gap-2">
              <p className="text-sm font-medium text-muted-foreground">Koleksi promo</p>
              <ul className="flex flex-wrap gap-2 text-sm">{promo.featured.map((c) => <li key={c.id}><Link href={`${base}/kategori/${c.slug}`} className="inline-flex min-h-11 items-center rounded-full bg-muted px-4 font-medium text-foreground transition-colors hover:bg-border/70">{c.title}</Link></li>)}</ul>
            </nav>
          )}
        </div>
      )}
    </div>
  );
}
