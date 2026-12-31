import { Facts, Panel } from "@/components/console-section";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { sellerScope } from "@/lib/context";
import { angka, rupiah } from "@/lib/format";
import { pickerImage } from "@/lib/media-thumb";
import { productStatusLabel, publishStatusLabel } from "@/lib/status";
import { storefrontUrl } from "@/lib/storefront";
import { canonicalSlug, listPages, listStoreMedia } from "@bukalaris/db";
import { currentStorePath } from "@bukalaris/db/host";
import { ExternalLinkIcon } from "lucide-react";
import Link from "next/link";
import { PromotionEditor } from "../editor";
import { promotionPage, ReadOnly, runState } from "../shared";

export const metadata = { title: "Halaman promo — Bukalaris" };
const roundingLabel = { floor: "ke bawah", half_up: "setengah ke atas", ceil: "ke atas" } as const;

/** The store's `/promo` page, automatic free shipping and how percentages round: one set of settings, so one form. */
export default async function PromoHubPage() {
  const scope = await sellerScope();
  const { data, writable, readOnly, choices } = await promotionPage();
  const hub = data.hub;
  const [images, pages] = writable ? await Promise.all([listStoreMedia(scope), listPages(scope)]) : [[], []];
  const href = currentStorePath(hub?.bannerCtaHref ?? "");
  const targets = [
    { label: "Koleksi", options: data.collections.map((c) => ({ value: `/kategori/${c.slug}`, label: c.status === "published" ? c.title : `${c.title} (${publishStatusLabel[c.status].toLowerCase()})` })) },
    { label: "Halaman", options: pages.map((p) => ({ value: `/${p.slug}`, label: p.status === "published" ? p.title : `${p.title} (${publishStatusLabel[p.status].toLowerCase()})` })) },
    { label: "Produk", options: data.products.map((p) => ({ value: `/produk/${canonicalSlug(p)}`, label: p.status === "active" ? p.title : `${p.title} (${productStatusLabel[p.status].toLowerCase()})` })) },
  ];
  // A target whose address has changed since stays chosen: it still leads there by the old address.
  if (href && !targets.some((g) => g.options.some((o) => o.value === href))) targets.unshift({ label: "Sekarang", options: [{ value: href, label: href }] });
  const shown = data.vouchers.filter((v) => v.public && runState(v) === "active").length;
  const promoUrl = await storefrontUrl(scope.storeSlug, "/promo");
  return (
    <section className="grid gap-6">
      <PageHeader
        width="form"
        title="Halaman promo"
        badge={<StatusBadge label={hub?.enabled ? "Tampil" : "Mati"} tone={hub?.enabled ? "success" : "secondary"} />}
        action={hub?.enabled && <a href={promoUrl} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline" })}><ExternalLinkIcon data-icon="inline-start" aria-hidden />Lihat halaman promo</a>}
      />
      {readOnly && <ReadOnly>{readOnly}</ReadOnly>}
      {writable ? (
        <PromotionEditor
          type="hub"
          {...choices}
          images={images.map(pickerImage)}
          targets={targets}
          vouchers={<p className="flex flex-wrap items-center gap-x-3"><span className="font-semibold">Voucher</span><Link href="/seller/promotions" className="inline-flex min-h-6 items-center underline underline-offset-4 max-sm:min-h-11">{shown ? `${angka(shown)} voucher tampil` : "Belum ada yang tampil"}</Link></p>}
          initial={{ enabled: String(hub?.enabled ?? false), title: hub?.title ?? "Promo toko", subtitle: hub?.subtitle ?? "", bannerMediaId: String(hub?.bannerMediaId ?? ""), bannerCtaLabel: hub?.bannerCtaLabel ?? "", bannerCtaHref: href, freeShipEnabled: String(hub?.freeShipEnabled ?? false), freeShipThresholdIdr: String(hub?.freeShipThresholdIdr ?? 0), percentRounding: hub?.percentRounding ?? "floor" }}
          featured={data.featured.map((f) => f.collectionId)}
        />
      ) : (
        <Panel><Facts columns={2} items={[["Pembulatan persen", roundingLabel[hub?.percentRounding ?? "floor"]], ["Gratis ongkir otomatis", hub?.freeShipEnabled ? `mulai ${rupiah(hub.freeShipThresholdIdr)}` : "mati"]]} /></Panel>
      )}
    </section>
  );
}
