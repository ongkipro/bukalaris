import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { sellerScope } from "@/lib/context";
import { logoImage } from "@/lib/media";
import { themeLabel } from "@/lib/status";
import { can, coverImages, getStoreSettings } from "@bukalaris/db";
import type { Metadata } from "next";
import Link from "next/link";
import { HomeView } from "@/app/(storefront)/s/[store]/(shop)/_components/home-view";
import { ShellFooter, ShellHeader } from "@/app/(storefront)/s/[store]/(shop)/_components/shell";
import { homeGrid, storeAccentAttr, storeShell } from "@/app/(storefront)/s/[store]/(shop)/_lib";

// SC-10 theme preview before publish (T-10, D-56). Owner only (`settings.manage`, the same capability that saves the theme).
// The store comes from the seller scope, never from the URL; `?theme=` picks only which of the two built-in themes to draw.
// The public storefront has no such input: it always renders the saved theme.
export const metadata: Metadata = { title: "Pratinjau tema — Bukalaris", robots: { index: false, follow: false } };

const themes = ["responsive", "mobile"] as const;
/** T-136, T-143: the seller host serves no storefront path, so the logo and the product images come through Seller Admin's own routes. */
const SELLER_LOGO_BASE = "/seller/settings";
const sellerImageBase = (productId: number) => `/seller/products/${productId}`;

export default async function ThemePreviewPage({ searchParams }: PageProps<"/seller/settings/preview">) {
  const scope = await sellerScope();
  if (!can(scope, "settings.manage"))
    return (
      <section className="grid max-w-2xl gap-6">
        <PageHeader title="Pratinjau tema" />
        <p role="note" data-testid="preview-denied" className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">Hanya pemilik toko yang dapat melihat pratinjau tema.</p>
      </section>
    );
  const { slug, theme: saved } = await getStoreSettings(scope);
  const asked = (await searchParams).theme;
  const theme = themes.find((t) => t === asked) ?? themes.find((t) => t === saved) ?? "responsive";
  const { scope: sf, base, profile, collections, pages, promo } = await storeShell(slug);
  const page = await homeGrid(slug, undefined);
  const covers = await coverImages(sf, page.products.map((p) => p.id));
  const shell = { storeName: sf.storeName, base, whatsapp: profile.whatsapp, collections, pages, promo, logo: profile.logo && logoImage(SELLER_LOGO_BASE, profile.logo) };
  return (
    <section className="grid gap-6">
      <PageHeader
        title="Pratinjau tema"
        description={`Beranda toko dengan tema ${themeLabel[theme]}${theme === saved ? " (tema yang sedang aktif)" : ""}. Belum disimpan: pembeli tetap melihat tema aktif sampai Anda menyimpan di Pengaturan.`}
        back={{ href: "/seller/settings", label: "Kembali ke pengaturan" }}
      />
      <nav aria-label="Pilih tema pratinjau" className="flex flex-wrap gap-2">
        {themes.map((t) => (
          <Link
            key={t}
            href={`/seller/settings/preview?theme=${t}`}
            aria-current={t === theme ? "page" : undefined}
            data-testid={`preview-theme-${t}`}
            className={buttonVariants({ variant: t === theme ? "default" : "outline" })}
          >
            {themeLabel[t]}
          </Link>
        ))}
      </nav>
      {/* `inert`: the frame is a picture of the shop, so no link, search, cart or checkout inside it can be used (D-56). overflow-hidden keeps the sticky header inside the frame. */}
      {/* `storefront-tokens`: the preview shows the store as buyers see it, not in the admin palette (UI-1, D-55). */}
      <div inert data-testid="theme-preview" data-preview-theme={theme} className="storefront-tokens overflow-hidden rounded-xl border bg-background text-foreground">
        <div data-theme={theme} data-store-accent={storeAccentAttr(profile.accent)} className="sf">
          <div className="sf-shell flex w-full flex-col bg-background">
            <ShellHeader {...shell} />
            <div className="sf-wrap @container py-6">
              <HomeView base={base} description={profile.description} collections={collections} page={page} covers={covers} imageBase={sellerImageBase} />
            </div>
            <ShellFooter {...shell} />
          </div>
        </div>
      </div>
    </section>
  );
}
