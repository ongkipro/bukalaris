import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { releasePayableCommissions } from "../src/affiliate/jobs.ts";
import { applyToStore, listOwnCommissions, listOwnMemberships, reviewMembership } from "../src/affiliate/membership.ts";
import { COMMISSION_CSV_COLUMNS, COMMISSION_LEDGER_PAGE, ownCommissionCsv, ownCommissionLedger, sumCommissions } from "../src/affiliate/ledger.ts";
import {
  ownAffiliateOverview,
  ownAffiliateStatement,
  ownBankDetails,
  payeeBankDetails,
  recordAffiliateCorrection,
  recordAffiliatePayment,
  respondToAffiliatePayment,
  reverseAffiliatePayment,
  sellerAffiliateStatement,
  setOwnBankDetails,
} from "../src/affiliate/payments.ts";
import { affiliateCommission, affiliateMembership } from "../src/affiliate/schema-affiliate.ts";
import { saveAffiliatePolicy } from "../src/affiliate/seller.ts";
import { AFFILIATE_ARREARS_DAYS_DEFAULT } from "../src/affiliate/settings.ts";
import { currentAffiliateTerms } from "../src/affiliate/terms.ts";
import { createDb } from "../src/client.ts";
import { localRoleUrl } from "../src/local-roles.ts";
import { freezeAffiliateProgramme, listAffiliateArrears, setAffiliateArrearsDays, unfreezeAffiliateProgramme } from "../src/ops/affiliate-arrears.ts";
import { consoleDashboard } from "../src/ops/console.ts";
import { withStore } from "../src/platform/tenant.ts";
import { auditLog, mailOutbox, membership, order } from "../src/schema.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { deliver } from "./deliver.ts";
import { admin, db, makeOperator, makeStore, makeUser, platform, seller as sellerScope } from "./helpers.ts";
import { billingTestSetup } from "./t50-fixtures.ts";
import { sessionOf } from "./t37-fixtures.ts";
import { attributionOf, buy, code, errCode, makeAffiliate, member, openStore, optIn, resetFixtures, type A, type S } from "./t52-fixtures.ts";

// T-109 (ADR-0015 decisions 4 to 9; C-A2, C-A5, C-A7, C-A8; D-39) against real PostgreSQL under the real roles: payment records and their immutability,
// the sum rule, single coverage under concurrency, corrections, the affiliate's answer, one statement for both sides, arrears, the frozen programme, the
// terms and notice versions, and the affiliate's bank details. The mutation checks of docs/tracks/t109-affiliate-payments.md name the tests that fail.
billingTestSetup();
beforeEach(resetFixtures);

const owner = createDb(localRoleUrl(process.env.TEST_DATABASE_URL!, "bukalaris_owner"));
const COMMISSION = 10_000; // 10 % of the 100.000 product
const transfer = { method: "bank_transfer" as const, payerBankCode: "BCA", payerAccountName: "Pemilik Toko", payeeBankCode: "BRI", payeeAccountNumber: "0012345678901", bankReference: "TRX-20261125-0001" };
const pgCode = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.cause?.code ?? e.code ?? String(e));

/** An open store at 10 % with its product opted in, an affiliate with an active membership and the code CODE<n>. */
async function world(slug = "toko-a", codeText = "HEMAT10") {
  const s = await makeStore(slug, { price: 100_000, stock: 200 });
  await openStore(s, 1_000);
  await optIn(s);
  const a = await makeAffiliate();
  await code(a, codeText);
  await member(a, s);
  return { s, a, codeText };
}
const commissionOf = async (orderId: number) => (await admin.select().from(affiliateCommission).where(eq(affiliateCommission.orderId, orderId)))[0]!;
const statusOf = async (id: number) => (await admin.select({ s: affiliateCommission.status }).from(affiliateCommission).where(eq(affiliateCommission.id, id)))[0]!.s;

/** A delivered order with the affiliate's code, its obligation back-dated so it has been payable for `ageDays`, released by the real job. Returns the commission id. */
async function payable(s: S, codeText: string, ageDays = 1): Promise<number> {
  const { orderId } = await buy(s, { code: codeText });
  await transitionOrder(s.owner, orderId, "confirm");
  await transitionOrder(s.owner, orderId, "process");
  await transitionOrder(s.owner, orderId, "ship", { trackingNumber: `T109-${orderId}` });
  await deliver(s.storeId, orderId);
  await admin.transaction(async (tx) => {
    await tx.execute(sql`alter table affiliate_commission disable trigger affiliate_commission_guard`);
    await tx.execute(sql`update affiliate_commission set payable_at = now() - make_interval(days => ${ageDays}), delivered_at = now() - make_interval(days => ${ageDays} + hold_days) where order_id = ${orderId}`);
    await tx.execute(sql`alter table affiliate_commission enable trigger affiliate_commission_guard`);
  });
  await releasePayableCommissions(platform);
  const c = await commissionOf(orderId);
  expect(c.status).toBe("payable");
  return c.id;
}
const pay = (s: S, a: A, commissionIds: number[], amountIdr = commissionIds.length * COMMISSION) =>
  recordAffiliatePayment(s.owner, { affiliateId: a.affiliateId, commissionIds, amountIdr, ...transfer, transferredAt: new Date(Date.now() - 60_000) });

describe("T-109 payment records: the sum, coverage, immutability and reversal", () => {
  it("T-182 (C61): a recorded payment mails the affiliate once, with the amount and no bank data; a payment refused at COMMIT and a reversal mail nobody", async () => {
    const { s, a, codeText } = await world();
    const c = await payable(s, codeText);
    const mails = () => admin.select({ to: mailOutbox.toEmail, subject: mailOutbox.subject, text: mailOutbox.textBody }).from(mailOutbox).where(sql`${mailOutbox.eventKey} like 'affiliate-payment:%'`);
    expect(await errCode(pay(s, a, [c], COMMISSION + 1))).toBe("amount_mismatch");
    expect(await mails()).toEqual([]);
    const { paymentId } = await pay(s, a, [c]);
    await reverseAffiliatePayment(s.owner, { paymentId, reason: "salah nominal" });
    const [m, ...more] = await mails();
    expect(more).toEqual([]);
    const [u] = (await admin.execute(sql`select email from "user" where id = ${a.userId}`)) as unknown as { email: string }[];
    expect(m!.to).toBe(u!.email);
    expect(m!.text).toMatch(/komisi Rp\s10\.000\./);
    expect(m!.text).not.toContain(transfer.payeeAccountNumber);
    expect(m!.text).not.toContain(transfer.bankReference);
  });

  it("sum mismatch refused: a payment whose amount is not the sum of its covered commissions and corrections is refused at COMMIT (service and raw insert), and nothing changes", async () => {
    const { s, a, codeText } = await world();
    const c1 = await payable(s, codeText);
    const c2 = await payable(s, codeText);
    expect(await errCode(pay(s, a, [c1, c2], 2 * COMMISSION - 1))).toBe("amount_mismatch");
    expect(await errCode(pay(s, a, [c1, c2], 2 * COMMISSION + 1))).toBe("amount_mismatch");
    expect([await statusOf(c1), await statusOf(c2)]).toEqual(["payable", "payable"]);
    // the raw rule, as the app role writes it: no item at all, and an item for less than the payment
    const raw = (items: boolean) =>
      pgCode(
        withStore(db, s.storeId, async (tx) => {
          const [p] = (await tx.execute(sql`insert into affiliate_payment (store_id, affiliate_id, amount_idr, method, payer_bank_code, payer_account_name, payee_bank_code, payee_account_number, bank_reference, transferred_at, recorded_by)
            values (${s.storeId}, ${a.affiliateId}, ${COMMISSION + 5}, 'bank_transfer', 'BCA', 'Pemilik', 'BRI', '0012345678901', 'TRX-RAW', now() - interval '1 minute', ${s.ownerId}) returning id`)) as unknown as { id: string }[];
          if (items) await tx.execute(sql`insert into affiliate_payment_item (store_id, payment_id, commission_id, amount_idr) values (${s.storeId}, ${p!.id}, ${c1}, ${COMMISSION})`);
        }),
      );
    expect(await raw(false)).toBe("BKAP1");
    expect(await raw(true)).toBe("BKAP1");
    expect(await statusOf(c1)).toBe("payable");
    // an item that claims a different amount than the obligation is refused at once
    expect(
      await pgCode(
        withStore(db, s.storeId, async (tx) => {
          const [p] = (await tx.execute(sql`insert into affiliate_payment (store_id, affiliate_id, amount_idr, method, payer_bank_code, payer_account_name, payee_bank_code, payee_account_number, bank_reference, transferred_at, recorded_by)
            values (${s.storeId}, ${a.affiliateId}, 5000, 'bank_transfer', 'BCA', 'Pemilik', 'BRI', '0012345678901', 'TRX-RAW', now() - interval '1 minute', ${s.ownerId}) returning id`)) as unknown as { id: string }[];
          await tx.execute(sql`insert into affiliate_payment_item (store_id, payment_id, commission_id, amount_idr) values (${s.storeId}, ${p!.id}, ${c1}, 5000)`);
        }),
      ),
    ).toBe("23514");
    const { paymentId } = await pay(s, a, [c1, c2]);
    expect([await statusOf(c1), await statusOf(c2)]).toEqual(["paid", "paid"]);
    const [row] = await admin.select().from(affiliateCommission).where(eq(affiliateCommission.id, c1));
    expect(row!.paymentId).toBe(paymentId);
  });

  it("an item added after the payment's check already ran is checked again (review M-1): SET CONSTRAINTS ALL IMMEDIATE, then an extra correction or commission item is refused BKAP1; an item for a payment of an earlier transaction is refused; only an owner records", async () => {
    const { s, a, codeText } = await world();
    const c1 = await payable(s, codeText);
    const c2 = await payable(s, codeText);
    const insertPayment = (tx: Parameters<Parameters<typeof withStore>[2]>[0], amount: number, by = s.ownerId) =>
      tx.execute(sql`insert into affiliate_payment (store_id, affiliate_id, amount_idr, method, payer_bank_code, payer_account_name, payee_bank_code, payee_account_number, bank_reference, transferred_at, recorded_by)
        values (${s.storeId}, ${a.affiliateId}, ${amount}, 'bank_transfer', 'BCA', 'Pemilik', 'BRI', '0012345678901', 'TRX-M1', now() - interval '1 minute', ${by}) returning id`) as unknown as Promise<{ id: string }[]>;
    // a correction item after the balanced payment was checked
    expect(
      await pgCode(
        withStore(db, s.storeId, async (tx) => {
          const [p] = await insertPayment(tx, COMMISSION);
          await tx.execute(sql`insert into affiliate_payment_item (store_id, payment_id, commission_id, amount_idr) values (${s.storeId}, ${p!.id}, ${c1}, ${COMMISSION})`);
          await tx.execute(sql`set constraints all immediate`); // the payment's check runs now and passes
          const [k] = (await tx.execute(sql`insert into affiliate_correction (store_id, affiliate_id, amount_idr, reason, created_by) values (${s.storeId}, ${a.affiliateId}, 5000, 'tambahan', ${s.ownerId}) returning id`)) as unknown as { id: string }[];
          await tx.execute(sql`insert into affiliate_payment_item (store_id, payment_id, correction_id, amount_idr) values (${s.storeId}, ${p!.id}, ${k!.id}, 5000)`);
        }),
      ),
    ).toBe("BKAP1");
    // a commission item after the balanced payment was checked (it would flip a second commission to paid)
    expect(
      await pgCode(
        withStore(db, s.storeId, async (tx) => {
          const [p] = await insertPayment(tx, COMMISSION);
          await tx.execute(sql`insert into affiliate_payment_item (store_id, payment_id, commission_id, amount_idr) values (${s.storeId}, ${p!.id}, ${c1}, ${COMMISSION})`);
          await tx.execute(sql`set constraints all immediate`);
          await tx.execute(sql`insert into affiliate_payment_item (store_id, payment_id, commission_id, amount_idr) values (${s.storeId}, ${p!.id}, ${c2}, ${COMMISSION})`);
        }),
      ),
    ).toBe("BKAP1");
    expect([await statusOf(c1), await statusOf(c2)]).toEqual(["payable", "payable"]);
    // an item for a payment recorded in an earlier transaction
    const { paymentId } = await pay(s, a, [c1]);
    expect(await pgCode(withStore(db, s.storeId, (tx) => tx.execute(sql`insert into affiliate_payment_item (store_id, payment_id, commission_id, amount_idr) values (${s.storeId}, ${paymentId}, ${c2}, ${COMMISSION})`)))).toBe("23514");
    expect(await statusOf(c2)).toBe("payable");
    // the recorder of a payment and of a correction must be an owner of the store
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    expect(await pgCode(withStore(db, s.storeId, (tx) => insertPayment(tx, COMMISSION, staffId)))).toBe("42501");
    expect(await pgCode(withStore(db, s.storeId, (tx) => tx.execute(sql`insert into affiliate_correction (store_id, affiliate_id, amount_idr, reason, created_by) values (${s.storeId}, ${a.affiliateId}, -1, 'x', ${staffId})`)))).toBe("42501");
  });

  it("recording a payment is allowed while the subscription is read-only (D-39 B: a duty to the affiliate); other affiliate writes are not", async () => {
    const { s, a, codeText } = await world();
    const c = await payable(s, codeText);
    const readOnly = { ...s.owner, billing: { ...s.owner.billing, state: "past_due" as const, writable: false } };
    expect(await errCode(saveAffiliatePolicy(readOnly, { participation: "closed", defaultRateBps: 1_000 }))).toBe("billing_read_only");
    await recordAffiliatePayment(readOnly, { affiliateId: a.affiliateId, commissionIds: [c], amountIdr: COMMISSION, ...transfer, transferredAt: new Date(Date.now() - 60_000) });
    expect(await statusOf(c)).toBe("paid");
  });

  it("double coverage of one commission refused under real concurrency: a second payment in another connection waits for the first's uncommitted coverage, then is refused once it commits; of six racing payments exactly one wins", async () => {
    const { s, a, codeText } = await world();
    const c = await payable(s, codeText);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let inserted!: () => void;
    const holding = new Promise<void>((r) => (inserted = r));
    const first = withStore(db, s.storeId, async (tx) => {
      const [p] = (await tx.execute(sql`insert into affiliate_payment (store_id, affiliate_id, amount_idr, method, payer_bank_code, payer_account_name, payee_bank_code, payee_account_number, bank_reference, transferred_at, recorded_by)
        values (${s.storeId}, ${a.affiliateId}, ${COMMISSION}, 'bank_transfer', 'BCA', 'Pemilik', 'BRI', '0012345678901', 'TRX-FIRST', now() - interval '1 minute', ${s.ownerId}) returning id`)) as unknown as { id: string }[];
      await tx.execute(sql`insert into affiliate_payment_item (store_id, payment_id, commission_id, amount_idr) values (${s.storeId}, ${p!.id}, ${c}, ${COMMISSION})`);
      inserted();
      await gate; // hold the transaction open: the obligation is `paid` but not committed
    });
    await holding;
    const second = errCode(pay(s, a, [c]));
    // the second connection is really waiting on a lock held by the first
    let waiting = 0;
    for (let i = 0; i < 100 && waiting === 0; i++) {
      waiting = Number(((await admin.execute(sql`select count(*)::int as n from pg_locks where not granted`)) as unknown as { n: number }[])[0]!.n);
      if (waiting === 0) await new Promise((r) => setTimeout(r, 20));
    }
    expect(waiting).toBeGreaterThan(0);
    release();
    await first;
    expect(await second).toBe("not_payable");
    expect(await statusOf(c)).toBe("paid");
    // sequentially, a paid commission is never covered again
    expect(await errCode(pay(s, a, [c]))).toBe("not_payable");
    // a race of six payments for one fresh commission: exactly one is recorded
    const d = await payable(s, codeText);
    const outcomes = await Promise.all(Array.from({ length: 6 }, () => errCode(pay(s, a, [d]))));
    expect(outcomes.filter((o) => o === "ok")).toHaveLength(1);
    expect(outcomes.filter((o) => o !== "ok").every((o) => o === "not_payable" || o === "open_correction")).toBe(true);
    expect(Number(((await admin.execute(sql`select count(*)::int as n from affiliate_payment_item where commission_id = ${d}`)) as unknown as { n: number }[])[0]!.n)).toBe(1);
  });

  it("edit and delete refused for every role: payment, item, answer and correction (app, platform, owner and superuser), and the platform cannot move an obligation to paid by hand", async () => {
    const { s, a, codeText } = await world();
    const c = await payable(s, codeText);
    await recordAffiliateCorrection(s.owner, { affiliateId: a.affiliateId, amountIdr: -2_000, reason: "Retur setelah dapat dibayar" });
    const { paymentId } = await pay(s, a, [c], COMMISSION - 2_000);
    await respondToAffiliatePayment(db, a.affiliateId, { paymentId, outcome: "confirmed" });
    const statements = [
      ["affiliate_payment", sql`update affiliate_payment set amount_idr = 1 where id = ${paymentId}`, sql`delete from affiliate_payment where id = ${paymentId}`],
      ["affiliate_payment_item", sql`update affiliate_payment_item set amount_idr = 1 where payment_id = ${paymentId}`, sql`delete from affiliate_payment_item where payment_id = ${paymentId}`],
      ["affiliate_payment_response", sql`update affiliate_payment_response set outcome = 'disputed', reason = 'ubah' where payment_id = ${paymentId}`, sql`delete from affiliate_payment_response where payment_id = ${paymentId}`],
      ["affiliate_correction", sql`update affiliate_correction set amount_idr = -1 where store_id = ${s.storeId}`, sql`delete from affiliate_correction where store_id = ${s.storeId}`],
    ] as const;
    for (const [table, update, del] of statements) {
      for (const q of [update, del]) {
        expect(await pgCode(withStore(db, s.storeId, (tx) => tx.execute(q))), `app ${table}`).toBe("42501");
        expect(await pgCode(platform.execute(q)), `platform ${table}`).toBe("42501");
        expect(await pgCode(owner.execute(q)), `owner ${table}`).toBe("42501");
        expect(await pgCode(admin.execute(q)), `superuser ${table}`).toBe("42501");
      }
    }
    const fresh = await payable(s, codeText);
    expect(await pgCode(platform.execute(sql`update affiliate_commission set status = 'paid', payment_id = ${paymentId} where id = ${fresh}`))).toBe("23514");
    expect(await pgCode(admin.execute(sql`update affiliate_commission set payment_id = null where id = ${c}`))).toBe("23514");
    expect(await statusOf(c)).toBe("confirmed");
  });

  it("a reversal is a new record: the commissions are payable again and the corrections open again, the next payment covers them; a confirmed payment is not reversed; a reversal is refused twice", async () => {
    const { s, a, codeText } = await world();
    const c1 = await payable(s, codeText);
    const c2 = await payable(s, codeText);
    const { correctionId } = await recordAffiliateCorrection(s.owner, { affiliateId: a.affiliateId, amountIdr: -1_500, reason: "Retur pesanan" });
    expect(await errCode(pay(s, a, [c1], COMMISSION))).toBe("amount_mismatch"); // the open correction applies to this payment
    const { paymentId } = await pay(s, a, [c1], COMMISSION - 1_500);
    await respondToAffiliatePayment(db, a.affiliateId, { paymentId, outcome: "disputed", reason: "Belum masuk rekening" });
    expect(await statusOf(c1)).toBe("disputed");
    const { reversalId } = await reverseAffiliatePayment(s.owner, { paymentId, reason: "Salah rekening tujuan" });
    expect(await statusOf(c1)).toBe("payable");
    expect(await errCode(reverseAffiliatePayment(s.owner, { paymentId, reason: "lagi" }))).toBe("already_reversed");
    const st = await sellerAffiliateStatement(s.owner);
    expect(st.corrections.find((k) => k.correctionId === correctionId)!.paymentId).toBeNull();
    expect(st.payments.find((p) => p.paymentId === paymentId)).toMatchObject({ reversedBy: reversalId, response: { outcome: "disputed" } });
    expect(st.payments.find((p) => p.paymentId === reversalId)).toMatchObject({ kind: "reversal", amountIdr: -(COMMISSION - 1_500), payeeAccountMasked: null });
    expect(await errCode(respondToAffiliatePayment(db, a.affiliateId, { paymentId, outcome: "confirmed" }))).toBe("not_answerable"); // reversed: nothing left to answer
    const second = await pay(s, a, [c1, c2], 2 * COMMISSION - 1_500);
    await respondToAffiliatePayment(db, a.affiliateId, { paymentId: second.paymentId, outcome: "confirmed" });
    expect([await statusOf(c1), await statusOf(c2)]).toEqual(["confirmed", "confirmed"]);
    expect(await errCode(reverseAffiliatePayment(s.owner, { paymentId: second.paymentId, reason: "coba" }))).toBe("confirmed");
    // every record is audited
    expect((await admin.select().from(auditLog).where(eq(auditLog.action, "affiliate.payment.record"))).length).toBe(2);
  });

  it("the affiliate confirms or disputes per payment, once, only its own and with a reason for a dispute; a future transfer time and a non-member payee are refused", async () => {
    const { s, a, codeText } = await world();
    const b = await makeAffiliate();
    const c = await payable(s, codeText);
    const { paymentId } = await pay(s, a, [c]);
    expect(await errCode(respondToAffiliatePayment(db, b.affiliateId, { paymentId, outcome: "confirmed" }))).toBe("not_found");
    expect(await errCode(respondToAffiliatePayment(db, a.affiliateId, { paymentId, outcome: "disputed" }))).not.toBe("ok");
    await respondToAffiliatePayment(db, a.affiliateId, { paymentId, outcome: "confirmed" });
    expect(await statusOf(c)).toBe("confirmed");
    expect(await errCode(respondToAffiliatePayment(db, a.affiliateId, { paymentId, outcome: "disputed", reason: "Berubah pikiran" }))).toBe("already_answered");
    const d = await payable(s, codeText);
    expect(await errCode(recordAffiliatePayment(s.owner, { affiliateId: a.affiliateId, commissionIds: [d], amountIdr: COMMISSION, ...transfer, transferredAt: new Date(Date.now() + 3_600_000) }))).toBe("refused");
    expect(await errCode(recordAffiliatePayment(s.owner, { affiliateId: b.affiliateId, commissionIds: [d], amountIdr: COMMISSION, ...transfer, transferredAt: new Date() }))).toBe("refused");
    // staff read the statement but never record
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    const staff = await sellerScope(staffId, s.storeId);
    expect(await errCode(recordAffiliatePayment(staff, { affiliateId: a.affiliateId, commissionIds: [d], amountIdr: COMMISSION, ...transfer, transferredAt: new Date() }))).toBe("forbidden");
    expect((await sellerAffiliateStatement(staff)).summary).toHaveLength(1);
  });
});

describe("T-109 the shared statement, arrears and privacy", () => {
  it("seller and affiliate statements equal for the same data: summary, lines, payments and corrections of the pair are the same rows from the same functions", async () => {
    const { s, a, codeText } = await world();
    const other = await world("toko-b", "LAINB22");
    const c1 = await payable(s, codeText, 20); // in arrears
    const c2 = await payable(s, codeText, 2);
    const c3 = await payable(s, codeText, 1);
    await buy(s, { code: codeText }); // pending
    const cancelled = await buy(s, { code: codeText });
    await transitionOrder(s.owner, cancelled.orderId, "confirm");
    await transitionOrder(s.owner, cancelled.orderId, "cancel", { reason: "Pembeli batal" });
    expect((await commissionOf(cancelled.orderId)).status).toBe("void");
    await recordAffiliateCorrection(s.owner, { affiliateId: a.affiliateId, amountIdr: 500, reason: "Kurang bayar bulan lalu" });
    const { paymentId } = await pay(s, a, [c2], COMMISSION + 500);
    await respondToAffiliatePayment(db, a.affiliateId, { paymentId, outcome: "disputed", reason: "Kurang Rp 500" });
    await recordAffiliateCorrection(s.owner, { affiliateId: a.affiliateId, amountIdr: -700, reason: "Retur" });
    await payable(other.s, other.codeText); // another store and affiliate: in neither statement of the pair
    const mine = await sellerAffiliateStatement(s.owner);
    const theirs = await ownAffiliateStatement(db, a.affiliateId);
    const strip = <T extends { oldestPayableAgeDays: number | null }>(r: T) => ({ ...r, oldestPayableAgeDays: null });
    expect(mine.summary.map(strip)).toEqual(theirs.summary.map(strip));
    expect(mine.lines).toEqual(theirs.lines);
    expect(mine.payments).toEqual(theirs.payments);
    expect(mine.corrections).toEqual(theirs.corrections);
    expect(theirs.summary).toHaveLength(1);
    expect(theirs.summary[0]).toMatchObject({
      storeId: s.storeId,
      pending: { count: 1, idr: COMMISSION },
      payable: { count: 2, idr: 2 * COMMISSION },
      paid: { count: 0, idr: 0 },
      disputed: { count: 1, idr: COMMISSION },
      overdue: { count: 1, idr: COMMISSION },
      netOwedIdr: 2 * COMMISSION - 700,
      inArrears: true,
      arrearsDays: AFFILIATE_ARREARS_DAYS_DEFAULT,
      openCorrectionsIdr: -700,
      frozen: false,
      oldestPayableAgeDays: 20,
    });
    // Every part of the path is the sum of the rows its link lists, and the cancelled one is in none of them.
    for (const part of ["pending", "payable", "paid", "confirmed", "disputed"] as const) {
      const own = mine.lines.filter((l) => l.status === part);
      expect([part, mine.summary[0]![part]]).toEqual([part, { count: own.length, idr: own.reduce((n, l) => n + l.commissionIdr, 0) }]);
    }
    expect(mine.lines.filter((l) => l.status === "void")).toHaveLength(1);
    expect(theirs.lines.find((l) => l.commissionId === c1)!.overdue).toBe(true);
    expect(theirs.lines.find((l) => l.commissionId === c3)!.overdue).toBe(false);
    expect(theirs.payments[0]!.payeeAccountMasked).toBe("••••8901");
    // no context, or both contexts at once, answer nothing
    expect(await admin.execute(sql`select * from affiliate_statement()`)).toHaveLength(0);
    const both = await admin.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.store_id', ${String(s.storeId)}, true), set_config('app.affiliate_id', ${String(a.affiliateId)}, true)`);
      return tx.execute(sql`select * from affiliate_statement_lines()`);
    });
    expect(both).toHaveLength(0);
  });

  it("arrears exactly at the boundary: payable for exactly affiliate_arrears_days is not in arrears, one microsecond longer is; the console queue follows the Owner-configured days", async () => {
    const { s, a, codeText } = await world();
    const atBoundary = await payable(s, codeText);
    const beyond = await payable(s, codeText);
    await admin.transaction(async (tx) => {
      await tx.execute(sql`alter table affiliate_commission disable trigger affiliate_commission_guard`);
      await tx.execute(sql`update affiliate_commission set payable_at = now() - make_interval(days => ${AFFILIATE_ARREARS_DAYS_DEFAULT}), delivered_at = now() - make_interval(days => ${AFFILIATE_ARREARS_DAYS_DEFAULT} + hold_days) where id = ${atBoundary}`);
      await tx.execute(sql`update affiliate_commission set payable_at = now() - make_interval(days => ${AFFILIATE_ARREARS_DAYS_DEFAULT}) - interval '1 microsecond', delivered_at = now() - make_interval(days => ${AFFILIATE_ARREARS_DAYS_DEFAULT} + hold_days) - interval '1 microsecond' where id = ${beyond}`);
      await tx.execute(sql`alter table affiliate_commission enable trigger affiliate_commission_guard`);
      await tx.execute(sql`select set_config('app.store_id', ${String(s.storeId)}, true)`);
      const lines = (await tx.execute(sql`select r_commission_id::int as id, r_overdue as late from affiliate_statement_lines()`)) as unknown as { id: number; late: boolean }[];
      expect(Object.fromEntries(lines.map((l) => [l.id, l.late]))).toEqual({ [atBoundary]: false, [beyond]: true });
      const [sum] = (await tx.execute(sql`select r_overdue_count::int as n, r_overdue_idr::int as idr, r_in_arrears as late from affiliate_statement()`)) as unknown as { n: number; idr: number; late: boolean }[];
      expect(sum).toEqual({ n: 1, idr: COMMISSION, late: true });
    });
    const op = await makeOperator(["affiliate.arrears.read", "affiliate.policy.manage"]);
    expect((await listAffiliateArrears(op)).map((r) => [r.storeId, r.overdueCount, r.overdueIdr, r.payableIdr, r.openCorrectionsIdr, r.netOwedIdr])).toEqual([[s.storeId, 2, 2 * COMMISSION, 2 * COMMISSION, 0, 2 * COMMISSION]]);
    const home = await makeOperator(["dashboard.read", "affiliate.arrears.read"]);
    expect((await consoleDashboard(home)).arrears).toMatchObject({ state: "ok", data: { count: 1 } }); // T-205: the Owner home tile
    await setAffiliateArrearsDays(op, { days: 30, reason: "Uji batas tunggakan" });
    expect(await listAffiliateArrears(op)).toEqual([]);
    expect((await ownAffiliateStatement(db, a.affiliateId)).summary[0]).toMatchObject({ overdue: { count: 0 }, inArrears: false, arrearsDays: 30 });
    await setAffiliateArrearsDays(op, { days: AFFILIATE_ARREARS_DAYS_DEFAULT, reason: "Kembali ke bawaan" });
    expect(await errCode(setAffiliateArrearsDays(op, { days: 0, reason: "tidak sah" }))).not.toBe("ok");
    const plain = await makeOperator(["tenants.read"]);
    expect(await errCode(listAffiliateArrears(plain))).toBe("forbidden");
    expect(await errCode(setAffiliateArrearsDays(plain, { days: 10, reason: "tanpa izin" }))).toBe("forbidden");
    expect((await admin.select().from(auditLog).where(eq(auditLog.action, "affiliate.policy.arrears_days"))).length).toBe(2);
  });

  it("arrears are net (D-39 A): 30.000 payable and overdue against a -50.000 open correction is no arrears; a positive net is in arrears only beyond the boundary; the queue shows corrections and net beside the gross", async () => {
    const { s, a, codeText } = await world();
    const op = await makeOperator(["affiliate.arrears.read"]);
    const owed = [await payable(s, codeText, 20), await payable(s, codeText, 20), await payable(s, codeText, 20)];
    await recordAffiliateCorrection(s.owner, { affiliateId: a.affiliateId, amountIdr: -50_000, reason: "Retur tiga pesanan setelah dapat dibayar" });
    expect((await sellerAffiliateStatement(s.owner)).summary[0]).toMatchObject({ overdue: { count: 3, idr: 3 * COMMISSION }, openCorrectionsIdr: -50_000, netOwedIdr: -20_000, inArrears: false });
    expect(await listAffiliateArrears(op)).toEqual([]);
    // a second store whose net is positive (3 x 10.000 - 25.000 = 5.000): in arrears only once the oldest payable is strictly older than the setting
    const b = await world("toko-b", "KODEBBB2");
    const ids = [await payable(b.s, b.codeText, 1), await payable(b.s, b.codeText, 1), await payable(b.s, b.codeText, 1)];
    await recordAffiliateCorrection(b.s.owner, { affiliateId: b.a.affiliateId, amountIdr: -25_000, reason: "Retur dua pesanan setelah dapat dibayar" });
    await admin.transaction(async (tx) => {
      const at = async (extra: string) => {
        await tx.execute(sql`alter table affiliate_commission disable trigger affiliate_commission_guard`);
        await tx.execute(sql`update affiliate_commission set payable_at = now() - make_interval(days => ${AFFILIATE_ARREARS_DAYS_DEFAULT}) - ${extra}::interval, delivered_at = now() - make_interval(days => ${AFFILIATE_ARREARS_DAYS_DEFAULT} + hold_days) - ${extra}::interval where id = ${ids[0]!}`);
        await tx.execute(sql`alter table affiliate_commission enable trigger affiliate_commission_guard`);
        await tx.execute(sql`select set_config('app.store_id', ${String(b.s.storeId)}, true)`);
        return ((await tx.execute(sql`select r_net_owed_idr::int as net, r_in_arrears as late from affiliate_statement()`)) as unknown as { net: number; late: boolean }[])[0];
      };
      expect(await at("0")).toEqual({ net: 5_000, late: false });
      expect(await at("1 microsecond")).toEqual({ net: 5_000, late: true });
    });
    const queue = await listAffiliateArrears(op);
    expect(queue.map((r) => [r.storeId, r.overdueCount, r.overdueIdr, r.payableIdr, r.openCorrectionsIdr, r.netOwedIdr])).toEqual([[b.s.storeId, 1, COMMISSION, 3 * COMMISSION, -25_000, 5_000]]);
    expect(owed).toHaveLength(3);
  });

  it("no buyer contact data or order number in any affiliate projection: statement, own commissions and own memberships serialised and scanned", async () => {
    const { s, a, codeText } = await world();
    const c = await payable(s, codeText);
    const { paymentId } = await pay(s, a, [c]);
    await respondToAffiliatePayment(db, a.affiliateId, { paymentId, outcome: "confirmed" });
    await payable(s, codeText);
    await buy(s, { code: codeText });
    await recordAffiliateCorrection(s.owner, { affiliateId: a.affiliateId, amountIdr: -1_000, reason: "Retur", commissionId: c });
    const orders = await admin.select().from(order).where(eq(order.storeId, s.storeId));
    expect(orders.length).toBe(3);
    const projections = JSON.stringify([await ownAffiliateStatement(db, a.affiliateId), await listOwnCommissions(db, a.affiliateId), await listOwnMemberships(db, a.affiliateId)]);
    expect(projections).not.toMatch(/order/i);
    for (const o of orders) {
      for (const secret of [o.buyerName, o.buyerPhone, o.buyerPhone.replace(/^0/, "62"), o.shippingAddress, o.buyerEmail, o.trackingNumber, o.idempotencyKey]) {
        if (secret) expect(projections, String(secret)).not.toContain(secret);
      }
    }
    expect(projections).not.toContain(transfer.payeeAccountNumber); // the receiving account is masked for both sides
  });

  it("store A cannot read or record B's payments; affiliate A cannot read B's statement or answer B's payment", async () => {
    const A1 = await world("toko-a", "KODEAAA1");
    const B1 = await world("toko-b", "KODEBBB1");
    const cB = await payable(B1.s, B1.codeText);
    const pB = await pay(B1.s, B1.a, [cB]);
    const cA = await payable(A1.s, A1.codeText);
    await pay(A1.s, A1.a, [cA]);
    // store A: B's commission is unknown, B's affiliate is no member, B's rows are invisible and unwritable
    expect(await errCode(recordAffiliatePayment(A1.s.owner, { affiliateId: B1.a.affiliateId, commissionIds: [cB], amountIdr: COMMISSION, ...transfer, transferredAt: new Date() }))).toBe("refused");
    expect(await errCode(recordAffiliateCorrection(A1.s.owner, { affiliateId: B1.a.affiliateId, amountIdr: -1, reason: "x" }))).toBe("refused");
    expect(await errCode(reverseAffiliatePayment(A1.s.owner, { paymentId: pB.paymentId, reason: "bukan milik" }))).toBe("not_found");
    const seen = await withStore(db, A1.s.storeId, async (tx) => ({
      payments: await tx.execute(sql`select id from affiliate_payment where store_id = ${B1.s.storeId}`),
      items: await tx.execute(sql`select id from affiliate_payment_item where store_id = ${B1.s.storeId}`),
    }));
    expect(seen).toEqual({ payments: [], items: [] });
    expect(
      await pgCode(
        withStore(db, A1.s.storeId, (tx) =>
          tx.execute(sql`insert into affiliate_payment (store_id, affiliate_id, amount_idr, method, payer_bank_code, payer_account_name, payee_bank_code, payee_account_number, bank_reference, transferred_at, recorded_by)
            values (${B1.s.storeId}, ${B1.a.affiliateId}, 1, 'bank_transfer', 'BCA', 'Pemilik', 'BRI', '0012345678901', 'TRX-X', now(), 'x')`),
        ),
      ),
    ).toBe("42501");
    const sa = await sellerAffiliateStatement(A1.s.owner);
    expect(new Set([...sa.summary.map((r) => r.storeId), ...sa.lines.map((r) => r.storeId), ...sa.payments.map((r) => r.storeId)])).toEqual(new Set([A1.s.storeId]));
    // affiliate A
    const oa = await ownAffiliateStatement(db, A1.a.affiliateId);
    expect(new Set([...oa.summary.map((r) => r.affiliateId), ...oa.lines.map((r) => r.affiliateId), ...oa.payments.map((r) => r.affiliateId)])).toEqual(new Set([A1.a.affiliateId]));
    expect(await errCode(respondToAffiliatePayment(db, A1.a.affiliateId, { paymentId: pB.paymentId, outcome: "disputed", reason: "bukan saya" }))).toBe("not_found");
    expect(await statusOf(cB)).toBe("paid");
  });
});

describe("the affiliate's commission ledger (AF-12, HTTP-43, D-91)", () => {
  const labels = { pending: "Menunggu", payable: "Siap dibayar", paid: "Sudah dicatat bayar", confirmed: "Dikonfirmasi", disputed: "Disengketakan", void: "Batal" };
  const cells = (csv: string) => csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((line) => line.slice(1, -1).split('","'));
  const recordedAt = (id: number, at: string) =>
    admin.transaction(async (tx) => {
      await tx.execute(sql`alter table affiliate_commission disable trigger affiliate_commission_guard`);
      await tx.execute(sql`update affiliate_commission set created_at = ${at}::timestamptz where id = ${id}`);
      await tx.execute(sql`alter table affiliate_commission enable trigger affiliate_commission_guard`);
    });

  it("status, store and month narrow rows, counts and the CSV alike; a month is a WIB month; the overview is the statement without its lines", async () => {
    const { s, a, codeText } = await world();
    const b = await makeStore("toko-b", { price: 100_000, stock: 200 });
    await openStore(b, 1_000);
    await optIn(b);
    await member(a, b);
    await admin.execute(sql`update store set name = '=HYPERLINK("x")' where id = ${b.storeId}`);
    const paidId = await payable(s, codeText);
    const { paymentId } = await pay(s, a, [paidId]);
    const novEdge = await payable(s, codeText);
    const decEdge = await payable(s, codeText);
    const other = await payable(b, codeText);
    await buy(s, { code: codeText });
    await recordedAt(novEdge, "2026-11-30T16:59:59Z"); // 23.59 WIB on 30 November
    await recordedAt(decEdge, "2026-11-30T17:00:00Z"); // midnight WIB, 1 December

    const all = await ownCommissionLedger(db, a.affiliateId);
    expect(all.rows.map((r) => r.commissionId)).toEqual([...all.rows.map((r) => r.commissionId)].sort((x, y) => y - x));
    expect(all.rows).toHaveLength(5);
    expect(all.older).toBeNull();
    expect(sumCommissions(all.figures)).toEqual({ count: 5, idr: 5 * COMMISSION });
    expect(all.rows.find((r) => r.commissionId === paidId)).toMatchObject({ status: "paid", paymentId, storeId: s.storeId });

    const ids = async (f: Parameters<typeof ownCommissionLedger>[2]) => (await ownCommissionLedger(db, a.affiliateId, f)).rows.map((r) => r.commissionId);
    expect(await ids({ month: "2026-11" })).toEqual([novEdge]);
    expect(await ids({ month: "2026-12", storeId: s.storeId, status: "payable" })).toContain(decEdge);
    expect(await ids({ month: "2026-12" })).not.toContain(novEdge);
    expect(await ids({ storeId: b.storeId })).toEqual([other]);
    for (const f of [{}, { status: "payable" }, { status: "void" }, { storeId: s.storeId }, { month: "2026-11" }, { status: "payable", storeId: b.storeId }] as const) {
      const rows = (await ownCommissionLedger(db, a.affiliateId, f)).rows;
      const total = { count: rows.length, idr: rows.reduce((n, r) => n + r.commissionIdr, 0) };
      expect(sumCommissions(all.figures, f), JSON.stringify(f)).toEqual(total);
      const [head, ...lines] = cells(await ownCommissionCsv(db, a.affiliateId, f, labels));
      expect(head).toEqual([...COMMISSION_CSV_COLUMNS]);
      expect({ count: lines.length, idr: lines.reduce((n, l) => n + Number(l[5]), 0) }, JSON.stringify(f)).toEqual(total);
    }
    const [, line] = cells(await ownCommissionCsv(db, a.affiliateId, { month: "2026-11" }, labels));
    expect(line).toEqual([String(novEdge), "Toko toko-a", "2026-11-30", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), "100000", "10000", "Siap dibayar", ""]);
    expect(await ownCommissionCsv(db, a.affiliateId, { storeId: b.storeId }, labels)).toContain(`"'=HYPERLINK(""x"")"`); // a store name cannot run as a formula
    const { summary, payments, corrections } = await ownAffiliateStatement(db, a.affiliateId);
    expect(await ownAffiliateOverview(db, a.affiliateId)).toEqual({ summary, payments, corrections });
  });

  it("another affiliate's rows stay out of rows, figures and CSV, also with its store id or a cursor; no order or buyer data", async () => {
    const A1 = await world("toko-a", "KODEAAA1");
    const B1 = await world("toko-b", "KODEBBB1");
    const cA = await payable(A1.s, A1.codeText);
    const cB = await payable(B1.s, B1.codeText);
    const mine = await ownCommissionLedger(db, A1.a.affiliateId);
    expect(mine.rows.map((r) => r.commissionId)).toEqual([cA]);
    expect(new Set(mine.figures.map((f) => f.storeId))).toEqual(new Set([A1.s.storeId]));
    expect((await ownCommissionLedger(db, A1.a.affiliateId, { storeId: B1.s.storeId })).rows).toEqual([]);
    expect((await ownCommissionLedger(db, A1.a.affiliateId, {}, { before: cB + 1 })).rows.map((r) => r.commissionId)).toEqual([cA]);
    expect(cells(await ownCommissionCsv(db, A1.a.affiliateId, { storeId: B1.s.storeId }, labels))).toHaveLength(1);
    const text = JSON.stringify(mine) + (await ownCommissionCsv(db, A1.a.affiliateId, {}, labels));
    expect(text).not.toMatch(/order/i);
    for (const o of await admin.select().from(order)) for (const secret of [o.buyerName, o.buyerPhone, o.shippingAddress]) expect(text).not.toContain(secret);
  });

  it("pages by cursor: every commission once, newest first, and the last page has none older", async () => {
    const { s, a, codeText } = await world();
    for (let i = 0; i < 5; i++) await buy(s, { code: codeText });
    expect(COMMISSION_LEDGER_PAGE).toBe(25);
    const seen: number[] = [];
    let before: number | undefined;
    for (const size of [2, 2, 1]) {
      const page = await ownCommissionLedger(db, a.affiliateId, {}, { before, limit: 2 });
      expect(page.rows).toHaveLength(size);
      expect(sumCommissions(page.figures).count).toBe(5); // counts describe the whole ledger, not the page
      seen.push(...page.rows.map((r) => r.commissionId));
      before = page.older ?? undefined;
    }
    expect(before).toBeUndefined();
    expect(new Set(seen).size).toBe(5);
    expect(seen).toEqual([...seen].sort((x, y) => y - x));
  });
});

describe("T-109 the frozen programme (decision 7, C-A8)", () => {
  it("frozen store attributes nothing and accepts no application, but existing obligations stay payable and payable obligations can be paid; unfreezing restores both; every move is audited and needs its capability", async () => {
    const { s, a, codeText } = await world();
    const pendingOrder = (await buy(s, { code: codeText })).orderId; // earned before the freeze, still pending
    const owed = await payable(s, codeText);
    const applicant = await makeAffiliate();
    const waiting = await member(applicant, s, "pending");
    const op = await makeOperator(["affiliate.programme.freeze"]);
    const plain = await makeOperator(["tenants.read"]);
    expect(await errCode(freezeAffiliateProgramme(plain, { storeId: s.storeId, reason: "Tunggakan komisi" }))).toBe("forbidden");
    await freezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Tunggakan komisi lebih dari 14 hari" });
    expect(await errCode(freezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Dua kali" }))).toBe("already_frozen");
    // nothing new: no attribution by code, no application, no approval of a waiting application
    const frozenOrder = (await buy(s, { code: codeText })).orderId;
    expect(await attributionOf(frozenOrder)).toBeUndefined();
    const late = await makeAffiliate();
    expect(await errCode(applyToStore(db, late.affiliateId, { storeId: s.storeId, noticeVersion: 1 }))).toBe("unavailable");
    expect(await errCode(reviewMembership(s.owner, { membershipId: waiting, to: "active" }))).toBe("programme_frozen");
    // the guard holds for every writer: a hand-made attribution of the frozen store is refused
    expect(await pgCode(withStore(db, s.storeId, (tx) => tx.execute(sql`select public.affiliate_record_attribution(${s.storeId}::bigint, ${frozenOrder}::bigint, ${codeText}, '{}'::text[])`)))).toBe("23514");
    // existing obligations: the pending one is delivered and released as usual, and both can be paid
    await transitionOrder(s.owner, pendingOrder, "confirm");
    await transitionOrder(s.owner, pendingOrder, "process");
    await transitionOrder(s.owner, pendingOrder, "ship", { trackingNumber: `T109-${pendingOrder}` });
    await deliver(s.storeId, pendingOrder);
    expect((await commissionOf(pendingOrder)).deliveredAt).not.toBeNull();
    const { paymentId } = await pay(s, a, [owed]);
    expect(await statusOf(owed)).toBe("paid");
    await respondToAffiliatePayment(db, a.affiliateId, { paymentId, outcome: "confirmed" });
    expect((await ownAffiliateStatement(db, a.affiliateId)).summary[0]!.frozen).toBe(true);
    expect((await sellerAffiliateStatement(s.owner)).summary.every((r) => r.frozen)).toBe(true);
    // unfreeze: attribution and approval work again
    await unfreezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Tunggakan sudah dibayar" });
    expect(await errCode(unfreezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Sekali lagi" }))).toBe("not_frozen");
    const after = (await buy(s, { code: codeText })).orderId;
    expect(await attributionOf(after)).toBeDefined();
    await reviewMembership(s.owner, { membershipId: waiting, to: "active" });
    const actions = (await admin.select({ a: auditLog.action, r: auditLog.reason, c: auditLog.actorCapability }).from(auditLog).where(sql`${auditLog.action} like 'affiliate.programme.%'`)).map((r) => [r.a, r.c]);
    expect(actions).toEqual([["affiliate.programme.freeze", "affiliate.programme.freeze"], ["affiliate.programme.unfreeze", "affiliate.programme.freeze"]]);
    // the seller cannot lift a freeze itself
    await freezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Beku lagi untuk uji" });
    expect(await pgCode(withStore(db, s.storeId, (tx) => tx.execute(sql`update affiliate_programme_freeze set lifted_at = now(), lifted_by = 'x', lift_reason = 'x' where store_id = ${s.storeId}`)))).toBe("42501");
    expect(await pgCode(platform.execute(sql`delete from affiliate_programme_freeze where store_id = ${s.storeId}`))).toBe("42501");
  });
});

describe("T-109 freeze and approval serialise (D-39 F)", () => {
  it("an approval waits for an uncommitted freeze in another connection and is then refused; a freeze waits for an uncommitted approval, which stands", async () => {
    const { s } = await world();
    const op = await makeOperator(["affiliate.programme.freeze"]);
    const waitForLock = async () => {
      for (let i = 0; i < 100; i++) {
        if (Number(((await admin.execute(sql`select count(*)::int as n from pg_locks where not granted`)) as unknown as { n: number }[])[0]!.n) > 0) return true;
        await new Promise((r) => setTimeout(r, 20));
      }
      return false;
    };
    // 1. the freeze holds its transaction open (platform connection); the owner's approval (app connection) waits on the programme row, then sees the freeze
    const x = await makeAffiliate();
    const xm = await member(x, s, "pending");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let held!: () => void;
    const holding = new Promise<void>((r) => (held = r));
    const freeze = platform.transaction(async (tx) => {
      await tx.execute(sql`insert into affiliate_programme_freeze (store_id, reason, frozen_by) values (${s.storeId}, 'uji balapan', ${op.userId})`);
      held();
      await gate;
    });
    await holding;
    const approval = errCode(reviewMembership(s.owner, { membershipId: xm, to: "active" }));
    try {
      expect(await waitForLock()).toBe(true);
    } finally {
      release(); // a failed assertion must not leave the held transaction open for the next tests
      await freeze;
    }
    expect(await approval).toBe("programme_frozen");
    await unfreezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Selesai uji pertama" });
    // 2. the approval holds its transaction open; the freeze waits, then commits after it; the approved membership stands
    let release2!: () => void;
    const gate2 = new Promise<void>((r) => (release2 = r));
    let held2!: () => void;
    const holding2 = new Promise<void>((r) => (held2 = r));
    const approving = withStore(db, s.storeId, async (tx) => {
      await tx.execute(sql`update affiliate_membership set status = 'active', reviewed_by = ${s.ownerId}, reviewed_at = now() where id = ${xm}`);
      held2();
      await gate2;
    });
    await holding2;
    const freezing = freezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Uji balapan kedua" });
    try {
      expect(await waitForLock()).toBe(true);
    } finally {
      release2();
      await approving;
    }
    await freezing;
    const [m] = await admin.select().from(affiliateMembership).where(eq(affiliateMembership.id, xm));
    expect(m!.status).toBe("active");
  });
});

describe("T-109 terms and notice versions (decision 8)", () => {
  it("the programme opens only after the owner accepted the current terms version; the application records the accepted notice version and a stale version is refused; both texts are drafts", async () => {
    const s = await makeStore("toko-a");
    expect(await errCode(saveAffiliatePolicy(s.owner, { participation: "open", defaultRateBps: 1_000 }))).toBe("terms_not_accepted");
    const terms = await currentAffiliateTerms(db, "programme");
    const notice = await currentAffiliateTerms(db, "notice");
    expect([terms.version, terms.isDraft, notice.version, notice.isDraft]).toEqual([1, true, 1, true]);
    expect(notice.body).toMatch(/dibayar langsung oleh toko/);
    await openStore(s, 1_000);
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    // the database refuses an acceptance by a non-owner and of a version that is not current, for any writer
    expect(await pgCode(admin.execute(sql`insert into affiliate_terms_acceptance (store_id, version, accepted_by) values (${s.storeId}, 1, ${staffId})`))).toBe("42501");
    expect(await pgCode(admin.execute(sql`insert into affiliate_terms_acceptance (store_id, version, accepted_by) values (${s.storeId}, 2, ${s.ownerId})`))).not.toBe("ok");
    expect(await pgCode(admin.execute(sql`update affiliate_terms_version set body = body || '!' where kind = 'notice'`))).toBe("42501");
    const a = await makeAffiliate();
    expect(await errCode(applyToStore(db, a.affiliateId, { storeId: s.storeId, noticeVersion: 2 }))).toBe("notice_stale");
    const { membershipId } = await applyToStore(db, a.affiliateId, { storeId: s.storeId, noticeVersion: 1 });
    const [m] = await admin.select().from(affiliateMembership).where(eq(affiliateMembership.id, membershipId));
    expect(m!.noticeVersion).toBe(1);
    expect((await admin.select().from(auditLog).where(eq(auditLog.action, "affiliate.terms.accept"))).map((r) => r.reason)).toEqual(["version=1; draft=true"]);
  });
});

describe("T-109 the affiliate's bank details (decision 9, C-A7)", () => {
  it("a change needs a fresh step-up of the affiliate's own session, once per verification, and writes an audit entry and an e-mail notice; never edited", async () => {
    const a = await makeAffiliate();
    const details = { bankCode: "BRI", accountNumber: "0012345678901", holderName: "Rina Afiliasi" };
    const stale = await sessionOf(a.userId, false);
    expect(await errCode(setOwnBankDetails(db, a.affiliateId, { sessionId: stale, ...details }))).toBe("reauth_required");
    const someoneElse = await sessionOf(await makeUser("other"));
    expect(await errCode(setOwnBankDetails(db, a.affiliateId, { sessionId: someoneElse, ...details }))).toBe("reauth_required");
    const old = await sessionOf(a.userId);
    await admin.execute(sql`update session_mfa set verified_at = now() - interval '301 seconds' where session_id = ${old}`);
    expect(await errCode(setOwnBankDetails(db, a.affiliateId, { sessionId: old, ...details }))).toBe("reauth_required"); // verified, but longer ago than the 300 s window
    const fresh = await sessionOf(a.userId);
    await setOwnBankDetails(db, a.affiliateId, { sessionId: fresh, ...details });
    expect(await errCode(setOwnBankDetails(db, a.affiliateId, { sessionId: fresh, ...details, accountNumber: "9999999999" }))).toBe("reauth_required"); // the same verification is used up
    expect(await ownBankDetails(db, a.affiliateId)).toMatchObject({ bankCode: "BRI", account: "••••8901", revealed: false });
    const [entry] = await admin.select().from(auditLog).where(eq(auditLog.action, "affiliate.bank_details.change"));
    expect(entry).toMatchObject({ actorUserId: a.userId, storeId: null, subjectId: String(a.affiliateId), reason: "BRI ••••8901" });
    const mails = await admin.select().from(mailOutbox).where(sql`${mailOutbox.subject} like 'Rekening penerima komisi%'`);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.textBody).toContain("••••8901");
    expect(mails[0]!.textBody).not.toContain(details.accountNumber);
    expect(await pgCode(admin.execute(sql`update affiliate_bank_account set account_number = '1111111111' where affiliate_id = ${a.affiliateId}`))).toBe("42501");
    expect(await pgCode(admin.execute(sql`delete from affiliate_bank_account where affiliate_id = ${a.affiliateId}`))).toBe("42501");
  });

  it("bank details masked except for the paying store's finance role: unmasked only to the owner while the store owes a payable commission (active or suspended member); masked to staff and when nothing is payable; nothing without commission history, for a pending or rejected applicant or another store", async () => {
    const { s, a, codeText } = await world();
    const other = await world("toko-b", "LAINB22");
    await setOwnBankDetails(db, a.affiliateId, { sessionId: await sessionOf(a.userId), bankCode: "BRI", accountNumber: "0012345678901", holderName: "Rina Afiliasi" });
    expect(await payeeBankDetails(s.owner, a.affiliateId)).toBeNull(); // an active member without any commission history: nothing (D-39 D)
    await buy(s, { code: codeText }); // a pending commission: history, nothing payable
    expect(await payeeBankDetails(s.owner, a.affiliateId)).toMatchObject({ account: "••••8901", holderName: "R•••", revealed: false });
    const c = await payable(s, codeText);
    expect(await payeeBankDetails(s.owner, a.affiliateId)).toMatchObject({ bankCode: "BRI", account: "0012345678901", holderName: "Rina Afiliasi", revealed: true });
    expect((await admin.select().from(auditLog).where(eq(auditLog.action, "affiliate.bank_details.reveal"))).length).toBe(1);
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    expect(await payeeBankDetails(await sellerScope(staffId, s.storeId), a.affiliateId)).toMatchObject({ account: "••••8901", revealed: false });
    expect(await payeeBankDetails(other.s.owner, a.affiliateId)).toBeNull(); // no membership in that store: nothing at all
    // the database decides, whatever the caller asks for
    const asked = await withStore(db, other.s.storeId, (tx) => tx.execute(sql`select * from affiliate_payee_account(${a.affiliateId}::bigint, true)`));
    expect(asked).toEqual([]);
    // D-39 C: a suspended member the store still owes is paid to the same account, so the owner still sees it
    const membershipId = (await admin.select().from(affiliateMembership).where(eq(affiliateMembership.affiliateId, a.affiliateId)))[0]!.id;
    await reviewMembership(s.owner, { membershipId, to: "suspended", reason: "Uji tangguh" });
    expect(await payeeBankDetails(s.owner, a.affiliateId)).toMatchObject({ account: "0012345678901", revealed: true });
    await reviewMembership(s.owner, { membershipId, to: "active" });
    await pay(s, a, [c]);
    expect(await payeeBankDetails(s.owner, a.affiliateId)).toMatchObject({ revealed: false }); // paid: nothing payable any more
    // D-39 D: a pending or a rejected applicant shows nothing, even with bank details on file
    for (const to of ["pending", "rejected"] as const) {
      const x = await makeAffiliate();
      await setOwnBankDetails(db, x.affiliateId, { sessionId: await sessionOf(x.userId), bankCode: "BNI", accountNumber: "5550001112", holderName: "Pelamar" });
      await member(x, s, to);
      expect(await payeeBankDetails(s.owner, x.affiliateId), to).toBeNull();
      expect(await withStore(db, s.storeId, (tx) => tx.execute(sql`select * from affiliate_payee_account(${x.affiliateId}::bigint, true)`)), to).toEqual([]);
    }
  });
});
