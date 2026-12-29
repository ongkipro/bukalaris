import "server-only";
import { waLink } from "@/app/(storefront)/s/[store]/(shop)/_lib";
import { buttonVariants } from "@/components/ui/button";
import { buyerStore, hostStoreScope } from "@/lib/storefront";

/** Where a buyer who cannot go on is sent: back to the store and to its WhatsApp, each only where it exists (T-214). */
export function StoreWayOut({ home, whatsapp, storeName, className }: { home?: string | undefined; whatsapp?: string | undefined; storeName: string; className?: string }) {
  if (!home && !whatsapp) return null;
  return (
    <div className={`flex flex-wrap gap-2 ${className ?? ""}`} data-testid="store-way-out">
      {whatsapp && <a href={waLink(whatsapp, storeName)} target="_blank" rel="noopener noreferrer" className={buttonVariants({ className: "h-11 max-sm:w-full" })}>Tanya penjual di WhatsApp</a>}
      {home && <a href={home} className={buttonVariants({ variant: "outline", className: "h-11 max-sm:w-full" })}>Kembali ke toko</a>}
    </div>
  );
}

/** The same on a page that knows no order or cart: only a store's own host names the store. A busy database adds nothing here. */
export async function HostStoreWayOut() {
  const store = await hostStoreScope()
    .then(async (own) => own && { name: own.storeName, whatsapp: (await buyerStore(own.storeSlug)).whatsapp })
    .catch(() => null);
  return store ? <StoreWayOut home="/" whatsapp={store.whatsapp} storeName={store.name} className="w-full justify-center" /> : null;
}
