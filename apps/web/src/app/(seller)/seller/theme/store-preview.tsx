import { Announcement, ShellFooter, ShellHeader, ShellTabs } from "@/app/(storefront)/s/[store]/(shop)/_components/shell";
import { homeGrid, storeShell, themeAttrs, type ThemeView } from "@/app/(storefront)/s/[store]/(shop)/_lib";
import { HomeView } from "@/app/(storefront)/s/[store]/(shop)/_themes";
import { homeData } from "@/app/(storefront)/s/[store]/(shop)/_themes/parts";
import { logoImage } from "@/lib/media";

/** T-136, T-143: the seller host serves no storefront path, so the logo and the product images come through Seller Admin's own routes. */
const sellerImageBase = (productId: number | null) => (productId === null ? "/seller" : `/seller/products/${productId}`);

/**
 * The store's home as the storefront draws it, in the page and never in a frame (D-56). `inert` makes it a picture: no link, search or cart inside it can be
 * used. `slug` comes from the seller scope; the caller has checked `settings.manage`. `view` and `accent` may be a draft that is not saved (D-116).
 */
export async function StorePreview({ slug, theme, accent, view, logo = true }: { slug: string; theme: "responsive" | "mobile"; accent: string; view: ThemeView; /** Off: the seller is about to remove it. */ logo?: boolean }) {
  const { scope, base, profile, collections, promo, menus } = await storeShell(slug);
  const page = await homeGrid(slug, undefined);
  const shell = { storeName: scope.storeName, base, view, description: profile.description, whatsapp: profile.whatsapp, contact: profile, menus, logo: logo && profile.logo ? logoImage("/seller/settings", profile.logo) : null };
  return (
    // Clipped, not hidden: the header and the bottom bar then stick to whatever scrolls around it.
    <div inert data-testid="theme-preview" data-preview-theme={theme} data-preview-template={view.template} className="storefront-tokens overflow-clip rounded-xl border bg-background text-foreground">
      <div {...themeAttrs({ ...view, theme, accent })} className="sf">
        <div className="sf-shell flex w-full flex-col bg-background">
          <Announcement text={view.content.announcement} />
          <ShellHeader {...shell} />
          <div className="sf-main @container mx-auto w-full max-w-(--sf-wrap) py-6">
            <div className="px-(--sf-gutter)"><HomeView base={base} storeName={scope.storeName} description={profile.description} collections={collections} page={page} data={await homeData(scope, page, view, collections)} view={view} imageBase={sellerImageBase} /></div>
          </div>
          <ShellFooter {...shell} />
          {view.look.bar && <ShellTabs base={base} menus={menus} categories={collections.length > 0} promo={promo} />}
        </div>
      </div>
    </div>
  );
}
