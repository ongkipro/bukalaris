import { Pixels } from "@/components/pixels/pixels";
import { cartCsrfToken } from "@/lib/auth-csrf";
import { CsrfProvider } from "@/lib/auth-csrf-form";
import { SignalEvent } from "@/components/pixels/runtime";
import { VisitCounter } from "@/components/visit-counter";
import { readNotice } from "@/lib/errors";
import { logoImage, mediaUrl } from "@/lib/media";
import { signalsFor } from "@/lib/signals";
import { storeOr404 } from "@/lib/storefront";
import { getPublishedLandingPage, publishedProductImages } from "@bukalaris/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { shareMeta, storeIcon, storeProfile } from "../../(shop)/_lib";
import { LandingRenderer } from "../_components/landing-renderer";
import { orderFromLanding } from "../actions";

/**
 * Public landing page (SF `/lp/<slug>`, also `/s/<store>/lp/<slug>`): lives beside the
 * `(shop)` route group, so the storefront shell and theme never wrap it (UI-6). Only the
 * published revision of an active store's page renders; drafts and other stores are a 404.
 */
export async function generateMetadata({ params }: PageProps<"/s/[store]/lp/[slug]">): Promise<Metadata> {
  const { store, slug } = await params;
  const { scope } = await storeOr404(store);
  const lp = await getPublishedLandingPage(scope, slug);
  if (!lp) return { title: scope.storeName };
  const shown = lp.document.blocks.map((b) => ("mediaId" in b && b.mediaId ? lp.media.get(b.mediaId) : undefined)).find(Boolean);
  const meta = await shareMeta(store, { title: `${lp.title} — ${scope.storeName}`, path: `/lp/${lp.slug}`, image: shown ?? (lp.product && (await publishedProductImages(scope, lp.product.id))[0]) });
  return { ...meta, ...(await storeIcon(store)) };
}

export default async function LandingPage({ params, searchParams }: PageProps<"/s/[store]/lp/[slug]">) {
  const { store, slug } = await params;
  const { error } = await searchParams;
  const { scope, base } = await storeOr404(store);
  const lp = await getPublishedLandingPage(scope, slug);
  if (!lp) notFound();
  const [signals, { closedUntil, closedMessage, logo }] = await Promise.all([signalsFor(scope.storeId), storeProfile(store)]);
  const viewed = lp.product?.status === "active" ? (lp.product.variants.find((v) => !v.trackStock || v.stock > 0) ?? lp.product.variants[0]) : undefined;
  return (
    <CsrfProvider token={await cartCsrfToken(scope)}>
      <Pixels storeId={scope.storeId} />
      {/* A page that sells one product shows that product: it counts as opened. */}
      <VisitCounter store={scope.storeSlug} landing={lp.slug} {...(viewed && { step: "product", product: lp.product!.catalogId })} />
      {signals && viewed && <SignalEvent config={signals} store={scope.storeSlug} name="ViewContent" items={[{ id: viewed.catalogId, quantity: 1, price: viewed.sale?.price ?? viewed.price }]} value={viewed.sale?.price ?? viewed.price} />}
      <LandingRenderer
        lp={lp}
        storeName={scope.storeName}
        storeHome={base || "/"}
        logo={logo ? logoImage(base, logo) : null}
        imageSrc={(m) => mediaUrl(base, m.id)}
        order={{ store: scope.storeSlug, signals, action: orderFromLanding.bind(null, store, slug) }}
        paused={closedUntil ? { until: closedUntil, message: closedMessage } : undefined}
        error={readNotice(error)}
      />
    </CsrfProvider>
  );
}
