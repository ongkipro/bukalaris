import { LandingRenderer } from "@/app/(storefront)/s/[store]/lp/_components/landing-renderer";
import { storefrontUrl } from "@/lib/storefront";
import { buttonVariants } from "@/components/ui/button";
import { sellerScope } from "@/lib/context";
import { getDraftLandingPage } from "@bukalaris/db";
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
  const lp = Number.isSafeInteger(pageId) ? await getDraftLandingPage(scope, pageId) : null;
  if (!lp) notFound();
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-canvas px-4 py-3 text-sm" role="note">
        <p>
          <strong>Pratinjau draf</strong> · {lp.title}. Pembeli tetap melihat versi yang dipublikasikan.
        </p>
        <Link href={`/seller/landing-pages/${lp.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Kembali ke editor</Link>
      </div>
      {/* `storefront-tokens`: the preview shows the seller's page as buyers see it, not in the admin palette (UI-1, D-55). */}
      <div className="storefront-tokens flex overflow-hidden rounded-lg border bg-background text-foreground" data-testid="lp-preview">
        <LandingRenderer
          lp={lp}
          storeName={scope.storeName}
          storeHome={await storefrontUrl(scope.storeSlug)}
          imageSrc={(m) => (m.productId === null ? `/seller/media/${m.id}` : `/seller/products/${m.productId}/media/${m.id}`)}
          order={{ store: scope.storeSlug, signals: null, preview: true }}
        />
      </div>
    </section>
  );
}
