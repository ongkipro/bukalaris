import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { can, type SellerScope } from "../../platform/scoped.ts";
import { containing, searchText } from "../../platform/page.ts";
import { inStore } from "../../platform/tenant.ts";
import { order, orderFinancials, orderLine, product, productReview, variant, type OrderStatus } from "../../schema.ts";
import { listCustomers } from "./customers.ts";

export { containing, searchText };

// What the console's search field and the list filters look for (D-88). Plain `ilike` inside one store: the (store_id, …) indexes bound the scan.
// lazy: no trigram index; add one when a store's order list makes typing feel slow.

/** What the buyer pays in total ("Tagihan"): the order total plus the fee the buyer bears. Needs `leftJoin(orderFinancials, hasBill)`. */
export const BILL_IDR = sql<number>`coalesce(${orderFinancials.payableIdr} + ${orderFinancials.buyerFeeIdr}, ${order.total})`.mapWith(Number);
/** The rupiah a transfer buyer adds on top of the bill (T-204 S-04), 0 without a code. The store keeps it; no figure made from bills counts it. */
export const UNIQUE_CODE_IDR = sql<number>`coalesce((select t.unique_code from public.order_bank_transfer t where t.store_id = ${order.storeId} and t.order_id = ${order.id}), 0)`.mapWith(Number);
export const hasBill = and(eq(orderFinancials.storeId, order.storeId), eq(orderFinancials.orderId, order.id));

export const ORDER_LIST_MAX = 50;
/** Room for a pasted list of that many waybills. */
export const ORDER_SEARCH_MAX = 1_200;
/**
 * A pasted list of order numbers and waybills, separated by space, comma or new line: every part holds a digit. A phone number typed in groups is no list.
 * Only the first `ORDER_LIST_MAX` are looked for; `total` says how many there were.
 */
export function pastedNumbers(raw: unknown): { numbers: string[]; total: number } | null {
  const text = typeof raw === "string" ? raw.trim().slice(0, ORDER_SEARCH_MAX) : "";
  const parts = [...new Set(text.split(/[\s,;]+/).filter(Boolean).map((p) => p.replace(/^#/, "").toUpperCase()))];
  if (parts.length < 2 || !parts.every((p) => /^(?=.*\d)[A-Z0-9-]{1,40}$/.test(p))) return null;
  if (!/[,;\n]/.test(text) && /^(0|62)[\d\s-]*$/.test(text) && text.replace(/\D/g, "").length <= 15) return null;
  return { numbers: parts.slice(0, ORDER_LIST_MAX), total: parts.length };
}

/** An order is found by its number, the buyer's name, (part of) the phone number however it was typed, the amount of a transfer with a unique code as the bank statement shows it, the tracking number, a product in it or its SKU; several orders at once by a pasted list. */
export function orderMatching(raw: unknown): SQL | undefined {
  const q = searchText(raw);
  if (!q) return undefined;
  const listed = pastedNumbers(raw)?.numbers;
  const ids = listed?.filter((n) => /^\d{1,15}$/.test(n)).map(Number) ?? [];
  const number = /^#?(\d{1,15})$/.exec(q)?.[1];
  const digits = q.replace(/[\s().+-]/g, "");
  const phone = /^\d{4,15}$/.test(digits) ? digits.replace(/^(62|0)/, "") : "";
  return or(
    ids.length ? inArray(order.id, ids) : undefined,
    listed && inArray(sql`upper(${order.trackingNumber})`, listed),
    number ? eq(order.id, Number(number)) : undefined,
    ilike(order.buyerName, containing(q)),
    phone ? sql`regexp_replace(${order.buyerPhone}, '[^0-9]', '', 'g') like ${`%${phone}%`}` : undefined,
    phone ? sql`exists (select 1 from public.order_bank_transfer t where t.store_id = ${order.storeId} and t.order_id = ${order.id} and ${order.total} + t.unique_code = ${digits.replace(/^0+/, "") || "0"}::bigint)` : undefined,
    ilike(order.trackingNumber, containing(q)),
    sql`exists (select 1 from ${orderLine} where ${orderLine.storeId} = ${order.storeId} and ${orderLine.orderId} = ${order.id} and ${orderLine.productTitle} ilike ${containing(q)})`,
    sql`exists (select 1 from ${orderLine} join ${variant} on ${variant.storeId} = ${orderLine.storeId} and ${variant.id} = ${orderLine.variantId} where ${orderLine.storeId} = ${order.storeId} and ${orderLine.orderId} = ${order.id} and ${variant.sku} ilike ${containing(q)})`,
  );
}

/** A product is found by its name, its product or variant ID (whole), or a variant's SKU. */
export function productMatching(raw: unknown): SQL | undefined {
  const q = searchText(raw);
  if (!q) return undefined;
  const id = /^\d{1,18}$/.test(q) ? sql`(${product.catalogId} = ${q} or exists (select 1 from ${variant} where ${variant.storeId} = ${product.storeId} and ${variant.productId} = ${product.id} and ${variant.catalogId} = ${q}))` : undefined;
  return or(
    ilike(product.title, containing(q)),
    id,
    sql`exists (select 1 from ${variant} where ${variant.storeId} = ${product.storeId} and ${variant.productId} = ${product.id} and ${variant.sku} ilike ${containing(q)})`,
  );
}

/** A review (joined with its order line) is found by its words, the product, the shown name or the order number. */
export function reviewMatching(raw: unknown): SQL | undefined {
  const q = searchText(raw);
  if (!q) return undefined;
  const number = /^#?(\d{1,15})$/.exec(q)?.[1];
  return or(ilike(productReview.body, containing(q)), ilike(orderLine.productTitle, containing(q)), ilike(productReview.buyerName, containing(q)), number ? eq(productReview.orderId, Number(number)) : undefined);
}

export type SellerSearch = {
  orders: { id: number; buyerName: string; total: number; billIdr: number; status: OrderStatus; createdAt: Date }[];
  /** Buyers grouped as on the Pelanggan page (`listCustomers`): this store's own, never an erased one. */
  customers: { id: number; name: string; phone: string; orders: number }[];
  products: { id: number; title: string; status: "draft" | "active" | "archived"; catalogId: string }[];
};

/** The newest few orders, customers and products of this store that match; a kind the member may not read stays empty. */
export async function sellerSearch(scope: SellerScope, raw: unknown, limit = 5): Promise<SellerSearch> {
  const orders = can(scope, "orders.read") ? orderMatching(raw) : undefined;
  const products = can(scope, "catalog.read") ? productMatching(raw) : undefined;
  if (!orders && !products) return { orders: [], customers: [], products: [] };
  // One to three digits are an order number being typed; as part of a phone number they would match almost everybody.
  const customers = orders && !/^#?\d{1,3}$/.test(searchText(raw)) ? (await listCustomers(scope, { q: searchText(raw) })).customers.slice(0, limit) : [];
  return inStore(scope, async (scope) => ({
    customers: customers.map(({ id, name, phone, orders }) => ({ id, name, phone, orders })),
    orders: orders
      ? await scope.exec.select({ id: order.id, buyerName: order.buyerName, total: order.total, billIdr: BILL_IDR, status: order.status, createdAt: order.createdAt }).from(order).leftJoin(orderFinancials, hasBill).where(and(eq(order.storeId, scope.storeId), orders)).orderBy(desc(order.id)).limit(limit)
      : [],
    products: products
      ? await scope.exec.select({ id: product.id, title: product.title, status: product.status, catalogId: product.catalogId }).from(product).where(and(eq(product.storeId, scope.storeId), products)).orderBy(desc(product.id)).limit(limit)
      : [],
  }));
}
