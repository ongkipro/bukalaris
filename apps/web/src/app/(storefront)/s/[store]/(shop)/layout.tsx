import { Pixels } from "@/components/pixels/pixels";
import { PauseNotice } from "@/components/store-pause";
import { VisitCounter } from "@/components/visit-counter";
import { cartCsrfToken } from "@/lib/auth-csrf";
import { CsrfProvider } from "@/lib/auth-csrf-form";
import type { Metadata } from "next";
import { logoImage } from "@/lib/media";
import { Announcement, ShellFooter, ShellHeader, ShellTabs } from "./_components/shell";
import { storeCart, storeIcon, storeShell, themeAttrs } from "./_lib";

/**
 * Storefront shell (SF-01..06). The seller's theme (D-116) only changes presentation: its choices are attributes of `.sf` (`themeAttrs`), and
 * `data-theme="mobile"` keeps the whole shell in a 480 CSS px column (PR-8, UI-5). Pages adapt through container queries on <main>.
 */
/**
 * The root layout's title and description describe the platform, not the store. Every storefront page starts from the store's
 * own name and description instead; pages set their own title, and a store without a description gets none (`null` replaces the
 * inherited text rather than falling back to it).
 */
export async function generateMetadata({ params }: LayoutProps<"/s/[store]">): Promise<Metadata> {
  const { store } = await params;
  const { scope, profile } = await storeShell(store);
  return { ...(await storeIcon(store)), title: scope.storeName, description: profile.description.trim().replace(/\s+/g, " ").slice(0, 160) || null };
}

export default async function StoreLayout({ children, params }: LayoutProps<"/s/[store]">) {
  const { scope, base, profile, collections, promo, menus } = await storeShell((await params).store);
  const cartCount = (await storeCart((await params).store)).lines.reduce((n, l) => n + l.quantity, 0);
  const shell = { storeName: scope.storeName, base, view: profile, description: profile.description, whatsapp: profile.whatsapp, contact: profile, menus, logo: profile.logo && logoImage(base, profile.logo) };
  return (
    <CsrfProvider token={await cartCsrfToken(scope)}>
    {/* T-136 (D-69): the store's accent restyles the primary action, link underlines and focus inside the shell only (globals.css). */}
    <div {...themeAttrs(profile)} className="sf buyer-ui flex flex-1 flex-col">
      <Pixels storeId={scope.storeId} />
      <VisitCounter store={scope.storeSlug} />
      <a href="#sf-main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:ring-3 focus:ring-ring/50">
        Langsung ke konten
      </a>
      <div className="sf-shell flex min-h-dvh w-full flex-col bg-background">
        <Announcement text={profile.content.announcement} />
        <ShellHeader {...shell} cartCount={cartCount} />
        {profile.closedUntil && <PauseNotice until={profile.closedUntil} message={profile.closedMessage} className="sf-wrap grid gap-0.5 bg-muted py-3 text-sm" />}
        <main id="sf-main" tabIndex={-1} className="sf-main @container mx-auto w-full max-w-(--sf-wrap) flex-1 py-6 outline-none">
          <div className="px-(--sf-gutter)">{children}</div>
        </main>
        <ShellFooter {...shell} />
        {profile.look.bar && <ShellTabs base={base} menus={menus} categories={collections.length > 0} promo={promo} />}
      </div>
    </div>
    </CsrfProvider>
  );
}
