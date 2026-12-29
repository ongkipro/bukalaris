/**
 * Harga grosir (T-213, D-112): one step per variant, "from N pieces, each costs Rp X". The one reading of it for the cart, the order, the chat order and
 * every page; only `order_line_change_variant` (migration 0068) repeats it in SQL. No import, so client components may use it.
 * // lazy: two columns on `variant`; a table of steps when sellers ask for a second step.
 */
export type QuantityPriced = { price: number; bulkMinQuantity: number | null; bulkPrice: number | null };
export type BulkOffer = { min: number; price: number };

/** The step that holds now. One that is not below the normal price (which may have been lowered since) is no offer. */
export const bulkOffer = (v: QuantityPriced): BulkOffer | null =>
  v.bulkMinQuantity !== null && v.bulkPrice !== null && v.bulkPrice < v.price ? { min: v.bulkMinQuantity, price: v.bulkPrice } : null;

/** What one piece costs when `quantity` of this variant are bought together. */
export function unitPriceAt(v: QuantityPriced, quantity: number): number {
  const offer = bulkOffer(v);
  return offer && quantity >= offer.min ? offer.price : v.price;
}

/** A cart line with its price at this quantity; `normalPrice` is the price of one. */
export const pricedLine = <T extends QuantityPriced & { quantity: number }>(l: T) => ({ ...l, normalPrice: l.price, price: unitPriceAt(l, l.quantity), bulk: bulkOffer(l) });
