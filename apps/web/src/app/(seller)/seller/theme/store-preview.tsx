import { homeData, HomeView } from "@/app/(storefront)/s/[store]/(shop)/_components/home-view";
import { ShellFooter, ShellHeader } from "@/app/(storefront)/s/[store]/(shop)/_components/shell";
import { homeGrid, storeAccentAttr, storeShell } from "@/app/(storefront)/s/[store]/(shop)/_lib";
import { logoImage } from "@/lib/media";
import type { Template } from "@bukalaris/db";

/** T-136, T-143: the seller host serves no storefront path, so the logo and the product images come through Seller Admin's own routes. */
const sellerImageBase = (productId: number | null) => (productId === null ? "/seller" : `/seller/products/${productId}`);

/**
 * The store's home as the storefront draws it, in the page and never in a frame (D-56). `inert` makes it a picture: no link, search or cart inside it can be
 * used. `slug` comes from the seller scope; the caller has checked `settings.manage`.
 */
export async function StorePreview({ slug, theme, template }: { slug: string; theme: "responsive" | "mobile"; template: Template }) {
  const { scope, base, profile, collections, menus } = await storeShell(slug);
  const page = await homeGrid(slug, undefined);
  const shell = { storeName: scope.storeName, base, template, description: profile.description, whatsapp: profile.whatsapp, contact: profile, menus, logo: profile.logo && logoImage("/seller/settings", profile.logo) };
  return (
    <div inert data-testid="theme-preview" data-preview-theme={theme} data-preview-template={template} className="storefront-tokens overflow-hidden rounded-xl border bg-background text-foreground">
      <div data-theme={theme} data-template={template} data-store-accent={storeAccentAttr(profile.accent)} className="sf">
        <div className="sf-shell flex w-full flex-col bg-background">
          <ShellHeader {...shell} />
          <div className="sf-wrap @container py-6">
            <HomeView base={base} storeName={scope.storeName} description={profile.description} collections={collections} page={page} data={await homeData(scope, page, template)} template={template} imageBase={sellerImageBase} />
          </div>
          <ShellFooter {...shell} />
        </div>
      </div>
    </div>
  );
}
