import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db, Executor, Tx } from "../client.ts";
import { cutoverError } from "../ledger/boundary.ts";
import { registerPlatformHandler } from "../ops/jobs/jobs.ts";
import { registerSchedule } from "../ops/jobs/scheduler.ts";
import { enqueueTransferNotification, notifyOwners } from "../ops/jobs/notify.ts";
import { hit, type LimitRule } from "../platform/rate-limit.ts";
import { can, DomainError, requireCap, requireRead, type SellerScope } from "../platform/scoped.ts";
import { assertSellerTermsAccepted } from "../platform/terms.ts";
import { surfaceOriginsFromEnv } from "../platform/host.ts";
import { withStore } from "../platform/tenant.ts";
import { auditLog, membership, order, store, user } from "../schema.ts";
import { applyTransition } from "../seller/commerce/orders.ts";
import { mediaExt, validateImage } from "../storefront/content.ts";
import type { BuyerOrderRef } from "./seller.ts";
import { BANK_TRANSFER_SYSTEM_ACTOR } from "./settings.ts";
import { bankTransferDeadline } from "./transfer-deadline.ts";
import { bankTransferConfirmation, orderBankTransfer, orderBankTransferExtension, paymentProof, storeBankAccount, storeBankTransfer, type BankAccountSnapshot, type ProofFile } from "./schema-payments.ts";

// T-113 — bank transfer to the seller's own bank account (ADR-0013 section 10, decisions 35 to 39; D-31, D-32, D-33, D-36).
//
// No provider and no platform account: the store lists its destination accounts, the buyer pays the exact order total (plus the unique code of the order, T-204) into one of them and may
// send a private proof, and the order becomes paid only through the seller's confirmation record. Invariants, each with a named test in
// test/t113-bank-transfer.test.ts:
// - The method is offered and accepted only while the store has it switched on and lists at least one account (one function, `bankTransferState`).
// - Nothing but `confirmBankTransfer` makes an order with a bill paid (a voucher that covers the whole bill leaves none: `settleZeroBill`): an upload changes nothing, the bare "pay" is refused, and the database refuses
//   `awaiting_payment -> placed` without the confirmation record for every role (`order_bank_transfer_paid_guard`).
// - A proof is private: stored outside the public media directory, read only through the signed order-status link of its order or by the
//   store's finance role, served as a sandboxed attachment, and its files are purged 90 days after the order closes (the record stays).
// - An unpaid order has one deadline, `bankTransferDeadline`: what the order froze, or the store's last extension of it (T-204).
// - The account list changes only with the owner's fresh step-up, audited, at most five listed, never edited (the database re-checks all three).

export const BANK_ACCOUNT_MAX = 5;
export const PROOF_MAX_FILES = 3;
/** Per image: three of them plus the multipart overhead stay under the Server Action body limit (11 MB, apps/web/next.config.ts). */
export const PROOF_MAX_BYTES = 3 * 1024 * 1024;
export const BANK_TRANSFER_DEFAULT_WINDOW_HOURS = 24;
/** RL-PROOF-UPLOAD (doc 16): 6 uploads per hour per order, 20 per hour per IP; a refused upload stores nothing. */
export const PROOF_UPLOAD_LIMITS = { order: { limit: 6, windowSec: 3600 }, ip: { limit: 20, windowSec: 3600 } } as const;
export const BANK_TRANSFER_EXPIRE = "bank_transfer.expire";
export const BANK_ACCOUNT_STEP_UP = { action: "integrations.bank_account", subjectId: "bank_transfer" } as const;
/** T-204 (S-08): what the store may add to the deadline of an unpaid order in one go, and in all. `order_bank_transfer_extension_guard` holds the same two numbers. */
export const EXTEND_DAYS = [1, 2, 3] as const;
export const EXTEND_MAX_DAYS = 7;
const NOT_OFFERED = "Transfer bank tidak tersedia di toko ini. Pilih metode lain.";

export type BankTransferState = { enabled: boolean; paymentWindowHours: number; uniqueCode: boolean; revision: number; accounts: (BankAccountSnapshot & { id: number })[]; ready: boolean };

/** Decision 36 and 39a: the store's switch, window and listed accounts, and whether the method may be offered. Runs in the store's context. */
export async function bankTransferState(exec: Executor, storeId: number): Promise<BankTransferState> {
  const [[s], accounts] = await Promise.all([
    exec.select().from(storeBankTransfer).where(eq(storeBankTransfer.storeId, storeId)),
    exec.select({ id: storeBankAccount.id, bankCode: storeBankAccount.bankCode, accountNumber: storeBankAccount.accountNumber, holderName: storeBankAccount.holderName })
      .from(storeBankAccount).where(and(eq(storeBankAccount.storeId, storeId), isNull(storeBankAccount.removedAt))).orderBy(asc(storeBankAccount.id)),
  ]);
  const enabled = s?.enabled ?? true;
  return { enabled, paymentWindowHours: s?.paymentWindowHours ?? BANK_TRANSFER_DEFAULT_WINDOW_HOURS, uniqueCode: s?.uniqueCode ?? false, revision: s?.revision ?? 0, accounts, ready: enabled && accounts.length > 0 };
}

/** Is bank transfer ready (decision 14 counts it as a prepaid method)? */
export async function bankTransferReady(exec: Executor, storeId: number): Promise<boolean> {
  return withStore(exec, storeId, async (tx) => (await bankTransferState(tx, storeId)).ready);
}

/** The same for a form that also says a unique code will be added. */
export async function bankTransferOffer(exec: Executor, storeId: number): Promise<Pick<BankTransferState, "ready" | "uniqueCode">> {
  const { ready, uniqueCode } = await withStore(exec, storeId, (tx) => bankTransferState(tx, storeId));
  return { ready, uniqueCode };
}

/** The same rule for several stores in one read (`storesReadiness`): not switched off, and at least one listed account. */
export async function bankTransferReadyStores(exec: Executor, storeIds: number[]): Promise<Set<number>> {
  const rows = await exec.selectDistinct({ storeId: storeBankAccount.storeId }).from(storeBankAccount).leftJoin(storeBankTransfer, eq(storeBankTransfer.storeId, storeBankAccount.storeId))
    .where(and(inArray(storeBankAccount.storeId, storeIds), isNull(storeBankAccount.removedAt), sql`coalesce(${storeBankTransfer.enabled}, true)`));
  return new Set(rows.map((r) => r.storeId));
}

// ── Seller: the account list and the switch (SC-32, owner) ───────────────────────────────────────────────────────────

export async function sellerBankTransfer(scope: SellerScope): Promise<BankTransferState> {
  requireRead(scope, "integrations.manage");
  return withStore(scope.exec, scope.storeId, (tx) => bankTransferState(tx, scope.storeId));
}

const accountInput = z.strictObject({
  bankCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,12}$/, "Pilih bank."),
  accountNumber: z.string().trim().regex(/^[0-9]{5,24}$/, "Nomor rekening 5 sampai 24 angka tanpa spasi atau tanda hubung."),
  holderName: z.string().trim().min(2, "Nama pemilik rekening minimal 2 karakter.").max(120),
  proofId: z.string(),
});
const pgMessage = (err: unknown): string => (err instanceof Error ? `${err.message} ${pgMessage(err.cause)}` : "");

async function audit(tx: Executor, scope: SellerScope, action: string, subjectId: string, reason: string, capability = "integrations.manage", subjectKind = "store_bank_account") {
  await tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: capability, action, subjectKind, subjectId, accessLevel: "write", outcome: "allowed", reason: reason.slice(0, 500) });
}

// Lazy, like `setWebhookSecret`: the step-up module imports the checkout limiter, which imports this module (no import cycle at load time).
const consumeSellerStepUp: typeof import("../ledger/stepup.ts").consumeSellerStepUp = async (...args) => (await import("../ledger/stepup.ts")).consumeSellerStepUp(...args);

const wib = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
/** T-205 (R-01): every owner is told, in the transaction of the change, that the place buyers pay to changed. `what`: the bank and the last four digits at most. */
async function mailBankChange(tx: Executor, scope: SellerScope, subject: string, what: string): Promise<void> {
  const [me] = await tx.select({ email: user.email }).from(user).where(eq(user.id, scope.userId));
  await notifyOwners(tx, scope.storeId, `${subject} toko ${scope.storeName}`, [
    `${what} oleh ${me?.email ?? "pemilik toko"} pada ${wib.format(new Date())} WIB.`,
    "",
    "Kalau ini kamu, tidak perlu melakukan apa-apa.",
    `Bukan kamu? Segera ganti kata sandi akunmu, lalu cek rekening tokomu: ${surfaceOriginsFromEnv(process.env).appOrigin}/seller/payments#rekening`,
  ].join("\n"));
}

/** List one more destination account (owner, fresh step-up consumed here, audited with the bank and the last four digits only). */
export async function addBankAccount(scope: SellerScope, raw: unknown): Promise<{ id: number }> {
  requireCap(scope, "integrations.manage");
  const input = accountInput.parse(raw);
  try {
    return await withStore(scope.exec, scope.storeId, async (tx) => {
      // T-116 (PR-27): the store owner must accept the current seller terms before listing a bank account.
      await assertSellerTermsAccepted(tx, scope.storeId);
      await consumeSellerStepUp(tx, scope, input.proofId, BANK_ACCOUNT_STEP_UP);
      const listed = await tx.select({ id: storeBankAccount.id }).from(storeBankAccount).where(and(eq(storeBankAccount.storeId, scope.storeId), isNull(storeBankAccount.removedAt)));
      if (listed.length >= BANK_ACCOUNT_MAX) throw new DomainError("bank_account_limit", `Maksimal ${BANK_ACCOUNT_MAX} rekening. Hapus salah satu dulu.`);
      const [row] = await tx.insert(storeBankAccount).values({ storeId: scope.storeId, bankCode: input.bankCode, accountNumber: input.accountNumber, holderName: input.holderName, createdBy: scope.userId, stepUpRef: input.proofId }).returning({ id: storeBankAccount.id });
      await audit(tx, scope, "bank_account.add", String(row!.id), `${input.bankCode} ••••${input.accountNumber.slice(-4)}`);
      await mailBankChange(tx, scope, "Rekening baru ditambahkan di", `Rekening ${input.bankCode} ••••${input.accountNumber.slice(-4)} ditambahkan di toko ${scope.storeName}`);
      return { id: row!.id };
    });
  } catch (err) {
    if (/bank_account_limit/.test(pgMessage(err))) throw new DomainError("bank_account_limit", `Maksimal ${BANK_ACCOUNT_MAX} rekening. Hapus salah satu dulu.`);
    throw cutoverError(err);
  }
}

const removeInput = z.strictObject({ id: z.coerce.number().int().positive(), proofId: z.string() });
/** Remove a listed account (owner, fresh step-up). The row stays as the record of what earlier buyers were shown; orders keep their frozen copy. */
export async function removeBankAccount(scope: SellerScope, raw: unknown): Promise<void> {
  requireCap(scope, "integrations.revoke");
  const input = removeInput.parse(raw);
  await withStore(scope.exec, scope.storeId, async (tx) => {
    await consumeSellerStepUp(tx, scope, input.proofId, BANK_ACCOUNT_STEP_UP);
    const [row] = await tx.update(storeBankAccount).set({ removedAt: sql`now()` as unknown as Date, removedBy: scope.userId, removalStepUpRef: input.proofId })
      .where(and(eq(storeBankAccount.storeId, scope.storeId), eq(storeBankAccount.id, input.id), isNull(storeBankAccount.removedAt))).returning({ bankCode: storeBankAccount.bankCode, accountNumber: storeBankAccount.accountNumber });
    if (!row) throw new DomainError("not_found", "Rekening tidak ditemukan.");
    await audit(tx, scope, "bank_account.remove", String(input.id), `${row.bankCode} ••••${row.accountNumber.slice(-4)}`, "integrations.revoke");
    await mailBankChange(tx, scope, "Rekening dihapus dari", `Rekening ${row.bankCode} ••••${row.accountNumber.slice(-4)} dihapus dari toko ${scope.storeName}`);
  });
}

const settingsInput = z.strictObject({ enabled: z.boolean(), paymentWindowHours: z.coerce.number().int().min(1, "Batas waktu 1 sampai 168 jam.").max(168, "Batas waktu 1 sampai 168 jam."), uniqueCode: z.boolean().optional(), revision: z.coerce.number().int().min(0) });
/** The store switch, the payment window and the unique code (owner); a caller that leaves the code out keeps it. A stale form (another session saved meanwhile) changes nothing. */
export async function setBankTransferSettings(scope: SellerScope, raw: unknown): Promise<void> {
  requireCap(scope, "integrations.manage");
  const input = settingsInput.parse(raw);
  await withStore(scope.exec, scope.storeId, async (tx) => {
    // Every order holds the store row shared to its commit: the code is never switched while an order that read the old setting is still on its way.
    await tx.select({ id: store.id }).from(store).where(eq(store.id, scope.storeId)).for("no key update");
    const [cur] = await tx.select({ enabled: storeBankTransfer.enabled, revision: storeBankTransfer.revision, uniqueCode: storeBankTransfer.uniqueCode }).from(storeBankTransfer).where(eq(storeBankTransfer.storeId, scope.storeId)).for("update");
    if ((cur?.revision ?? 0) !== input.revision) throw new DomainError("conflict", "Pengaturan baru saja diubah di sesi lain. Muat ulang halaman lalu coba lagi.");
    const values = { enabled: input.enabled, paymentWindowHours: input.paymentWindowHours, uniqueCode: input.uniqueCode ?? cur?.uniqueCode ?? false, revision: input.revision + 1, updatedAt: new Date() };
    if (cur) await tx.update(storeBankTransfer).set(values).where(eq(storeBankTransfer.storeId, scope.storeId));
    else if ((await tx.insert(storeBankTransfer).values({ storeId: scope.storeId, ...values }).onConflictDoNothing().returning({ s: storeBankTransfer.storeId })).length === 0)
      throw new DomainError("conflict", "Pengaturan baru saja diubah di sesi lain. Muat ulang halaman lalu coba lagi.");
    await audit(tx, scope, "bank_transfer.settings", String(scope.storeId), `enabled=${input.enabled}; window=${input.paymentWindowHours}h; unique_code=${values.uniqueCode}`, "integrations.manage", "store");
    // The other settings of this form move no money to another place. Without a saved row the transfer is on, as `bankTransferState` reads it.
    const was = cur?.enabled ?? true;
    if (was !== input.enabled) await mailBankChange(tx, scope, `Transfer bank ${input.enabled ? "dinyalakan" : "dimatikan"} di`, `Pembayaran lewat transfer bank di toko ${scope.storeName} ${input.enabled ? "dinyalakan" : "dimatikan"}`);
  });
}

// ── Checkout: the order freezes the destinations and its expiry ──────────────────────────────────────────────────────

/**
 * T-204 (S-04): a free code for this order, or null when the store has the code off, the bill is 0 or no code is free (the sale goes on without one).
 * Free means that no other unpaid transfer order of the store has the same code or waits for the same amount. The lock on the settings row, which
 * `order_bank_transfer_code_guard` takes too, makes orders placed at the same moment choose one after the other.
 */
async function pickUniqueCode(tx: Executor, storeId: number, orderId: number): Promise<number | null> {
  const [s] = await tx.select({ on: storeBankTransfer.uniqueCode }).from(storeBankTransfer).where(eq(storeBankTransfer.storeId, storeId)).for("update");
  if (!s?.on) return null;
  const [free] = (await tx.execute(sql`
    select g.code from public."order" me cross join generate_series(1, 999) g(code)
     where me.store_id = ${storeId} and me.id = ${orderId} and me.total > 0
       and not exists (select 1 from public.order_bank_transfer t join public."order" o on o.store_id = t.store_id and o.id = t.order_id
                        where t.store_id = ${storeId} and o.status = 'awaiting_payment' and (t.unique_code = g.code or o.total + coalesce(t.unique_code, 0) = me.total + g.code))
     order by random() limit 1`)) as unknown as { code: number }[];
  return free?.code ?? null;
}

/** Inside the order transaction (store context): refuse a store whose method is not ready, then freeze the listed accounts, the expiry and the unique code. */
export async function freezeBankTransfer(tx: Executor, storeId: number, orderId: number): Promise<void> {
  const s = await bankTransferState(tx, storeId);
  if (!s.ready) throw new DomainError("payment_method", NOT_OFFERED);
  await tx.insert(orderBankTransfer).values({
    storeId,
    orderId,
    accounts: s.accounts.map(({ bankCode, accountNumber, holderName }) => ({ bankCode, accountNumber, holderName })),
    expiresAt: sql`now() + ${s.paymentWindowHours} * interval '1 hour'` as unknown as Date,
    uniqueCode: s.uniqueCode ? await pickUniqueCode(tx, storeId, orderId) : null,
  });
}
/**
 * A voucher covered the whole bill: there is nothing to transfer, so the order is settled in its own transaction instead of waiting for Rp0 until the
 * window cancels it. The database still wants its confirmation record; the system signs this one, and only for a total of 0.
 */
export async function settleZeroBill(tx: Executor, storeId: number, orderId: number): Promise<void> {
  const [o] = await tx.select({ total: order.total }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId))).for("update");
  if (o?.total !== 0) throw new DomainError("invalid_transition", "Pesanan ini masih punya tagihan.");
  const reason = "Voucher menutup seluruh tagihan";
  await tx.insert(bankTransferConfirmation).values({ storeId, orderId, confirmedBy: BANK_TRANSFER_SYSTEM_ACTOR, reason });
  await applyTransition(tx, storeId, orderId, "pay", reason, BANK_TRANSFER_SYSTEM_ACTOR);
}
/** Before the order transaction: the same rule, so a buyer sees the refusal without a quote round trip. */
export async function assertBankTransferOffered(exec: Executor, storeId: number): Promise<void> {
  if (!(await bankTransferReady(exec, storeId))) throw new DomainError("payment_method", NOT_OFFERED);
}

// ── Buyer: destinations, proof upload, proof download ────────────────────────────────────────────────────────────────

export type ProofView = { id: string; status: "sent" | "accepted" | "rejected"; rejectReason: string | null; files: number; purged: boolean; createdAt: Date };
export type BuyerBankTransfer = { accounts: BankAccountSnapshot[]; expiresAt: Date; /** What to transfer: the order total plus the unique code. */ totalIdr: number; uniqueCode: number; orderStatus: string; confirmed: boolean; proofs: ProofView[]; canUpload: boolean; /** The window is over and no proof waits for the seller: nobody should transfer any more (T-214). */ expired: boolean };

const proofView = (p: typeof paymentProof.$inferSelect): ProofView => ({ id: p.id, status: p.status, rejectReason: p.rejectReason, files: p.files.length, purged: p.filesPurgedAt !== null, createdAt: p.createdAt });

async function orderTransfer(tx: Executor, storeId: number, orderId: number) {
  const [row] = await tx.select({ accounts: orderBankTransfer.accounts, expiresAt: bankTransferDeadline(), uniqueCode: sql<number>`coalesce(${orderBankTransfer.uniqueCode}, 0)`.mapWith(Number), total: order.total, status: order.status })
    .from(orderBankTransfer).innerJoin(order, and(eq(order.storeId, orderBankTransfer.storeId), eq(order.id, orderBankTransfer.orderId)))
    .where(and(eq(orderBankTransfer.storeId, storeId), eq(orderBankTransfer.orderId, orderId)));
  return row ?? null;
}

/** What the confirmation and order-status pages show for a bank-transfer order (null for any other order). The ref comes from the signed link or the cart cookie. */
export async function buyerBankTransfer(exec: Executor, ref: BuyerOrderRef): Promise<BuyerBankTransfer | null> {
  return withStore(exec, ref.storeId, async (tx) => {
    const t = await orderTransfer(tx, ref.storeId, ref.orderId);
    if (!t) return null;
    const [proofs, [c]] = await Promise.all([
      tx.select().from(paymentProof).where(and(eq(paymentProof.storeId, ref.storeId), eq(paymentProof.orderId, ref.orderId))).orderBy(desc(paymentProof.createdAt)),
      tx.select({ id: bankTransferConfirmation.id }).from(bankTransferConfirmation).where(and(eq(bankTransferConfirmation.storeId, ref.storeId), eq(bankTransferConfirmation.orderId, ref.orderId))),
    ]);
    const waiting = proofs.some((p) => p.status === "sent");
    const open = t.status === "awaiting_payment" && !c && !waiting;
    const over = t.expiresAt.getTime() <= Date.now();
    return { accounts: t.accounts, expiresAt: t.expiresAt, totalIdr: t.total + t.uniqueCode, uniqueCode: t.uniqueCode, orderStatus: t.status, confirmed: !!c, proofs: proofs.map(proofView), canUpload: open && !over, expired: open && over };
  });
}

async function limitProofUpload(exec: Executor, orderId: number, clientIp: string | undefined) {
  const hits: { key: string; rule: LimitRule }[] = [{ key: `proof:order:${orderId}`, rule: PROOF_UPLOAD_LIMITS.order }, ...(clientIp ? [{ key: `proof:ip:${clientIp}`, rule: PROOF_UPLOAD_LIMITS.ip }] : [])];
  const results = await Promise.all(hits.map((h) => hit(exec, h.key, h.rule)));
  const over = results.filter((r, i) => r.count > hits[i]!.rule.limit);
  if (over.length) throw new DomainError("rate_limited", `Terlalu banyak unggahan. Coba lagi dalam ${Math.max(...over.map((r) => r.retryAfterSec))} detik.`);
}

/**
 * Decision 37: the buyer sends up to three proof images for an unpaid bank-transfer order (RL-PROOF-UPLOAD first; each file checked by its
 * content and size). The files are written inside the transaction that records them, under keys the server chooses. The order does not change;
 * the store's owners are told to compare the proof with their own bank statement.
 */
export async function uploadPaymentProof(exec: Executor, ref: BuyerOrderRef, files: Uint8Array[], write: (key: string, bytes: Uint8Array) => Promise<void>, ctx: { clientIp?: string | undefined; remove?: (key: string) => Promise<void> } = {}): Promise<{ id: string }> {
  await limitProofUpload(exec, ref.orderId, ctx.clientIp);
  const chosen = files.filter((f) => f.length > 0);
  if (chosen.length === 0) throw new DomainError("empty_file", "Pilih foto bukti transfer.");
  if (chosen.length > PROOF_MAX_FILES) throw new DomainError("too_many_files", `Maksimal ${PROOF_MAX_FILES} foto bukti transfer.`);
  if (chosen.some((f) => f.length > PROOF_MAX_BYTES)) throw new DomainError("too_large", "Ukuran tiap foto bukti maksimal 3 MB.");
  const checked = chosen.map((bytes) => ({ bytes, img: validateImage(bytes) }));
  const written: string[] = [];
  try {
  return await withStore(exec, ref.storeId, async (tx) => {
    const [o] = await tx.select({ status: order.status, method: order.paymentMethod }).from(order).where(and(eq(order.storeId, ref.storeId), eq(order.id, ref.orderId))).for("update");
    if (!o || o.method !== "bank_transfer") throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    if (o.status !== "awaiting_payment") throw new DomainError("not_awaiting", "Pesanan ini tidak menunggu pembayaran lagi.");
    const [waiting] = await tx.select({ id: paymentProof.id }).from(paymentProof).where(and(eq(paymentProof.storeId, ref.storeId), eq(paymentProof.orderId, ref.orderId), eq(paymentProof.status, "sent")));
    if (waiting) throw new DomainError("proof_waiting", "Bukti transfer sebelumnya masih menunggu pemeriksaan penjual.");
    // Decision 37: the window bounds the upload too, so a proof sent after it cannot keep the stock reserved (the expiry sweep skips waiting proofs).
    const [t] = await tx.select({ orderId: orderBankTransfer.orderId }).from(orderBankTransfer).where(and(eq(orderBankTransfer.storeId, ref.storeId), eq(orderBankTransfer.orderId, ref.orderId), sql`${bankTransferDeadline()} > now()`));
    if (!t) throw new DomainError("window_closed", "Batas waktu pembayaran sudah lewat. Hubungi penjual bila kamu sudah mentransfer.");
    const stored: ProofFile[] = checked.map(({ bytes, img }) => ({ key: `${ref.storeId}/${randomUUID()}.${mediaExt[img.mime]}`, mime: img.mime, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }));
    const [row] = await tx.insert(paymentProof).values({ storeId: ref.storeId, orderId: ref.orderId, files: stored }).returning({ id: paymentProof.id });
    for (let i = 0; i < stored.length; i++) {
      written.push(stored[i]!.key); // before the write: a file cut short by a failing write is removed too
      await write(stored[i]!.key, checked[i]!.bytes);
    }
    await notifyOwners(tx, ref.storeId, `Bukti transfer untuk pesanan #${ref.orderId}`, `Pembeli mengirim bukti transfer untuk pesanan #${ref.orderId}. Cocokkan dengan mutasi rekeningmu, lalu konfirmasi atau tolak di Seller Admin. Bukti saja tidak mengubah status pesanan.\n\nBuka pesanannya: ${surfaceOriginsFromEnv(process.env).appOrigin}/seller/orders/${ref.orderId}`);
    return { id: row!.id };
  });
  } catch (err) {
    // Nothing was recorded: remove the files this attempt wrote, so no private file outlives a refused upload (best effort; the row is the only reader).
    for (const key of written) await ctx.remove?.(key).catch(() => undefined);
    throw err;
  }
}

const fileRef = z.strictObject({ proofId: z.uuid(), n: z.coerce.number().int().min(1).max(PROOF_MAX_FILES) });
async function proofFile(tx: Executor, storeId: number, orderId: number, raw: unknown): Promise<{ file: ProofFile; n: number } | null> {
  const parsed = fileRef.safeParse(raw);
  if (!parsed.success) return null;
  const [p] = await tx.select({ files: paymentProof.files }).from(paymentProof).where(and(eq(paymentProof.storeId, storeId), eq(paymentProof.orderId, orderId), eq(paymentProof.id, parsed.data.proofId)));
  const file = p?.files[parsed.data.n - 1];
  return file ? { file, n: parsed.data.n } : null;
}
/** The buyer's own proof file, through the signed order-status link only (the ref is resolved from the verified token by the caller). */
export async function buyerProofFile(exec: Executor, ref: BuyerOrderRef, raw: unknown) {
  return withStore(exec, ref.storeId, (tx) => proofFile(tx, ref.storeId, ref.orderId, raw));
}

// ── Seller: review, confirm, reject (finance role) ───────────────────────────────────────────────────────────────────

const extensionsOf = (tx: Executor, storeId: number, orderId: number) =>
  tx.select({ days: orderBankTransferExtension.days, expiresAt: orderBankTransferExtension.expiresAt, createdAt: orderBankTransferExtension.createdAt }).from(orderBankTransferExtension)
    .where(and(eq(orderBankTransferExtension.storeId, storeId), eq(orderBankTransferExtension.orderId, orderId))).orderBy(asc(orderBankTransferExtension.seq));
const daysLeft = (extensions: { days: number }[]) => EXTEND_MAX_DAYS - extensions.reduce((n, x) => n + x.days, 0);

export type SellerBankTransfer = {
  accounts: BankAccountSnapshot[]; expiresAt: Date;
  /** What the buyer transfers, and the unique code in it (0 without one). */
  transferIdr: number; uniqueCode: number;
  /** The extensions so far, oldest first, and the choices of days left; no choice for a member who may not extend, a paid or closed order and a deadline that passed. */
  extensions: { days: number; expiresAt: Date; createdAt: Date }[]; extendDays: number[];
  confirmation: { reason: string; proofId: string | null; createdAt: Date } | null; proofs: ProofView[] | null;
  /** The buyer sent a proof nobody decided on yet; for every reader, unlike the proof itself. */
  proofWaiting: boolean;
};
/** The order page: destinations, expiry and the confirmation for everyone who sees the order; the proofs only for the finance role (decision 39). */
export async function sellerBankTransferOrder(scope: SellerScope, orderId: number): Promise<SellerBankTransfer | null> {
  requireCap(scope, "orders.read");
  const finance = can(scope, "finance.confirm_payment");
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const t = await orderTransfer(tx, scope.storeId, orderId);
    if (!t) return null;
    const [[c], proofs, extensions, waiting] = await Promise.all([
      tx.select({ reason: bankTransferConfirmation.reason, proofId: bankTransferConfirmation.proofId, createdAt: bankTransferConfirmation.createdAt }).from(bankTransferConfirmation).where(and(eq(bankTransferConfirmation.storeId, scope.storeId), eq(bankTransferConfirmation.orderId, orderId))),
      finance ? tx.select().from(paymentProof).where(and(eq(paymentProof.storeId, scope.storeId), eq(paymentProof.orderId, orderId))).orderBy(desc(paymentProof.createdAt)) : Promise.resolve(null),
      extensionsOf(tx, scope.storeId, orderId),
      tx.select({ id: paymentProof.id }).from(paymentProof).where(and(eq(paymentProof.storeId, scope.storeId), eq(paymentProof.orderId, orderId), eq(paymentProof.status, "sent"))).limit(1),
    ]);
    const left = finance && !c && t.status === "awaiting_payment" && t.total > 0 && t.expiresAt.getTime() > Date.now() ? daysLeft(extensions) : 0;
    return { accounts: t.accounts, expiresAt: t.expiresAt, transferIdr: t.total + t.uniqueCode, uniqueCode: t.uniqueCode, extensions, extendDays: EXTEND_DAYS.filter((d) => d <= left), confirmation: c ?? null, proofs: proofs?.map(proofView) ?? null, proofWaiting: t.status === "awaiting_payment" && waiting.length > 0 };
  });
}
/** A proof file for the store's finance role. */
export async function sellerProofFile(scope: SellerScope, orderId: number, raw: unknown) {
  requireRead(scope, "finance.confirm_payment"); // D-49: looking at a proof is a read; confirming it is not
  return withStore(scope.exec, scope.storeId, (tx) => proofFile(tx, scope.storeId, orderId, raw));
}

const confirmInput = z.strictObject({ orderId: z.coerce.number().int().positive(), reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500), proofId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()) });
/**
 * Decision 38: the seller confirms the transfer after comparing it with their own bank statement. One append-only record (who, why, the proof
 * looked at, or none), the proof accepted, then the same post-payment path as a verified provider payment (`applyTransition` "pay": paid time,
 * purchase signal, notifications). A second confirmation changes nothing.
 */
export async function confirmBankTransfer(scope: SellerScope, raw: unknown): Promise<void> {
  requireCap(scope, "finance.confirm_payment");
  const input = confirmInput.parse(raw);
  await withStore(scope.exec, scope.storeId, async (tx) => {
    const [o] = await tx.select({ status: order.status, method: order.paymentMethod }).from(order).where(and(eq(order.storeId, scope.storeId), eq(order.id, input.orderId))).for("update");
    if (!o || o.method !== "bank_transfer") throw new DomainError("not_found", "Pesanan transfer bank tidak ditemukan.");
    const [done] = await tx.select({ id: bankTransferConfirmation.id }).from(bankTransferConfirmation).where(and(eq(bankTransferConfirmation.storeId, scope.storeId), eq(bankTransferConfirmation.orderId, input.orderId)));
    if (done) throw new DomainError("already_confirmed", "Pembayaran pesanan ini sudah dikonfirmasi. Catatan konfirmasi tidak bisa diubah.");
    if (o.status !== "awaiting_payment") throw new DomainError("not_awaiting", "Pesanan ini tidak menunggu pembayaran lagi.");
    if (input.proofId) {
      const [p] = await tx.update(paymentProof).set({ status: "accepted", decidedBy: scope.userId, decidedAt: new Date() })
        .where(and(eq(paymentProof.storeId, scope.storeId), eq(paymentProof.orderId, input.orderId), eq(paymentProof.id, input.proofId), eq(paymentProof.status, "sent"))).returning({ id: paymentProof.id });
      if (!p) throw new DomainError("proof_unavailable", "Bukti transfer itu tidak bisa dipakai (sudah diputuskan atau bukan milik pesanan ini).");
    }
    await tx.insert(bankTransferConfirmation).values({ storeId: scope.storeId, orderId: input.orderId, proofId: input.proofId ?? null, confirmedBy: scope.userId, reason: input.reason });
    await applyTransition(tx, scope.storeId, input.orderId, "pay", `Transfer bank dikonfirmasi penjual: ${input.reason}`.slice(0, 500), scope.userId);
    await enqueueTransferNotification(tx, scope.storeId, input.orderId);
    await audit(tx, scope, "bank_transfer.confirm", String(input.orderId), `proof=${input.proofId ?? "none"}; ${input.reason}`, "finance.confirm_payment", "order");
  });
}

const rejectInput = z.strictObject({ orderId: z.coerce.number().int().positive(), proofId: z.uuid(), reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500) });
/** Reject a proof with a reason the buyer reads; the buyer may then send a new one. The order does not change. */
export async function rejectPaymentProof(scope: SellerScope, raw: unknown): Promise<void> {
  requireCap(scope, "finance.confirm_payment");
  const input = rejectInput.parse(raw);
  await withStore(scope.exec, scope.storeId, async (tx) => {
    const [o] = await tx.select({ status: order.status }).from(order).where(and(eq(order.storeId, scope.storeId), eq(order.id, input.orderId))).for("update");
    if (o?.status !== "awaiting_payment") throw new DomainError("not_awaiting", "Pesanan ini tidak menunggu pembayaran lagi.");
    const [p] = await tx.update(paymentProof).set({ status: "rejected", decidedBy: scope.userId, decidedAt: new Date(), rejectReason: input.reason })
      .where(and(eq(paymentProof.storeId, scope.storeId), eq(paymentProof.orderId, input.orderId), eq(paymentProof.id, input.proofId), eq(paymentProof.status, "sent"))).returning({ id: paymentProof.id });
    if (!p) throw new DomainError("proof_unavailable", "Bukti transfer itu sudah diputuskan atau bukan milik pesanan ini.");
    await enqueueTransferNotification(tx, scope.storeId, input.orderId, input.proofId);
    await audit(tx, scope, "bank_transfer.proof_reject", String(input.orderId), `proof=${input.proofId}; ${input.reason}`, "finance.confirm_payment", "order");
  });
}

const extendInput = z.strictObject({ orderId: z.coerce.number().int().positive(), days: z.coerce.number().refine((d) => (EXTEND_DAYS as readonly number[]).includes(d), "Pilih 1, 2, atau 3 hari."), from: z.iso.datetime() });
/**
 * T-204 (S-08): more time for an unpaid bank-transfer order, before its deadline passes. `from` is the deadline the form showed, so a second press or another
 * member's extension adds nothing by surprise. The order lock is the one the expiry sweep takes: whichever comes first decides, and the other sees it.
 */
export async function extendBankTransfer(scope: SellerScope, raw: unknown): Promise<{ expiresAt: Date }> {
  requireCap(scope, "finance.confirm_payment");
  const input = extendInput.parse(raw);
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const [o] = await tx.select({ status: order.status, method: order.paymentMethod }).from(order).where(and(eq(order.storeId, scope.storeId), eq(order.id, input.orderId))).for("update");
    const t = o?.method === "bank_transfer" ? await orderTransfer(tx, scope.storeId, input.orderId) : null;
    if (!o || !t) throw new DomainError("not_found", "Pesanan transfer bank tidak ditemukan.");
    if (o.status !== "awaiting_payment") throw new DomainError("not_awaiting", "Pesanan ini tidak menunggu pembayaran lagi.");
    if (t.expiresAt.getTime() <= Date.now()) throw new DomainError("window_closed", "Batas waktu bayar sudah lewat, jadi tidak bisa diperpanjang.");
    if (t.expiresAt.toISOString() !== new Date(input.from).toISOString()) throw new DomainError("conflict", "Batas waktu bayar baru saja berubah. Muat ulang halaman lalu coba lagi.");
    const before = await extensionsOf(tx, scope.storeId, input.orderId);
    if (input.days > daysLeft(before)) throw new DomainError("extend_limit", `Batas waktu bayar hanya bisa ditambah ${EXTEND_MAX_DAYS} hari per pesanan. Sisa ${daysLeft(before)} hari.`);
    // The guard writes both ends itself; the values here only satisfy the column types.
    const [row] = await tx.insert(orderBankTransferExtension).values({ storeId: scope.storeId, orderId: input.orderId, seq: before.length + 1, days: input.days, previousExpiresAt: t.expiresAt, expiresAt: t.expiresAt, actorUserId: scope.userId }).returning({ expiresAt: orderBankTransferExtension.expiresAt });
    await audit(tx, scope, "bank_transfer.extend", String(input.orderId), `days=${input.days}; until=${row!.expiresAt.toISOString()}`, "finance.confirm_payment", "order");
    return { expiresAt: row!.expiresAt };
  });
}

// ── Worker and cleanup ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Decision 37: an unpaid bank-transfer order whose payment window passed is cancelled and its stock returned (the one status writer). An
 * order with a proof still waiting for the seller is left alone: the buyer acted within the window and only the seller can decide (D-36).
 */
export async function expireBankTransferOrders(db: Db, limit = 100): Promise<number> {
  const due = (await db.execute(sql`
    select t.store_id, t.order_id from public.order_bank_transfer t join public."order" o on o.store_id = t.store_id and o.id = t.order_id
     where o.status = 'awaiting_payment' and t.expires_at < now() and ${bankTransferDeadline("t")} < now()
       and not exists (select 1 from public.bank_transfer_confirmation c where c.store_id = t.store_id and c.order_id = t.order_id)
       and not exists (select 1 from public.payment_proof p where p.store_id = t.store_id and p.order_id = t.order_id and p.status = 'sent')
     order by t.expires_at limit ${limit}`)) as unknown as { store_id: string; order_id: string }[];
  let n = 0;
  for (const r of due) {
    const storeId = Number(r.store_id), orderId = Number(r.order_id);
    try {
      const moved = await withStore(db, storeId, async (tx) => {
        const [o] = await tx.select({ status: order.status }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId))).for("update");
        if (o?.status !== "awaiting_payment") return false;
        // Re-checked under the order lock: a proof sent, a confirmation recorded or a deadline extended since the scan keeps the order.
        const [still] = (await tx.execute(sql`select 1 from public.order_bank_transfer t where t.store_id = ${storeId} and t.order_id = ${orderId} and ${bankTransferDeadline("t")} < now()
          and not exists (select 1 from public.bank_transfer_confirmation c where c.store_id = t.store_id and c.order_id = t.order_id)
          and not exists (select 1 from public.payment_proof p where p.store_id = t.store_id and p.order_id = t.order_id and p.status = 'sent')`)) as unknown as unknown[];
        if (!still) return false;
        await applyTransition(tx, storeId, orderId, "cancel", "Batas waktu pembayaran transfer bank lewat; stok dikembalikan", BANK_TRANSFER_SYSTEM_ACTOR);
        return true;
      });
      if (moved) n++;
    } catch (err) {
      // One order that cannot move never stops the others; it is logged (codes only) and retried by the next sweep.
      console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "bank_transfer.expire_failed", storeId, orderId, error: err instanceof DomainError ? err.code : "error" }));
    }
  }
  return n;
}
registerSchedule({ kind: BANK_TRANSFER_EXPIRE, period: "minute", catchUp: 0 });
registerPlatformHandler(BANK_TRANSFER_EXPIRE, async ({ db }) => { await expireBankTransferOrders(db); }, { replaySafe: true });

/**
 * D-33: delete the proof files of orders closed (completed, cancelled or returned) longer ago than the retention period of class `payment_proof`
 * (90 days, Owner-configurable; no period = off). The row stays with `files_purged_at`, so the confirmation record keeps naming it. Platform pool.
 */
export async function purgeProofFiles(db: Db, unlinkFile: (key: string) => Promise<void>, limit = 200): Promise<{ enabled: boolean; purged: number }> {
  const [policy] = (await db.execute(sql`select period_days from public.retention_policy where class = 'payment_proof'`)) as unknown as { period_days: number }[];
  if (!policy) return { enabled: false, purged: 0 };
  const due = (await db.execute(sql`
    select p.store_id, p.id, p.files from public.payment_proof p join public."order" o on o.store_id = p.store_id and o.id = p.order_id
     where p.files_purged_at is null and o.status in ('completed', 'cancelled', 'returned') and o.updated_at < now() - ${policy.period_days} * interval '1 day'
     order by o.updated_at limit ${limit}`)) as unknown as { store_id: string; id: string; files: ProofFile[] }[];
  let purged = 0;
  for (const p of due) {
    try {
      for (const f of p.files) await unlinkFile(f.key);
      await db.update(paymentProof).set({ files: [], filesPurgedAt: new Date() }).where(and(eq(paymentProof.storeId, Number(p.store_id)), eq(paymentProof.id, p.id), isNull(paymentProof.filesPurgedAt)));
      purged++;
    } catch {
      console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "payment_proof.purge_failed", storeId: Number(p.store_id), proofId: p.id }));
    }
  }
  return { enabled: true, purged };
}
