import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog, order, orderCodPayout, orderFinancials } from "../../schema.ts";
import { jakartaDate as wibDay } from "../../billing/period.ts";

// T-204 (S-03): the store's own list of COD the courier collected and has not paid out, and the note that a payout arrived.
//
// Bukalaris neither pays nor receives this money (D-27, D-32): the courier pays the store directly and the store writes it down. A note changes what the
// money screens call the order (`cod_collected` or `cod_paid_out`) and nothing else: no status, `paid_at`, commission or ledger entry. A mistake is taken
// back with a further row and a reason; no row is ever changed or deleted (`order_cod_payout`, migration 0062).

/** True for an order `o` whose last note says the payout arrived. */
export const COD_PAID_OUT = sql`coalesce((select p.received_on is not null from public.order_cod_payout p where p.store_id = o.store_id and p.order_id = o.id order by p.seq desc limit 1), false)`;
/** Delivered COD of the store's own account: the only orders this list knows. */
const DELIVERED = sql`o.payment_method = 'cod' and o.status = 'completed' and o.paid_at is not null and not o.test_order and f.money_mode = 'seller_owned'`;

export const COD_PAYOUT_PAGE_SIZE = 25;
/** Orders in one submit. */
export const COD_PAYOUT_MAX = 100;
export type CodPayoutView = "waiting" | "received";
export type CodPayoutRow = {
  orderId: number; buyerName: string; courier: string | null; trackingNumber: string | null;
  /** The buyer's bill: what the courier took at the door, before what it keeps for shipping and the COD fee. */
  billIdr: number;
  deliveredAt: Date;
  /** Full WIB days since the delivery, up to today. */
  waitingDays: number;
  receivedOn: string | null; courierRef: string | null;
};
export type CodPayouts = { rows: CodPayoutRow[]; page: number; pages: number; waiting: { orders: number; amountIdr: number }; received: { orders: number; amountIdr: number } };

/** What waits oldest first, what arrived newest first; the two sums cover every order, whatever the page. */
export async function codPayouts(scope: SellerScope, opts: { view: CodPayoutView; page?: number }): Promise<CodPayouts> {
  requireCap(scope, "finance.read");
  return inStore(scope, async ({ exec, storeId }) => {
    const all = sql`select o.id, o.buyer_name, o.courier, o.tracking_number, o.paid_at, f.payable_idr + f.buyer_fee_idr as bill, p.received_on, p.courier_ref, p.received_on is not null as received
      from ${order} o join ${orderFinancials} f on f.store_id = o.store_id and f.order_id = o.id
      left join lateral (select x.received_on, x.courier_ref from ${orderCodPayout} x where x.store_id = o.store_id and x.order_id = o.id order by x.seq desc limit 1) p on true
      where o.store_id = ${storeId} and ${DELIVERED}`;
    const sums = (await exec.execute(sql`select received, count(*)::int as orders, sum(bill)::bigint as amount from (${all}) x group by received`)) as unknown as { received: boolean; orders: number; amount: string }[];
    const sum = (received: boolean) => { const r = sums.find((s) => s.received === received); return { orders: r?.orders ?? 0, amountIdr: Number(r?.amount ?? 0) }; };
    const [waiting, received] = [sum(false), sum(true)];
    const pages = Math.max(1, Math.ceil((opts.view === "waiting" ? waiting : received).orders / COD_PAYOUT_PAGE_SIZE));
    const page = Math.min(Math.max(1, opts.page ?? 1), pages);
    const rows = (await exec.execute(sql`select x.*, received_on::text as received_day, (now() at time zone 'Asia/Jakarta')::date - (paid_at at time zone 'Asia/Jakarta')::date as days
      from (${all}) x where received = ${opts.view === "received"} order by ${opts.view === "waiting" ? sql`paid_at, id` : sql`received_on desc, id desc`}
      limit ${COD_PAYOUT_PAGE_SIZE} offset ${(page - 1) * COD_PAYOUT_PAGE_SIZE}`)) as unknown as { id: string; buyer_name: string; courier: string | null; tracking_number: string | null; paid_at: Date | string; bill: string; days: number; received_day: string | null; courier_ref: string | null }[];
    return {
      page, pages, waiting, received,
      rows: rows.map((r) => ({ orderId: Number(r.id), buyerName: r.buyer_name, courier: r.courier, trackingNumber: r.tracking_number, billIdr: Number(r.bill), deliveredAt: new Date(r.paid_at), waitingDays: r.days, receivedOn: r.received_day, courierRef: r.courier_ref })),
    };
  });
}

export type CodPayoutNote = { receivedOn: string | null; courierRef: string | null; reason: string | null; createdAt: Date };
/** Every note on one order, oldest first; the last one is the state. */
export async function codPayoutNotes(scope: SellerScope, orderId: number): Promise<CodPayoutNote[]> {
  requireCap(scope, "finance.read");
  return inStore(scope, ({ exec, storeId }) => exec.select({ receivedOn: orderCodPayout.receivedOn, courierRef: orderCodPayout.courierRef, reason: orderCodPayout.reason, createdAt: orderCodPayout.createdAt })
    .from(orderCodPayout).where(and(eq(orderCodPayout.storeId, storeId), eq(orderCodPayout.orderId, orderId))).orderBy(asc(orderCodPayout.seq)));
}

const markInput = z.strictObject({
  orderIds: z.array(z.coerce.number().int().positive().safe()).min(1, "Pilih minimal satu pesanan.").max(COD_PAYOUT_MAX, `Maksimal ${COD_PAYOUT_MAX} pesanan sekali simpan.`),
  receivedOn: z.iso.date({ error: "Isi tanggal cairnya." }),
  courierRef: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(100, "Nomor referensi maksimal 100 karakter.").optional()),
});

/** Locks the orders in one order of ids, and answers each one's last note. */
async function locked(tx: SellerScope["exec"], storeId: number, ids: number[]) {
  const orders = await tx.select({ id: order.id, method: order.paymentMethod, status: order.status, paidAt: order.paidAt, test: order.testOrder }).from(order).where(and(eq(order.storeId, storeId), inArray(order.id, ids))).orderBy(asc(order.id)).for("update");
  // Read after the lock: a note written by whoever held it is seen.
  const last = await tx.selectDistinctOn([orderCodPayout.orderId], { orderId: orderCodPayout.orderId, seq: orderCodPayout.seq }).from(orderCodPayout)
    .where(and(eq(orderCodPayout.storeId, storeId), inArray(orderCodPayout.orderId, ids))).orderBy(orderCodPayout.orderId, sql`${orderCodPayout.seq} desc`);
  return { orders, seq: new Map(last.map((l) => [l.orderId, l.seq])) };
}

/** "Sudah cair" for one or several delivered COD orders: all or none. An order that already carries the note is left as it is, so a repeated submit adds nothing. */
export async function markCodPaidOut(scope: SellerScope, raw: unknown, now = new Date()): Promise<{ marked: number; already: number }> {
  requireCap(scope, "finance.confirm_payment");
  const input = markInput.parse(raw);
  const ids = [...new Set(input.orderIds)];
  return inStore(scope, async ({ exec: tx, storeId }) => {
    const { orders, seq } = await locked(tx, storeId, ids);
    if (orders.length !== ids.length) throw new DomainError("not_found", "Salah satu pesanan tidak ditemukan.");
    const modes = await tx.select({ id: orderFinancials.orderId }).from(orderFinancials).where(and(eq(orderFinancials.storeId, storeId), inArray(orderFinancials.orderId, ids), eq(orderFinancials.moneyMode, "seller_owned")));
    if (modes.length !== ids.length || orders.some((o) => o.method !== "cod" || o.status !== "completed" || !o.paidAt || o.test)) throw new DomainError("not_delivered_cod", "Hanya pesanan COD yang sudah diterima pembeli yang bisa ditandai cair.");
    const open = orders.filter((o) => (seq.get(o.id) ?? 0) % 2 === 0);
    const early = open.find((o) => input.receivedOn < wibDay(o.paidAt!));
    if (input.receivedOn > wibDay(now)) throw new DomainError("payout_date", "Tanggal cair tidak boleh setelah hari ini.");
    if (early) throw new DomainError("payout_date", `Tanggal cair lebih awal dari hari pesanan #${early.id} diterima pembeli.`);
    if (open.length > 0) {
      await tx.insert(orderCodPayout).values(open.map((o) => ({ storeId, orderId: o.id, seq: (seq.get(o.id) ?? 0) + 1, receivedOn: input.receivedOn, courierRef: input.courierRef ?? null, actorUserId: scope.userId })));
      await tx.insert(auditLog).values(open.map((o) => ({ storeId, actorUserId: scope.userId, actorCapability: "finance.confirm_payment", action: "order.cod_payout.mark", subjectKind: "order", subjectId: String(o.id), accessLevel: "write" as const, outcome: "allowed" as const, reason: `on:${input.receivedOn}` })));
    }
    return { marked: open.length, already: orders.length - open.length };
  });
}

const undoInput = z.strictObject({ orderId: z.coerce.number().int().positive().safe(), reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(300, "Alasan maksimal 300 karakter.") });
/** Takes the last "sudah cair" back with a reason: the order waits for its payout again. */
export async function undoCodPayout(scope: SellerScope, raw: unknown): Promise<void> {
  requireCap(scope, "finance.confirm_payment");
  const input = undoInput.parse(raw);
  await inStore(scope, async ({ exec: tx, storeId }) => {
    const { orders, seq } = await locked(tx, storeId, [input.orderId]);
    if (orders.length === 0) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    const last = seq.get(input.orderId) ?? 0;
    if (last % 2 === 0) throw new DomainError("not_marked", "Pesanan ini belum ditandai cair.");
    await tx.insert(orderCodPayout).values({ storeId, orderId: input.orderId, seq: last + 1, reason: input.reason, actorUserId: scope.userId });
    await tx.insert(auditLog).values({ storeId, actorUserId: scope.userId, actorCapability: "finance.confirm_payment", action: "order.cod_payout.undo", subjectKind: "order", subjectId: String(input.orderId), accessLevel: "write", outcome: "allowed", reason: "payout note taken back" });
  });
}
