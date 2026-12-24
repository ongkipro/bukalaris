import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor, Tx } from "../client.ts";
import { pgCode } from "../ops/capabilities.ts";
import { can, DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { withAffiliate, withStore } from "../platform/tenant.ts";
import { auditLog } from "../schema.ts";
import { affiliateBankAccount, affiliateCommission, affiliateCorrection, affiliatePayment, affiliatePaymentItem, PAYMENT_METHODS, PAYMENT_RESPONSES, type COMMISSION_STATUSES } from "./schema-affiliate.ts";
import { notifyAffiliate } from "./notify.ts";
import { AFFILIATE_PAYMENT_MAX_COMMISSIONS } from "./settings.ts";

// T-109 — affiliate payment records, corrections, the affiliate's answer, the shared statement and the affiliate's bank details (ADR-0015 decisions 4 to
// 9; C-A2, C-A5, C-A7; D-38 A; D-39). Recording moves no money and calls no provider: the seller pays outside Bukalaris and types the bank transaction
// data. Every invariant lives in the database (migration 0029), these services only name the move. Each has a named test in test/t109-*.test.ts:
// - A recorded payment, its items, the answers and corrections are never edited or deleted, by any role; a mistake is a reversing record.
// - A payment's amount equals the sum of the commissions it covers and the corrections it applies, checked at COMMIT (BKAP1); every open correction of
//   the pair applies to the next payment (BKAP3).
// - A commission is covered by at most one non-reversed payment, also under concurrency (row lock in the item guard, BKAP2).
// - Seller and affiliate read the same statement from the same functions, scoped by the transaction context; no order id or buyer data on the affiliate side.
// - The affiliate's bank details change only with a fresh step-up of its own session, with an audit row and an e-mail notice; the paying store's finance role
//   sees them unmasked only while the membership is active and a commission is payable.

type CommissionStatus = (typeof COMMISSION_STATUSES)[number];
const ident = z.number().int().positive().safe();
const idr = z.number().int().positive().safe();
const bankCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,12}$/, "Pilih bank.");
const accountNumber = z.string().trim().regex(/^[0-9]{5,24}$/, "Nomor rekening 5 sampai 24 angka tanpa spasi atau tanda hubung.");
const reason = z.string().trim().min(1, "Isi alasan.").max(300);
const dbMessage = (err: unknown): string => (err instanceof Error ? `${err.message} ${dbMessage(err.cause)}` : "");
export const maskAccountNumber = (n: string) => `••••${n.slice(-4)}`;

/** The database refusals of 0029, in the seller's words. */
function paymentError(err: unknown): never {
  switch (pgCode(err)) {
    case "BKAP1":
      throw new DomainError("amount_mismatch", "Jumlah pembayaran harus sama dengan total komisi yang dibayar ditambah koreksi.");
    case "BKAP2":
      throw new DomainError("not_payable", "Ada komisi yang belum dapat dibayar atau sudah tercakup pembayaran lain. Muat ulang daftar komisi.");
    case "BKAP3":
      throw new DomainError("open_correction", "Ada koreksi baru untuk afiliator ini. Muat ulang lalu catat pembayaran lagi.");
    case "BKAP4":
      throw new DomainError("confirmed", "Pembayaran yang sudah dikonfirmasi afiliator tidak dapat dibatalkan.");
    case "23514":
      throw new DomainError("refused", "Catatan pembayaran ditolak: periksa afiliator, komisi dan data transfer.");
  }
  throw err;
}

const audit = (tx: Tx, scope: SellerScope, action: string, subjectId: number, text: string, accessLevel: "write" | "full" = "write", subjectKind = "affiliate_payment") =>
  tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "affiliate.payments.manage", action, subjectKind, subjectId: String(subjectId), accessLevel, outcome: "allowed", reason: text.slice(0, 500) });

// ── The seller: record, correct, reverse ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const paymentInput = z.strictObject({
  affiliateId: ident,
  commissionIds: z.array(ident).min(1, "Pilih komisi yang dibayar.").max(AFFILIATE_PAYMENT_MAX_COMMISSIONS),
  amountIdr: idr,
  method: z.enum(PAYMENT_METHODS),
  payerBankCode: bankCode,
  payerAccountName: z.string().trim().min(2, "Isi nama pemilik rekening pengirim.").max(120),
  payeeBankCode: bankCode,
  payeeAccountNumber: accountNumber,
  bankReference: z.string().trim().min(3, "Isi nomor referensi transaksi bank.").max(64),
  transferredAt: z.coerce.date(),
});
export type AffiliatePaymentInput = z.input<typeof paymentInput>;

/**
 * Record one payment the seller made to one affiliate (decision 5): the commissions it covers, the typed bank transaction data and the amount as
 * transferred. Every open correction of this affiliate is applied to it. The database refuses a commission that is not `payable` or already covered, and
 * at COMMIT an amount that is not the sum of the covered commissions and the applied corrections. The covered commissions become `paid`.
 * One mail asks the affiliate to confirm or dispute it, in the same transaction (T-182, C61).
 * Call it with a top-level scope only: inside an outer transaction `withStore` opens a savepoint, and the item guard (same-transaction `xmin`) then refuses
 * every item, failing closed.
 */
export async function recordAffiliatePayment(scope: SellerScope, raw: AffiliatePaymentInput): Promise<{ paymentId: number }> {
  requireCap(scope, "affiliate.payments.manage");
  const input = paymentInput.parse(raw);
  const commissionIds = [...new Set(input.commissionIds)];
  try {
    return await withStore(scope.exec, scope.storeId, async (tx) => {
      const [p] = await tx
        .insert(affiliatePayment)
        .values({
          storeId: scope.storeId,
          affiliateId: input.affiliateId,
          kind: "payment",
          amountIdr: input.amountIdr,
          method: input.method,
          payerBankCode: input.payerBankCode,
          payerAccountName: input.payerAccountName,
          payeeBankCode: input.payeeBankCode,
          payeeAccountNumber: input.payeeAccountNumber,
          bankReference: input.bankReference,
          transferredAt: input.transferredAt,
          recordedBy: scope.userId,
        })
        .returning({ id: affiliatePayment.id });
      const paymentId = p!.id;
      // Amounts come from the obligations and corrections themselves, never from the form; the guard re-checks each one under a row lock.
      const c = affiliateCommission;
      const owed = await tx.select({ id: c.id, amount: c.commissionIdr }).from(c).where(and(eq(c.storeId, scope.storeId), eq(c.affiliateId, input.affiliateId), inArray(c.id, commissionIds)));
      if (owed.length !== commissionIds.length) throw new DomainError("not_found", "Komisi tidak ditemukan untuk afiliator ini.");
      const k = affiliateCorrection;
      const open = await tx.select({ id: k.id, amount: k.amountIdr }).from(k).where(and(eq(k.storeId, scope.storeId), eq(k.affiliateId, input.affiliateId), isNull(k.paymentId))).orderBy(asc(k.id));
      await tx.insert(affiliatePaymentItem).values([
        ...owed.map((o) => ({ storeId: scope.storeId, paymentId, commissionId: o.id, amountIdr: o.amount })),
        ...open.map((o) => ({ storeId: scope.storeId, paymentId, correctionId: o.id, amountIdr: o.amount })),
      ]);
      await audit(tx, scope, "affiliate.payment.record", paymentId, `affiliate=${input.affiliateId}; amount=${input.amountIdr}; commissions=${owed.length}; corrections=${open.length}; ${input.payeeBankCode} ${maskAccountNumber(input.payeeAccountNumber)}`);
      await notifyAffiliate(tx, scope, { kind: "payment", id: paymentId, amountIdr: input.amountIdr });
      return { paymentId };
    });
  } catch (err) {
    paymentError(err);
  }
}

/** A manual correction against the affiliate's next payment (decision 4, D-38 A): negative deducts (for example an order returned after it became payable), positive adds. */
export async function recordAffiliateCorrection(scope: SellerScope, raw: { affiliateId: number; amountIdr: number; reason: string; commissionId?: number }): Promise<{ correctionId: number }> {
  requireCap(scope, "affiliate.payments.manage");
  const input = z.strictObject({ affiliateId: ident, amountIdr: z.number().int().safe().refine((n) => n !== 0, "Jumlah koreksi tidak boleh nol."), reason, commissionId: ident.optional() }).parse(raw);
  try {
    return await withStore(scope.exec, scope.storeId, async (tx) => {
      const [row] = await tx
        .insert(affiliateCorrection)
        .values({ storeId: scope.storeId, affiliateId: input.affiliateId, amountIdr: input.amountIdr, reason: input.reason, commissionId: input.commissionId ?? null, createdBy: scope.userId })
        .returning({ id: affiliateCorrection.id });
      await audit(tx, scope, "affiliate.correction.record", row!.id, `affiliate=${input.affiliateId}; amount=${input.amountIdr}; ${input.reason}`, "write", "affiliate_correction");
      return { correctionId: row!.id };
    });
  } catch (err) {
    paymentError(err);
  }
}

/** Undo a recorded payment by a reversing record (decision 5): its commissions are `payable` again and its corrections open again. Not after the affiliate confirmed it. */
export async function reverseAffiliatePayment(scope: SellerScope, raw: { paymentId: number; reason: string }): Promise<{ reversalId: number }> {
  requireCap(scope, "affiliate.payments.manage");
  const input = z.strictObject({ paymentId: ident, reason }).parse(raw);
  try {
    return await withStore(scope.exec, scope.storeId, async (tx) => {
      const p = affiliatePayment;
      const [orig] = await tx.select({ affiliateId: p.affiliateId, amountIdr: p.amountIdr }).from(p).where(and(eq(p.storeId, scope.storeId), eq(p.id, input.paymentId), eq(p.kind, "payment")));
      if (!orig) throw new DomainError("not_found", "Pembayaran tidak ditemukan.");
      const [row] = await tx
        .insert(p)
        .values({ storeId: scope.storeId, affiliateId: orig.affiliateId, kind: "reversal", reversesPaymentId: input.paymentId, amountIdr: -orig.amountIdr, reason: input.reason, recordedBy: scope.userId })
        .returning({ id: p.id });
      await audit(tx, scope, "affiliate.payment.reverse", input.paymentId, `reversal=${row!.id}; ${input.reason}`);
      return { reversalId: row!.id };
    });
  } catch (err) {
    if (pgCode(err) === "23505") throw new DomainError("already_reversed", "Pembayaran ini sudah dibatalkan.");
    paymentError(err);
  }
}

// ── The shared statement (decision 6): one set of functions, scoped by the transaction context ────────────────────────────────────────────────────

export type StatementSummary = {
  storeId: number; storeName: string; affiliateId: number; affiliateName: string;
  pending: { count: number; idr: number }; payable: { count: number; idr: number }; paid: { count: number; idr: number };
  confirmed: { count: number; idr: number }; disputed: { count: number; idr: number };
  /** `payable_at` of the oldest payable commission, and its age in whole days (null when nothing is payable). */
  oldestPayableAt: Date | null; oldestPayableAgeDays: number | null;
  /** Payable commissions older than `arrearsDays` (gross, before corrections). */
  overdue: { count: number; idr: number };
  /** Open corrections (signed) and the net owed: payable + open corrections. */
  openCorrectionsIdr: number; netOwedIdr: number;
  /** D-39 A: something is overdue AND the net owed is above zero. */
  inArrears: boolean; arrearsDays: number; frozen: boolean;
};
/** A commission line: amounts, state and dates only. No order id, order number or buyer data (PRIV-7). */
export type StatementLine = { commissionId: number; storeId: number; affiliateId: number; status: CommissionStatus; commissionBaseIdr: number; commissionIdr: number; createdAt: Date; deliveredAt: Date | null; payableAt: Date | null; paymentId: number | null; overdue: boolean };
export type StatementPayment = {
  paymentId: number; storeId: number; affiliateId: number; kind: "payment" | "reversal"; reversesPaymentId: number | null; amountIdr: number; method: string | null;
  payerBankCode: string | null; payerAccountName: string | null; payeeBankCode: string | null; payeeAccountMasked: string | null; bankReference: string | null;
  transferredAt: Date | null; reason: string | null; recordedAt: Date; reversedBy: number | null;
  response: { outcome: (typeof PAYMENT_RESPONSES)[number]; reason: string | null; at: Date } | null;
};
export type StatementCorrection = { correctionId: number; storeId: number; affiliateId: number; commissionId: number | null; amountIdr: number; reason: string; paymentId: number | null; createdAt: Date };
export type AffiliateStatement = { summary: StatementSummary[]; lines: StatementLine[]; payments: StatementPayment[]; corrections: StatementCorrection[] };

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v);
const optNum = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const date = (v: unknown) => new Date(v as string);
const optDate = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string));
const optStr = (v: unknown) => (v === null || v === undefined ? null : String(v));
const DAY_MS = 86_400_000;

/** Read the statement in the context the transaction already carries (a store's or an affiliate's). The same SQL serves both sides. `lines`: the commission lines too. */
async function readStatement(tx: Executor, lines = true): Promise<AffiliateStatement> {
  const q = async (fn: string) => (await tx.execute(sql.raw(`select * from public.${fn}()`))) as unknown as Row[];
  const [s, l, p, k] = [await q("affiliate_statement"), lines ? await q("affiliate_statement_lines") : [], await q("affiliate_statement_payments"), await q("affiliate_statement_corrections")];
  const now = Date.now();
  return {
    summary: s.map((r) => {
      const oldest = optDate(r.r_oldest_payable_at);
      return {
        storeId: num(r.r_store_id), storeName: String(r.r_store_name), affiliateId: num(r.r_affiliate_id), affiliateName: String(r.r_affiliate_name),
        pending: { count: num(r.r_pending_count), idr: num(r.r_pending_idr) }, payable: { count: num(r.r_payable_count), idr: num(r.r_payable_idr) },
        paid: { count: num(r.r_paid_count), idr: num(r.r_paid_idr) }, confirmed: { count: num(r.r_confirmed_count), idr: num(r.r_confirmed_idr) },
        disputed: { count: num(r.r_disputed_count), idr: num(r.r_disputed_idr) },
        oldestPayableAt: oldest, oldestPayableAgeDays: oldest ? Math.max(0, Math.floor((now - oldest.getTime()) / DAY_MS)) : null,
        overdue: { count: num(r.r_overdue_count), idr: num(r.r_overdue_idr) }, openCorrectionsIdr: num(r.r_open_corrections_idr), netOwedIdr: num(r.r_net_owed_idr),
        inArrears: Boolean(r.r_in_arrears), arrearsDays: num(r.r_arrears_days), frozen: Boolean(r.r_frozen),
      };
    }),
    lines: l.map((r) => ({
      commissionId: num(r.r_commission_id), storeId: num(r.r_store_id), affiliateId: num(r.r_affiliate_id), status: r.r_status as CommissionStatus,
      commissionBaseIdr: num(r.r_commission_base_idr), commissionIdr: num(r.r_commission_idr), createdAt: date(r.r_created_at), deliveredAt: optDate(r.r_delivered_at),
      payableAt: optDate(r.r_payable_at), paymentId: optNum(r.r_payment_id), overdue: Boolean(r.r_overdue),
    })),
    payments: p.map((r) => ({
      paymentId: num(r.r_payment_id), storeId: num(r.r_store_id), affiliateId: num(r.r_affiliate_id), kind: r.r_kind as "payment" | "reversal", reversesPaymentId: optNum(r.r_reverses_payment_id),
      amountIdr: num(r.r_amount_idr), method: optStr(r.r_method), payerBankCode: optStr(r.r_payer_bank_code), payerAccountName: optStr(r.r_payer_account_name),
      payeeBankCode: optStr(r.r_payee_bank_code), payeeAccountMasked: optStr(r.r_payee_account_masked), bankReference: optStr(r.r_bank_reference),
      transferredAt: optDate(r.r_transferred_at), reason: optStr(r.r_reason), recordedAt: date(r.r_recorded_at), reversedBy: optNum(r.r_reversed_by),
      response: r.r_response ? { outcome: r.r_response as "confirmed" | "disputed", reason: optStr(r.r_response_reason), at: date(r.r_responded_at) } : null,
    })),
    corrections: k.map((r) => ({
      correctionId: num(r.r_correction_id), storeId: num(r.r_store_id), affiliateId: num(r.r_affiliate_id), commissionId: optNum(r.r_commission_id),
      amountIdr: num(r.r_amount_idr), reason: String(r.r_reason), paymentId: optNum(r.r_payment_id), createdAt: date(r.r_created_at),
    })),
  };
}

/** The seller's statement: every affiliate of this store (Seller Admin, both roles read). */
export function sellerAffiliateStatement(scope: SellerScope): Promise<AffiliateStatement> {
  requireCap(scope, "affiliate.read");
  return withStore(scope.exec, scope.storeId, (tx) => readStatement(tx));
}

/** The affiliate's statement: every store it is a member of. `affiliateId` comes from the verified affiliate session (T-110). */
export function ownAffiliateStatement(exec: Executor, affiliateId: number): Promise<AffiliateStatement> {
  return withAffiliate(exec, ident.parse(affiliateId), (tx) => readStatement(tx));
}

/** The same without the commission lines, which the portal reads a page at a time (`ownCommissionLedger`, D-91). */
export async function ownAffiliateOverview(exec: Executor, affiliateId: number): Promise<Omit<AffiliateStatement, "lines">> {
  const { summary, payments, corrections } = await withAffiliate(exec, ident.parse(affiliateId), (tx) => readStatement(tx, false));
  return { summary, payments, corrections };
}

// ── The affiliate: confirm or dispute a payment (decision 4; D-39: per payment, once) ────────────────────────────────────────────────────────────

export async function respondToAffiliatePayment(exec: Executor, affiliateId: number, raw: { paymentId: number; outcome: "confirmed" | "disputed"; reason?: string }): Promise<void> {
  const input = z
    .strictObject({ paymentId: ident, outcome: z.enum(PAYMENT_RESPONSES), reason: z.string().trim().min(3, "Tulis alasan singkat.").max(300).optional() })
    .refine((v) => v.outcome === "confirmed" || v.reason !== undefined, { message: "Tulis alasan singkat.", path: ["reason"] })
    .parse(raw);
  try {
    await withAffiliate(exec, ident.parse(affiliateId), (tx) => tx.execute(sql`select public.affiliate_respond_payment(${input.paymentId}::bigint, ${input.outcome}, ${input.reason ?? null}::text)`));
  } catch (err) {
    if (pgCode(err) === "P0002") throw new DomainError("not_found", "Pembayaran tidak ditemukan.");
    if (pgCode(err) === "23505") throw new DomainError("already_answered", "Pembayaran ini sudah kamu jawab.");
    if (pgCode(err) === "23514") throw new DomainError("not_answerable", "Pembayaran ini sudah dibatalkan toko.");
    throw err;
  }
}

// ── The affiliate's bank details (decision 9, C-A7) ─────────────────────────────────────────────────────────────────────────────────────────────

export type BankDetails = { bankCode: string; account: string; holderName: string; revealed: boolean; changedAt: Date };

/**
 * Change the affiliate's bank details: a new row, accepted by the database only when THIS session (`sessionId`, from the server-side affiliate session,
 * never a form value) verified a second-factor code within the step-up window and that code was not used for an earlier change. The same statement writes
 * the audit entry and the e-mail notice to the affiliate's address. No 72-hour hold (Bukalaris pays nothing, C-A7).
 */
export async function setOwnBankDetails(exec: Executor, affiliateId: number, raw: { sessionId: string; bankCode: string; accountNumber: string; holderName: string }): Promise<void> {
  const input = z.strictObject({ sessionId: z.string().min(1).max(200), bankCode, accountNumber, holderName: z.string().trim().min(2, "Nama pemilik rekening minimal 2 karakter.").max(120) }).parse(raw);
  const id = ident.parse(affiliateId);
  try {
    await withAffiliate(exec, id, (tx) => tx.insert(affiliateBankAccount).values({ affiliateId: id, bankCode: input.bankCode, accountNumber: input.accountNumber, holderName: input.holderName, stepUpSessionId: input.sessionId }));
  } catch (err) {
    if (/reauth_required/.test(dbMessage(err))) throw new DomainError("reauth_required", "Masukkan kode verifikasi dua langkah lagi untuk mengganti rekening.");
    throw err;
  }
}

/** The affiliate's own current bank details, masked like everywhere else (the portal shows the bank and the last four digits). */
export async function ownBankDetails(exec: Executor, affiliateId: number): Promise<BankDetails | null> {
  const id = ident.parse(affiliateId);
  const b = affiliateBankAccount;
  const [row] = await withAffiliate(exec, id, (tx) => tx.select().from(b).where(eq(b.affiliateId, id)).orderBy(desc(b.id)).limit(1));
  return row ? { bankCode: row.bankCode, account: maskAccountNumber(row.accountNumber), holderName: row.holderName, revealed: false, changedAt: row.createdAt } : null;
}

/**
 * The affiliate's bank details as this store sees them (decision 9, D-31 OPEN-A4; D-39 C and D). Nothing unless the membership is active or suspended and
 * the pair has commission history; unmasked only for the store's finance role (`affiliate.payments.manage`) while the store owes a `payable` commission
 * (database), whatever the membership state; an unmasked read is audited. Every other member of the store sees them masked.
 */
export async function payeeBankDetails(scope: SellerScope, affiliateId: number): Promise<BankDetails | null> {
  requireCap(scope, "affiliate.read");
  const id = ident.parse(affiliateId);
  const reveal = can(scope, "affiliate.payments.manage");
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const [r] = (await tx.execute(sql`select * from public.affiliate_payee_account(${id}::bigint, ${reveal})`)) as unknown as Row[];
    if (!r) return null;
    if (r.r_revealed) await audit(tx, scope, "affiliate.bank_details.reveal", id, `affiliate=${id}`, "full", "affiliate");
    return { bankCode: String(r.r_bank_code), account: String(r.r_account), holderName: String(r.r_holder_name), revealed: Boolean(r.r_revealed), changedAt: date(r.r_changed_at) };
  });
}
