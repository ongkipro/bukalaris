import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Providers } from "../../payments/providers.ts";
import { DomainError, requireCap, requireRead, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { cart, cartLine, order, orderLine, orderRedaction, product, variant } from "../../schema.ts";
import { defaultProviders } from "../../shipping/shipping.ts";
import { CART_MAX_LINES, checkoutInput, lineColumns, placeOrder } from "./checkout.ts";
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

const sellable = (scope: SellerScope) => and(eq(variant.storeId, scope.storeId), eq(product.status, "active"));

const CHOICE_PRODUCTS = 10;
const CHOICE_VARIANTS = 100; // the most one product may have (D-98), so the first product is always whole
/** The newest products on sale that match the search, each with every variant; without a search simply the newest. A product that no longer fits whole is left out. */
export async function chatOrderChoices(scope: SellerScope, q: string) {
  requireRead(scope, "orders.fulfill");
  const rows = await inStore(scope, ({ exec }) => {
    const found = exec.select({ id: product.id }).from(product).where(and(eq(product.storeId, scope.storeId), eq(product.status, "active"), productMatching(q))).orderBy(desc(product.id)).limit(CHOICE_PRODUCTS);
    return exec
      .select({ ...lineColumns, stock: variant.stock })
      .from(variant)
      .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
      .where(and(sellable(scope), inArray(product.id, found)))
      .orderBy(desc(product.id), asc(variant.id))
      .limit(CHOICE_VARIANTS + 1);
  });
  return rows.length > CHOICE_VARIANTS ? rows.filter((r) => r.productId !== rows.at(-1)!.productId) : rows;
}

/** The chosen items with their present price, in the line order of the checkout. A variant that is not on sale in this store is left out. */
export async function chatOrderDraft(scope: SellerScope, items: ChatOrderItems) {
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
  const lines = found.map((l) => ({ ...l, quantity: quantity.get(l.variantId)! }));
  return {
    lines,
    subtotal: lines.reduce((sum, l) => sum + l.price * l.quantity, 0),
    hasPhysical: lines.some((l) => l.productKind === "physical"),
    hasDigital: lines.some((l) => l.productKind === "digital"),
  };
}

/**
 * What an earlier order of this store gives to a new one: its items that are still on sale and in stock, and its recipient unless that was erased.
 * Prices and stock are read again by the draft. `missing`: the items left out. Null for an unknown or another store's order.
 */
export async function chatOrderFrom(scope: SellerScope, orderId: number) {
  requireRead(scope, "orders.fulfill");
  return inStore(scope, async ({ exec, storeId }) => {
    const [o] = await exec
      .select({ buyerName: order.buyerName, buyerPhone: order.buyerPhone, buyerEmail: order.buyerEmail, shippingAddress: order.shippingAddress, areaId: order.destinationAreaId, areaLabel: order.destinationAreaLabel, erased: orderRedaction.orderId })
      .from(order)
      .leftJoin(orderRedaction, and(eq(orderRedaction.storeId, order.storeId), eq(orderRedaction.orderId, order.id)))
      .where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
    if (!o) return null;
    const lines = await exec
      .select({ variantId: orderLine.variantId, quantity: orderLine.quantity, title: orderLine.productTitle, variant: orderLine.variantTitle, status: product.status, trackStock: variant.trackStock, stock: variant.stock })
      .from(orderLine)
      .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
      .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
      .where(and(eq(orderLine.storeId, storeId), eq(orderLine.orderId, orderId)))
      .orderBy(asc(orderLine.variantId));
    const [left, gone] = [lines.filter((l) => l.status === "active" && (!l.trackStock || l.stock > 0)), lines.filter((l) => l.status !== "active" || (l.trackStock && l.stock <= 0))];
    const { erased, areaId, areaLabel, ...recipient } = o;
    return {
      recipient: erased ? null : recipient,
      area: !erased && areaId && areaLabel ? { id: areaId, label: areaLabel } : null,
      items: left.map(({ variantId, quantity }) => ({ variantId, quantity })),
      missing: gone.map((l) => `${l.title} · ${l.variant}`),
    };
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
};
/** The same refusal in the member's words; every other error comes back as it is. */
export const chatOrderRefusal = (err: unknown): unknown => (err instanceof DomainError && FOR_MEMBER[err.code] ? new DomainError(err.code, FOR_MEMBER[err.code]!) : err);

/**
 * Enter an order taken by chat. The cart's id is derived from the store, the member, the form's key and the items: a double submit meets the same cart and
 * gets the same order, and other items under a used key are refused as a conflict. No affiliate, click or ad context goes with it.
 */
export async function placeChatOrder(scope: SellerScope, raw: unknown, providers: Providers = defaultProviders(), ctx: { clientIp?: string | undefined } = {}): Promise<{ orderId: number; replayed: boolean }> {
  requireCap(scope, "orders.fulfill");
  const { items, ...input } = chatOrderInput.parse(raw);
  items.sort((a, b) => a.variantId - b.variantId);
  const h = createHash("sha256").update(JSON.stringify(["chat-order", scope.storeId, scope.userId, input.idempotencyKey, items.map((i) => [i.variantId, i.quantity])])).digest("hex");
  const cartId = `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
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
    return await placeOrder(scope.exec, cartId, input, providers, ctx, scope.userId);
  } catch (err) {
    throw chatOrderRefusal(err);
  }
}
