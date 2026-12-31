import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Providers } from "../../payments/providers.ts";
import { DomainError, requireCap, requireRead, storefrontScope, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { affiliateCommission, cart, cartLine, checkoutSession, discount, discountRedemption, flashSaleRedemption, order, orderFinancials, orderLine, orderRedaction, ORDER_STATUS_LABEL, paymentProof, product, variant } from "../../schema.ts";
import { defaultProviders } from "../../shipping/shipping.ts";
import { CART_MAX_LINES, checkoutInput, lineColumns, placeOrder, previewBasket, type CheckoutTotal, type Replaces } from "./checkout.ts";
import { REPLACEABLE, replacedBy } from "./order-replace.ts";
import { BILL_IDR, hasBill } from "./search.ts";
import { REDACTED } from "./privacy.ts";
import { pricedLine } from "./quantity-price.ts";
import { productMatching } from "./search.ts";

// C49: an order the buyer placed by chat, entered by a store member. It is a cart of this store handed to `placeOrder`, so price, promotions, shipping,
// stock and the money record are the checkout's own; the member sends variant ids, quantities and the buyer's details, never an amount.

const itemsInput = z
  .array(z.strictObject({ variantId: z.number().int().positive().safe(), quantity: z.number().int().min(1, "Jumlah barang minimal 1.").max(99, "Jumlah barang maksimal 99.") }))
  .min(1, "Pilih minimal satu barang.")
  .max(CART_MAX_LINES, `Pesanan maksimal ${CART_MAX_LINES} jenis barang.`)
  .refine((items) => new Set(items.map((i) => i.variantId)).size === items.length, "Barang yang sama cukup sekali.");
export type ChatOrderItems = z.input<typeof itemsInput>;

const f = checkoutInput.shape;
/** The checkout's own fields without affiliate code and online payment channel. A voucher crosses as its code only; the checkout decides what it is worth. */
const chatOrderInput = z.strictObject({
  items: itemsInput,
  idempotencyKey: f.idempotencyKey,
  buyerName: f.buyerName,
  buyerPhone: f.buyerPhone,
  buyerEmail: f.buyerEmail,
  shippingAddress: f.shippingAddress,
  destinationAreaId: f.destinationAreaId,
  destinationAreaLabel: f.destinationAreaLabel,
  courier: f.courier,
  shippingQuote: f.shippingQuote,
  voucherCode: f.voucherCode,
  paymentMethod: z.enum(["cod", "bank_transfer"], { error: "Pilih cara bayar." }),
});

const sellable = (scope: SellerScope) => and(eq(variant.storeId, scope.storeId), eq(product.status, "active"), eq(variant.hidden, false));

const CHOICE_PRODUCTS = 10;
const CHOICE_VARIANTS = 100; // the most one product may have (D-98), so the first product is always whole
/** T-222: per variant the pieces the order to replace holds. They are free the moment it is replaced, so the form counts them as stock. */
export type HeldStock = ReadonlyMap<number, number>;
const withHeld = <T extends { variantId: number; stock: number }>(rows: T[], held?: HeldStock): T[] => (held?.size ? rows.map((r) => ({ ...r, stock: r.stock + (held.get(r.variantId) ?? 0) })) : rows);

/** The newest products on sale that match the search, each with every visible variant; without a search simply the newest. A product that no longer fits whole is left out. */
export async function chatOrderChoices(scope: SellerScope, q: string, held?: HeldStock) {
  requireRead(scope, "orders.fulfill");
  const rows = withHeld(await inStore(scope, ({ exec }) => {
    const found = exec.select({ id: product.id }).from(product).where(and(eq(product.storeId, scope.storeId), eq(product.status, "active"), productMatching(q))).orderBy(desc(product.id)).limit(CHOICE_PRODUCTS);
    return exec
      .select({ ...lineColumns, stock: variant.stock })
      .from(variant)
      .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
      .where(and(sellable(scope), inArray(product.id, found)))
      .orderBy(desc(product.id), asc(variant.id))
      .limit(CHOICE_VARIANTS + 1);
  }), held);
  return rows.length > CHOICE_VARIANTS ? rows.filter((r) => r.productId !== rows.at(-1)!.productId) : rows;
}

/** The chosen items with their present price, in the line order of the checkout. A variant that is not on sale in this store is left out. */
export async function chatOrderDraft(scope: SellerScope, items: ChatOrderItems, held?: HeldStock) {
  requireRead(scope, "orders.fulfill");
  const quantity = new Map(items.map((i) => [i.variantId, i.quantity]));
  const found = quantity.size === 0 ? [] : await inStore(scope, ({ exec }) =>
    exec
      .select({ ...lineColumns, stock: variant.stock })
      .from(variant)
      .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
      .where(and(sellable(scope), inArray(variant.id, [...quantity.keys()])))
      .orderBy(asc(variant.id)),
  );
  const lines = withHeld(found, held).map((l) => pricedLine({ ...l, quantity: quantity.get(l.variantId)! }));
  return {
    lines,
    subtotal: lines.reduce((sum, l) => sum + l.price * l.quantity, 0),
    hasPhysical: lines.some((l) => l.productKind === "physical"),
    hasDigital: lines.some((l) => l.productKind === "digital"),
  };
}

/**
 * What an earlier order of this store gives to a new one: its items that are still on sale and in stock, and its recipient unless that was erased.
 * Prices and stock are read again by the draft. `missing`: the items left out. `held`: what this order holds itself, when it is to be replaced. Null for an unknown or another store's order.
 */
export async function chatOrderFrom(scope: SellerScope, orderId: number, held?: HeldStock) {
  requireRead(scope, "orders.fulfill");
  return inStore(scope, async ({ exec, storeId }) => {
    const [o] = await exec
      .select({ buyerName: order.buyerName, buyerPhone: order.buyerPhone, buyerEmail: order.buyerEmail, shippingAddress: order.shippingAddress, areaId: order.destinationAreaId, areaLabel: order.destinationAreaLabel, erased: orderRedaction.orderId })
      .from(order)
      .leftJoin(orderRedaction, and(eq(orderRedaction.storeId, order.storeId), eq(orderRedaction.orderId, order.id)))
      .where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
    if (!o) return null;
    const lines = await exec
      .select({ variantId: orderLine.variantId, quantity: orderLine.quantity, title: orderLine.productTitle, variant: orderLine.variantTitle, status: product.status, hidden: variant.hidden, trackStock: variant.trackStock, stock: variant.stock })
      .from(orderLine)
      .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
      .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
      .where(and(eq(orderLine.storeId, storeId), eq(orderLine.orderId, orderId)))
      .orderBy(asc(orderLine.variantId));
    const { erased, areaId, areaLabel, ...recipient } = o;
    return {
      recipient: erased ? null : recipient,
      area: !erased && areaId && areaLabel ? { id: areaId, label: areaLabel } : null,
      ...stillSold(withHeld(lines, held)),
    };
  });
}

export type OrderToReplace = {
  /** Why it cannot be changed (any more), for the member; null while it can. */
  closed: string | null;
  replacedBy: number | null;
  /** Goes back with the form (`Replaces`). */
  seenAt: number;
  held: HeldStock;
  /** The buyer's bill without the unique code of a transfer: what the new total is compared with. */
  billIdr: number;
  paymentMethod: "cod" | "manual_transfer" | "bank_transfer";
  courierCode: string | null;
  /** Its use is not given back (D-117), and a new order never takes it along by itself. */
  voucherCode: string | null;
  /** It took pieces of a flash sale; those are not given back either. */
  flash: boolean;
  /** An affiliate brought this order; a new one carries none (D-101), so the commission ends with it. */
  affiliate: boolean;
};
/** T-222: the order the form is about to replace. Only for reading: `placeOrder` looks again under a lock. Null for an unknown or another store's order. */
export async function orderToReplace(scope: SellerScope, orderId: number): Promise<OrderToReplace | null> {
  requireRead(scope, "orders.fulfill");
  return inStore(scope, async ({ exec, storeId }) => {
    const [o] = await exec
      .select({
        status: order.status, paymentMethod: order.paymentMethod, courierCode: order.courierCode, billIdr: BILL_IDR, replacedBy: replacedBy('"order"'), voucherCode: discount.code, updatedAt: order.updatedAt,
        flash: sql<boolean>`exists (select 1 from ${flashSaleRedemption} where ${flashSaleRedemption.storeId} = ${order.storeId} and ${flashSaleRedemption.orderId} = ${order.id})`,
        proof: sql<boolean>`exists (select 1 from ${paymentProof} where ${paymentProof.storeId} = ${order.storeId} and ${paymentProof.orderId} = ${order.id} and ${paymentProof.status} = 'sent')`,
        affiliate: sql<boolean>`exists (select 1 from ${affiliateCommission} where ${affiliateCommission.storeId} = ${order.storeId} and ${affiliateCommission.orderId} = ${order.id} and ${affiliateCommission.status} <> 'void')`,
      })
      .from(order)
      .leftJoin(orderFinancials, hasBill)
      .leftJoin(discountRedemption, and(eq(discountRedemption.storeId, order.storeId), eq(discountRedemption.orderId, order.id)))
      .leftJoin(discount, and(eq(discount.storeId, discountRedemption.storeId), eq(discount.id, discountRedemption.discountId)))
      .where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
    if (!o) return null;
    const { status, proof, updatedAt, ...rest } = o;
    const open = REPLACEABLE.includes(status);
    const closed = rest.replacedBy ? `Pesanan #${orderId} sudah diganti pesanan #${rest.replacedBy}.` : !open ? `Pesanan #${orderId} tidak bisa diubah lagi karena statusnya "${ORDER_STATUS_LABEL[status]}".` : proof ? "Pembeli sudah kirim bukti transfer. Buka pesanannya dan cek dulu." : null;
    const lines = closed ? [] : await exec.select({ id: orderLine.variantId, quantity: orderLine.quantity }).from(orderLine).where(and(eq(orderLine.storeId, storeId), eq(orderLine.orderId, orderId), eq(orderLine.trackStock, true)));
    return { ...rest, closed, seenAt: updatedAt.getTime(), held: new Map(lines.map((l) => [l.id, l.quantity])) };
  });
}

/** What of an earlier basket can go into a new order, and the names of what cannot. */
function stillSold(lines: { variantId: number; quantity: number; title: string; variant: string; status: string; hidden: boolean; trackStock: boolean; stock: number }[]) {
  const sold = (l: (typeof lines)[number]) => l.status === "active" && !l.hidden && (!l.trackStock || l.stock > 0);
  return { items: lines.filter(sold).map(({ variantId, quantity }) => ({ variantId, quantity })), missing: lines.filter((l) => !sold(l)).map((l) => `${l.title} · ${l.variant}`) };
}

/**
 * What an abandoned cart of this store gives to a chat order (T-204): the same as an earlier order does, without an area, because the checkout keeps none.
 * Null for a cart that is not abandoned: unknown, another store's, purged, emptied, already an order, or with a buyer who came back. `recipient` null: erased.
 */
export async function chatOrderFromCart(scope: SellerScope, sessionId: number) {
  requireRead(scope, "orders.fulfill");
  requireRead(scope, "carts.read");
  return inStore(scope, async ({ exec, storeId }) => {
    const [c] = await exec
      .select({ cartId: checkoutSession.cartId, buyerName: checkoutSession.buyerName, buyerPhone: checkoutSession.buyerPhone, buyerEmail: checkoutSession.buyerEmail, shippingAddress: checkoutSession.shippingAddress })
      .from(checkoutSession)
      .where(and(eq(checkoutSession.storeId, storeId), eq(checkoutSession.id, sessionId), eq(checkoutSession.status, "abandoned")));
    const lines = !c ? [] : await exec
      .select({ variantId: cartLine.variantId, quantity: cartLine.quantity, title: product.title, variant: variant.title, status: product.status, hidden: variant.hidden, trackStock: variant.trackStock, stock: variant.stock })
      .from(cartLine)
      .innerJoin(variant, and(eq(variant.storeId, cartLine.storeId), eq(variant.id, cartLine.variantId)))
      .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
      .where(and(eq(cartLine.storeId, storeId), eq(cartLine.cartId, c.cartId)))
      .orderBy(asc(cartLine.variantId));
    if (!c || lines.length === 0) return null;
    const { cartId, ...typed } = c;
    const erased = Object.values(typed).includes(REDACTED);
    return { cartId, recipient: erased ? null : { ...typed, buyerName: typed.buyerName ?? "", buyerPhone: typed.buyerPhone ?? "" }, area: null, ...stillSold(lines) };
  });
}

/** The checkout speaks to a buyer with a cart; here a member reads it. */
const FOR_MEMBER: Record<string, string> = {
  out_of_stock: "Stok salah satu barang tidak cukup. Periksa jumlahnya.",
  unavailable: "Salah satu barang tidak lagi dijual. Hapus dari pesanan.",
  idempotency_conflict: "Isi form ini berubah setelah pesanannya dibuat. Muat ulang halaman.",
  voucher_scope: "Voucher tidak berlaku untuk isi pesanan ini.",
  shipping_not_ready: "Pengiriman toko belum siap. Lengkapi di menu Pengiriman.",
  store_changed: "Pengaturan pembayaran toko baru saja berubah. Muat ulang halaman.",
  cart_checked_out: "Keranjang ini sudah tidak tertinggal: pembelinya kembali ke checkout atau pesanannya sudah ada.",
};
/** The same refusal in the member's words; every other error comes back as it is. */
export const chatOrderRefusal = (err: unknown): unknown => (err instanceof DomainError && FOR_MEMBER[err.code] ? new DomainError(err.code, FOR_MEMBER[err.code]!) : err);

const chatCartId = (scope: SellerScope, key: string, items: { variantId: number; quantity: number }[]) => {
  const h = createHash("sha256").update(JSON.stringify(["chat-order", scope.storeId, scope.userId, key, items.map((i) => [i.variantId, i.quantity])])).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const previewInput = z.object({ items: itemsInput, idempotencyKey: f.idempotencyKey });
/** What this order will cost, voucher included, by the calculation that saves it (T-204). Nothing is reserved and no use of the voucher is counted. */
export async function previewChatOrder(scope: SellerScope, raw: unknown, providers: Providers = defaultProviders(), ctx: { clientIp?: string | undefined } = {}): Promise<CheckoutTotal> {
  requireCap(scope, "orders.fulfill");
  const { items, idempotencyKey } = previewInput.parse(raw);
  items.sort((a, b) => a.variantId - b.variantId);
  try {
    const { lines } = await chatOrderDraft(scope, items);
    const store = await storefrontScope(scope.exec, scope.storeSlug);
    if (lines.length !== items.length || !store) throw new DomainError("unavailable", "Salah satu barang tidak lagi dijual.");
    return await previewBasket(store, chatCartId(scope, idempotencyKey, items), lines, raw, providers.shipping, ctx);
  } catch (err) {
    throw chatOrderRefusal(err);
  }
}

/**
 * Enter an order taken by chat. The cart's id is derived from the store, the member, the form's key and the items: a double submit meets the same cart and
 * gets the same order, and other items under a used key are refused as a conflict. No affiliate, click or ad context goes with it.
 * `from.replaces` (T-222, "Ubah pesanan"): the order it takes the place of, ended in the same transaction; without it nothing changes.
 * `from.cartSession` (T-204): the abandoned checkout it comes from; that cart then counts as recovered. `from.shownTotal`: see `EnteredBy`.
 */
export async function placeChatOrder(scope: SellerScope, raw: unknown, providers: Providers = defaultProviders(), ctx: { clientIp?: string | undefined } = {}, from: { cartSession?: number | undefined; shownTotal?: number | undefined; replaces?: Replaces | undefined } = {}): Promise<{ orderId: number; replayed: boolean }> {
  requireCap(scope, "orders.fulfill");
  const { items, ...input } = chatOrderInput.parse(raw);
  items.sort((a, b) => a.variantId - b.variantId);
  const cartId = chatCartId(scope, input.idempotencyKey, items);
  let fromCart: string | undefined;
  if (from.cartSession !== undefined) {
    requireCap(scope, "carts.read");
    // Any state of the session: a repeated submit has to reach its own order. The order transaction demands an abandoned one.
    const [s] = await inStore(scope, ({ exec }) => exec.select({ cartId: checkoutSession.cartId }).from(checkoutSession).where(and(eq(checkoutSession.storeId, scope.storeId), eq(checkoutSession.id, from.cartSession!))));
    if (!s) throw new DomainError("cart_checked_out", FOR_MEMBER.cart_checked_out!);
    fromCart = s.cartId;
  }
  await inStore(scope, async ({ exec: tx }) => {
    // A concurrent duplicate waits here for the first one, then finds the cart already filled (or already ordered) and changes nothing.
    const [made] = await tx.insert(cart).values({ id: cartId, storeId: scope.storeId }).onConflictDoNothing().returning({ id: cart.id });
    if (!made) return;
    const known = await tx
      .select({ id: variant.id })
      .from(variant)
      .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
      .where(and(sellable(scope), inArray(variant.id, items.map((i) => i.variantId))));
    if (known.length !== items.length) throw new DomainError("not_found", "Salah satu barang tidak dijual di toko ini.");
    await tx.insert(cartLine).values(items.map((i) => ({ ...i, cartId, storeId: scope.storeId })));
  });
  try {
    return await placeOrder(scope.exec, cartId, input, providers, ctx, { userId: scope.userId, fromCart, shownTotal: from.shownTotal, replaces: from.replaces });
  } catch (err) {
    throw chatOrderRefusal(err);
  }
}
