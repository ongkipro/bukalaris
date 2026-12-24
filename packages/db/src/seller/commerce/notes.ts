import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../../client.ts";
import { phoneLookupKey } from "../../buyer/normalize.ts";
import { can, DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog, NOTE_MAX, order, orderNote, orderRedaction, user, type NoteSubject } from "../../schema.ts";
import { customerPhoneKeySql, getCustomer } from "./customers.ts";

// "Catatan toko" (T-191, D-107): what a colleague should know about an order or a customer. Buyer data: only the services here and the privacy tools read
// it, never a buyer page, a mail, the order CSV, an error text or a log. `scrubOrders` deletes it with the order it hangs on.

export type StoreNote = { id: number; subject: NoteSubject; body: string; author: string | null; createdAt: Date; /** By this reader: its author or the store owner. */ canDelete: boolean };

/** A browser sends a line break as two characters; it counts as one here, as in its own `maxLength`. */
const noteInput = z.strictObject({ body: z.string().transform((v) => v.replace(/\r\n?/g, "\n").trim()).pipe(z.string().min(1, "Tulis catatannya dulu.").max(NOTE_MAX, `Catatan maksimal ${NOTE_MAX} karakter.`)) });
const GONE = "Data pembeli pesanan ini sudah dihapus, jadi catatan tidak bisa ditambah.";
const isId = (id: number) => Number.isSafeInteger(id) && id > 0;

async function read(scope: SellerScope, which: SQL): Promise<StoreNote[]> {
  // lazy: every note at once; page them when a customer has hundreds.
  const rows = await inStore(scope, ({ exec, storeId }) =>
    exec
      .select({ id: orderNote.id, subject: orderNote.subject, body: orderNote.body, authorUserId: orderNote.authorUserId, author: user.name, createdAt: orderNote.createdAt })
      .from(orderNote)
      .leftJoin(user, eq(user.id, orderNote.authorUserId))
      .where(and(eq(orderNote.storeId, storeId), which))
      .orderBy(desc(orderNote.id)),
  );
  return rows.map(({ authorUserId, ...n }) => ({ ...n, canDelete: mayDelete(scope, authorUserId) }));
}
const mayDelete = (scope: SellerScope, authorUserId: string) => can(scope, "orders.fulfill") && (scope.role === "owner" || authorUserId === scope.userId);

/** The customer notes on any order with the phone number of order `orderId`; an erased order has no number, so it matches none. */
const aboutCustomerOf = (scope: SellerScope, orderId: number) => sql`(${orderNote.subject} = 'customer' and exists (
  select 1 from ${order} o, ${order} me
  where o.store_id = ${scope.storeId} and o.id = ${orderNote.orderId} and me.store_id = ${scope.storeId} and me.id = ${orderId}
    and ${customerPhoneKeySql(sql`o.buyer_phone`)} = ${customerPhoneKeySql(sql`me.buyer_phone`)}))`;

/** The notes of one order and those about its customer, newest first. */
export async function listOrderNotes(scope: SellerScope, orderId: number): Promise<StoreNote[]> {
  requireCap(scope, "orders.read");
  return isId(orderId) ? read(scope, sql`((${orderNote.subject} = 'order' and ${orderNote.orderId} = ${orderId}) or ${aboutCustomerOf(scope, orderId)})`) : [];
}

/** The notes about one customer (the id of `getCustomer`), whichever of its orders holds them, newest first. */
export async function listCustomerNotes(scope: SellerScope, customerId: number): Promise<StoreNote[]> {
  requireCap(scope, "orders.read");
  return isId(customerId) ? read(scope, aboutCustomerOf(scope, customerId)) : [];
}

/** The records name the note, never a word of it. */
const audit = (tx: Executor, scope: SellerScope, action: "order.note.add" | "order.note.delete", id: number) =>
  tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "orders.fulfill", action, subjectKind: "order_note", subjectId: String(id), accessLevel: "write", outcome: "allowed" });

/**
 * Write under the lock of the order row, which `scrubOrders` takes first too: an erasure either finds this note and deletes it, or is seen here and refuses it.
 * `phoneKey`: the customer the note is about must still be the order's.
 */
async function write(scope: SellerScope, orderId: number, subject: NoteSubject, body: string, phoneKey?: string | null): Promise<number> {
  return inStore(scope, async ({ exec: tx, storeId }) => {
    const [o] = await tx.select({ phoneKey: customerPhoneKeySql(order.buyerPhone) }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId))).for("update");
    if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    // A statement of its own: it must see what the holder of the lock committed.
    const erased = await tx.select({ id: orderRedaction.orderId }).from(orderRedaction).where(and(eq(orderRedaction.storeId, storeId), eq(orderRedaction.orderId, orderId)));
    if (erased.length > 0) throw new DomainError("order_erased", GONE);
    if (phoneKey !== undefined && o.phoneKey !== phoneKey) throw new DomainError("customer_changed", "Data pelanggan ini baru berubah. Coba lagi.");
    const [note] = await tx.insert(orderNote).values({ storeId, orderId, subject, body, authorUserId: scope.userId }).returning({ id: orderNote.id });
    await audit(tx, scope, "order.note.add", note!.id);
    return note!.id;
  });
}

export async function addOrderNote(scope: SellerScope, orderId: number, raw: unknown): Promise<number> {
  requireCap(scope, "orders.fulfill");
  const { body } = noteInput.parse(raw);
  if (!isId(orderId)) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
  return write(scope, orderId, "order", body);
}

/** A customer is no row of its own (T-166): the note hangs on the newest order that counts for this customer. */
export async function addCustomerNote(scope: SellerScope, customerId: number, raw: unknown): Promise<number> {
  requireCap(scope, "orders.fulfill");
  const { body } = noteInput.parse(raw);
  const customer = (await getCustomer(scope, customerId))?.customer;
  if (!customer) throw new DomainError("not_found", "Pelanggan tidak ditemukan.");
  return write(scope, customer.lastOrderId, "customer", body, phoneLookupKey(customer.phone));
}

/** By its author or the store owner. */
export async function deleteNote(scope: SellerScope, noteId: number): Promise<void> {
  requireCap(scope, "orders.fulfill");
  await inStore(scope, async ({ exec: tx, storeId }) => {
    const mine = and(eq(orderNote.storeId, storeId), eq(orderNote.id, noteId));
    const [note] = isId(noteId) ? await tx.select({ authorUserId: orderNote.authorUserId }).from(orderNote).where(mine) : [];
    if (!note) throw new DomainError("not_found", "Catatan ini sudah tidak ada.");
    if (!mayDelete(scope, note.authorUserId)) throw new DomainError("forbidden", "Hanya penulisnya atau pemilik toko yang bisa menghapus catatan ini.");
    const gone = await tx.delete(orderNote).where(mine).returning({ id: orderNote.id });
    if (gone.length > 0) await audit(tx, scope, "order.note.delete", noteId);
  });
}
