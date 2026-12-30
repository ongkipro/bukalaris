import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { issueCsvCell as csvCell } from "../../ops/console-issues.ts";
import { requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog, order, orderFinancials, orderLine } from "../../schema.ts";
import { wibTimestamp } from "./income.ts";
import { replacedBy } from "./order-replace.ts";
import { narrowedBy, orderStatusInput, type OrderFilter } from "./orders.ts";
import { searchText, UNIQUE_CODE_IDR } from "./search.ts";

/** An export holds the newest orders of the filter, up to this many. */
export const ORDERS_CSV_MAX_ROWS = 5_000;
export const ORDERS_CSV_COLUMNS = [
  "order_id", "created_at_wib", "order_status", "test_order", "buyer_name", "buyer_phone", "shipping_address", "destination_area", "items",
  "subtotal_idr", "goods_discount_idr", "shipping_idr", "cod_fee_idr", "payment_fee_idr", "total_idr",
  "payment_method", "paid_at_wib", "courier", "tracking_number", "source",
  "unique_code_idr", "replaced_by_order_id",
] as const;

/**
 * The order list as a CSV with the same filter as `listOrders`. It carries the contact of every buyer in it, so it needs the owner's buyer-data capability and
 * leaves an audit entry with the filter and the number of rows; typed search text may be a buyer's name or number and is kept as a digest only.
 * An erased buyer has no contact left in the order row, so none comes back here. `total_idr` is the buyer's bill: the figures before it add up to it. `unique_code_idr` came on top of it. `replaced_by_order_id`: the order that took its place (T-222), so its bill is no second sale.
 */
export async function ordersCsv(scope: SellerScope, filter: OrderFilter): Promise<{ csv: string; rows: number; truncated: boolean }> {
  requireCap(scope, "privacy.manage");
  const statuses = filter.status ? z.array(orderStatusInput).parse([filter.status].flat()) : [];
  const where = narrowedBy(filter);
  return inStore(scope, async ({ exec, storeId }) => {
    const found = await exec
      .select({ o: order, codFee: sql<string>`case when ${orderFinancials.codFeeBearer} = 'buyer' then ${orderFinancials.expectedCodFeeIdr} else 0 end`, buyerFee: orderFinancials.buyerFeeIdr, uniqueCode: UNIQUE_CODE_IDR, replacedBy: replacedBy('"order"') })
      .from(order)
      .leftJoin(orderFinancials, and(eq(orderFinancials.storeId, order.storeId), eq(orderFinancials.orderId, order.id)))
      .where(and(eq(order.storeId, storeId), statuses.length ? inArray(order.status, statuses) : undefined, where))
      .orderBy(desc(order.id))
      .limit(ORDERS_CSV_MAX_ROWS + 1);
    const rows = found.slice(0, ORDERS_CSV_MAX_ROWS);
    const items = new Map<number, string[]>();
    if (rows.length) {
      const lines = await exec
        .select({ orderId: orderLine.orderId, title: orderLine.productTitle, variant: orderLine.variantTitle, quantity: orderLine.quantity })
        .from(orderLine)
        .where(and(eq(orderLine.storeId, storeId), inArray(orderLine.orderId, rows.map((r) => r.o.id))))
        .orderBy(asc(orderLine.orderId), asc(orderLine.variantId));
      for (const l of lines) items.set(l.orderId, [...(items.get(l.orderId) ?? []), `${l.title} (${l.variant}) x${l.quantity}`]);
    }
    const body = rows.map(({ o, codFee, buyerFee, uniqueCode, replacedBy }) => {
      const cod = Number(codFee ?? 0), fee = buyerFee ?? 0;
      return [
        o.id, wibTimestamp(o.createdAt), o.status, o.testOrder, o.buyerName, o.buyerPhone, o.shippingAddress, o.destinationAreaLabel, (items.get(o.id) ?? []).join("; "),
        o.subtotal, o.goodsDiscount, o.shippingFee, cod, fee - cod, o.total + fee,
        o.paymentMethod, wibTimestamp(o.paidAt), o.courier, o.trackingNumber, o.source, uniqueCode, replacedBy,
      ].map(csvCell).join(",");
    });
    const q = searchText(filter.q);
    const used = { status: statuses.join("|"), payment: filter.payment, courier: filter.courier, period: filter.period, source: filter.source, voucher: filter.voucher, counted: filter.counted, bukti: filter.bukti, retur: filter.retur, telat: filter.telat, sameBuyer: filter.sameBuyer, q: q && `sha256-${createHash("sha256").update(q).digest("hex").slice(0, 16)}` };
    const said = Object.entries(used).flatMap(([k, v]) => (v ? [`${k}:${v}`] : [])).join(" ") || "semua";
    await exec.insert(auditLog).values({ storeId, actorUserId: scope.userId, actorCapability: "privacy.manage", action: "order.export", subjectKind: "order", accessLevel: "export", outcome: "allowed", reason: `rows:${rows.length} ${said}`.slice(0, 400) });
    return { csv: "\uFEFF" + [ORDERS_CSV_COLUMNS.map(csvCell).join(","), ...body].join("\r\n") + "\r\n", rows: rows.length, truncated: found.length > ORDERS_CSV_MAX_ROWS };
  });
}
