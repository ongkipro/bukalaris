import "server-only";
import { signalsFor } from "@/lib/signals";
import { variantCatalogIds, type StorefrontScope } from "@bukalaris/db";
import { SignalEvent } from "./runtime";

/** AddToCart signal (T-38) for the line the buyer just added (cart page, or checkout after "Beli sekarang"); `added` is display input, validated against the cart. */
export async function addToCartSignal(scope: StorefrontScope, lines: { variantId: number; price: number }[], added: string) {
  const m = /^([0-9]{1,15}):([0-9]{1,2})$/.exec(added);
  const line = m ? lines.find((l) => l.variantId === Number(m[1])) : undefined;
  if (!line) return null;
  const signals = await signalsFor(scope.storeId);
  if (!signals) return null;
  const quantity = Math.min(Math.max(Number(m![2]), 1), 99);
  const [catalogId] = await variantCatalogIds(scope, [line.variantId]);
  if (!catalogId) return null;
  return <SignalEvent config={signals} store={scope.storeSlug} name="AddToCart" items={[{ id: catalogId, quantity, price: line.price }]} value={line.price * quantity} />;
}
