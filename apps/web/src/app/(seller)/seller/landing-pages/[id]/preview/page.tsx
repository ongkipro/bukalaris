import { LandingRenderer } from "@/app/(storefront)/s/[store]/lp/_components/landing-renderer";
import { PreviewDevice } from "@/app/(seller)/seller/theme/atur/live-preview";
import { StatusBadge } from "@/components/status-badge";
import { logoImage } from "@/lib/media";
import { storefrontUrl } from "@/lib/storefront";
import { buttonVariants } from "@/components/ui/button";
import { sellerScope } from "@/lib/context";
import { getDraftLandingPage, getStoreSettings } from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";

export const metadata = { title: "Pratinjau landing page — Bukalaris" };

/**
 * SC-16: private preview of the current draft through the same renderer as the public route.
 * Images come from the session-scoped seller media route (drafts included); the order form is
 * shown but disabled, so a preview never touches a cart.
 */
export default async function LandingPreview({ params }: PageProps<"/seller/landing-pages/[id]/preview">) {
  const { id } = await params;
  const scope = await sellerScope();
  const pageId = /^[0-9]{1,15}$/.test(id) ? Number(id) : NaN;
  const [lp, settings] = await Promise.all([Number.isSafeInteger(pageId) ? getDraftLandingPage(scope, pageId) : null, getStoreSettings(scope)]);
  if (!lp) notFound();
  const logo = settings.logo ? logoImage("/seller/settings", settings.logo) : null;
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs" role="note">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <StatusBadge label="Pratinjau draf" tone="warning" />
          <p className="min-w-0 wrap-anywhere">
            <strong className="font-semibold">{lp.title}</strong> · Pembeli tetap melihat versi yang dipublikasikan.
          </p>
        </div>
        <Link href={`/seller/landing-pages/${lp.id}`} className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:min-h-11" })}>Kembali ke editor</Link>
      </div>
      {/* `storefront-tokens`: the preview shows the seller's page as buyers see it, not in the admin palette (UI-1, D-55). */}
      <PreviewDevice defaultDevice="desktop">
        <div className="storefront-tokens flex overflow-hidden rounded-lg border bg-background text-foreground" data-testid="lp-preview">
          <LandingRenderer
            lp={lp}
            storeName={scope.storeName}
            storeHome={await storefrontUrl(scope.storeSlug)}
            logo={logo}
            imageSrc={(m) => (m.productId === null ? `/seller/media/${m.id}` : `/seller/products/${m.productId}/media/${m.id}`)}
            order={{ store: scope.storeSlug, signals: null, preview: true }}
          />
        </div>
      </PreviewDevice>
    </section>
  );
}
