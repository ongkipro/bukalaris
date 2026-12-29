import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { chooseTerm, paySubscription } from "../src/billing/attempts.ts";
import { grantComp, markApprovedInvoicePaid, requestMarkPaidApproval, setPpnSwitch, voidInvoiceAsOperator } from "../src/billing/console.ts";
import { consoleInvoices } from "../src/billing/console-invoices.ts";
import { runBillingCycle } from "../src/billing/cycle.ts";
import { exportSellerInvoices } from "../src/billing/export.ts";
import { fakturRegister, closeFaktur, recordFaktur } from "../src/billing/faktur.ts";
import { ensureSubscriptionInvoice, type Invoice } from "../src/billing/invoices.ts";
import { DAY_MS, jakartaDate } from "../src/billing/period.ts";
import { sendInvoiceReminder } from "../src/billing/reminder.ts";
import { subscriptionFaktur, subscriptionInvoice, subscriptionNotice, subscriptionTransferClaim, subscriptionTransferCorrection } from "../src/billing/schema-billing.ts";
import { claimSender, claimSubscriptionTransfer, endTransferClaim, eraseClaimSenders, invoiceClaims, openTransferClaims, RL_TRANSFER_CLAIM, transferClaims } from "../src/billing/transfer-claim.ts";
import { correctApprovedTransfer, correctionState, requestTransferCorrection, transferCorrectionOf } from "../src/billing/transfer-correction.ts";
import { requestVip, grantApprovedVip } from "../src/billing/vip.ts";
import { consumeApproval, decideApproval, payloadHash } from "../src/ops/capabilities-approvals.ts";
import { consoleDashboard } from "../src/ops/console.ts";
import { subscriptionFigures } from "../src/ops/console-figures.ts";
import { storeSubscriptionHistory } from "../src/ops/console-store.ts";
import type { OperatorScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { auditLog, mailOutbox, membership } from "../src/schema.ts";
import { FakeAutoLaris } from "../src/payments/fake.ts";
import { admin, db, makeUser, platform } from "./helpers.ts";
import { approved, attemptsOf, billingStore, billingTestSetup, confirmedVat, eventsOf, invoicesOf, operatorWith, providersOf, sellerAs, subscriptionOf, type BillingStore } from "./t50-fixtures.ts";

// T-204, lane billing: "Saya sudah transfer" (G-03), a transfer recorded by mistake (G-06), reminders and the history (G-07), the counts of the dashboard (U-07).
billingTestSetup();

const code = (p: Promise<unknown>) => p.then(() => "allowed", (e: { code?: string; cause?: { code?: string }; message?: string }) => e.cause?.code ?? e.code ?? e.message);
const today = () => jakartaDate(new Date());
const SENDER = "Nama Pengirim Contoh";
const manager = () => operatorWith("billing.manage", "billing.read");
const say = async (s: BillingStore, invoice: Pick<Invoice, "id">, over: Record<string, unknown> = {}) => claimSubscriptionTransfer(await s.sellerAt(), { invoiceId: invoice.id, transferDate: today(), senderName: SENDER, ...over });
const claimsOf = (invoiceId: string) => platform.select().from(subscriptionTransferClaim).where(eq(subscriptionTransferClaim.invoiceId, invoiceId)).orderBy(subscriptionTransferClaim.id);
const invoiceNow = async (id: string) => (await platform.select().from(subscriptionInvoice).where(eq(subscriptionInvoice.id, id)))[0]!;
const mailTexts = () => admin.select({ subject: mailOutbox.subject, text: mailOutbox.textBody }).from(mailOutbox).orderBy(mailOutbox.id);
const mails = async () => ((await admin.execute(sql`select count(*)::int as n from job where kind like 'mail%'`)) as unknown as { n: number }[])[0]!.n;

async function pending(slug: string, term: 1 | 3 = 1) {
  const s = await billingStore(slug);
  return { s, invoice: await chooseTerm(await s.sellerAt(), { termMonths: term }) };
}
async function approvedPaid(op: OperatorScope, invoice: Invoice) {
  const r = await requestMarkPaidApproval(op, { invoiceId: invoice.id, storeId: invoice.storeId, evidence: `mutasi ${invoice.id}`, transferDate: today(), reason: "ada di mutasi bank" });
  await decideApproval(await manager(), r.id, "approve");
  return r.id;
}
async function pay(op: OperatorScope, invoice: Invoice) {
  await markApprovedInvoicePaid(op, { invoiceId: invoice.id, approvalId: await approvedPaid(op, invoice) });
}
async function askCorrection(op: OperatorScope, invoiceId: string) {
  const r = await requestTransferCorrection(op, { invoiceId, reason: "transfer milik toko lain" });
  await decideApproval(await manager(), r.id, "approve");
  return r.id;
}
const correct = async (op: OperatorScope, invoiceId: string) => correctApprovedTransfer(op, { invoiceId, approvalId: await askCorrection(op, invoiceId) });
/** Two transactions that both want the subscription row of one store: hold it, start both, let go. */
async function together(storeId: number, a: () => Promise<unknown>, b: () => Promise<unknown>) {
  let running: Promise<string[]>;
  await admin.transaction(async (tx) => {
    await tx.execute(sql`select 1 from store_subscription where store_id = ${storeId} for update`);
    running = Promise.all([code(a()), code(b())]) as Promise<string[]>;
    for (let i = 0; i < 100; i++) {
      const [w] = (await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)) as unknown as { n: number }[];
      if (w!.n >= 2) break;
      await new Promise((r) => setTimeout(r, 20));
    }
  });
  return running!;
}

describe("G-03: the seller says a transfer was sent", () => {
  it("changes no money, period or state, and stands in the list and the counts until it is answered", async () => {
    const { s, invoice } = await pending("t204-say");
    const before = [await invoiceNow(invoice.id), await subscriptionOf(s.storeId)];
    await say(s, invoice);
    expect([await invoiceNow(invoice.id), await subscriptionOf(s.storeId)]).toEqual(before);
    const op = await manager();
    const list = await consoleInvoices(op, { status: "claimed" });
    expect(list.invoices.map((i) => [i.id, i.claimed])).toEqual([[invoice.id, true]]);
    expect([list.counts.claimed, list.total]).toEqual([1, 1]);
    expect(await openTransferClaims(op)).toMatchObject({ count: 1 });
    expect(await transferClaims(await s.sellerAt())).toMatchObject([{ invoiceId: invoice.id, status: "open", senderName: SENDER }]);
  });

  it("keeps one open claim per invoice; the owner corrects it while it is open", async () => {
    const { s, invoice } = await pending("t204-one");
    const yesterday = jakartaDate(new Date(Date.now() - DAY_MS));
    await Promise.all([say(s, invoice), say(s, invoice), say(s, invoice)]);
    await say(s, invoice, { transferDate: yesterday, senderName: "  Nama   Lain " });
    expect(await claimsOf(invoice.id)).toMatchObject([{ status: "open", transferDate: yesterday, senderName: "Nama Lain" }]);
    expect(await code(admin.execute(sql`insert into subscription_transfer_claim (store_id, invoice_id, transfer_date, sender_name, created_by) values (${s.storeId}, ${invoice.id}, ${today()}, 'Dua Kali', 'x')`))).toBe("23505");
  });

  it("is for an owner of that store, an unpaid invoice of it and a believable date", async () => {
    const { s, invoice } = await pending("t204-who");
    const other = await pending("t204-other");
    const staffId = await makeUser("staff");
    await admin.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    const staff = await sellerAs(staffId, s.storeId);
    expect(await code(claimSubscriptionTransfer(staff, { invoiceId: invoice.id, transferDate: today(), senderName: SENDER }))).toBe("forbidden");
    expect(await code(withStore(db, s.storeId, (tx) => tx.execute(sql`select subscription_claim_transfer(${invoice.id}::uuid, ${today()}::date, 'Bukan Pemilik', ${staffId})`)))).toBe("42501");
    expect(await code(say(s, other.invoice))).toBe("not_found");
    expect(await code(say(s, invoice, { transferDate: jakartaDate(new Date(Date.now() + 2 * DAY_MS)) }))).toBe("invalid");
    expect(await code(say(s, invoice, { transferDate: jakartaDate(new Date(Date.now() - 120 * DAY_MS)) }))).toBe("invalid");
    expect(await code(say(s, invoice, { senderName: " " }))).toBe("invalid");
    expect(await claimsOf(other.invoice.id)).toEqual([]);
    await say(other.s, other.invoice);
    const seen = await withStore(db, s.storeId, (tx) => tx.execute(sql`select id from subscription_transfer_claim`));
    expect(seen).toHaveLength(0);
    // The app role has no way around the function.
    expect(await code(withStore(db, s.storeId, (tx) => tx.execute(sql`insert into subscription_transfer_claim (store_id, invoice_id, transfer_date, sender_name, created_by) values (${s.storeId}, ${invoice.id}, ${today()}, 'Langsung Saja', 'x')`)))).toBe("42501");
  });

  it("names its sender, and holds the invoice against every way of voiding it but a lapse (T-209)", async () => {
    const { s, invoice } = await pending("t209-hold");
    const [owner] = await platform.select().from(membership).where(eq(membership.storeId, s.storeId));
    const nameless = () => withStore(db, s.storeId, (tx) => tx.execute(sql`select subscription_claim_transfer(${invoice.id}::uuid, ${today()}::date, null, ${owner!.userId})`));
    expect(await code(nameless())).toBe("23514");
    expect(await code(admin.execute(sql`insert into subscription_transfer_claim (store_id, invoice_id, transfer_date, sender_name, created_by) values (${s.storeId}, ${invoice.id}, ${today()}, null, 'x')`))).toBe("23514");
    await say(s, invoice);
    expect(await code(nameless())).toBe("23514");
    const end = (reason: string) => platform.update(subscriptionInvoice).set({ status: "void", voidedAt: new Date(), voidReason: reason }).where(eq(subscriptionInvoice.id, invoice.id));
    expect(await code(end("term_changed"))).toBe("23514");
    expect(await invoiceNow(invoice.id)).toMatchObject({ status: "pending" });
    expect(await code(end("lapsed"))).toBe("allowed");
  });

  it("is limited per store and hour", async () => {
    const { s, invoice } = await pending("t204-rate");
    for (let i = 0; i < RL_TRANSFER_CLAIM.limit; i++) await say(s, invoice);
    expect(await code(say(s, invoice))).toBe("rate_limited");
  });

  it("keeps the sender's name out of the audit rows, the events and the mail", async () => {
    const { s, invoice } = await pending("t204-quiet");
    await say(s, invoice);
    await endTransferClaim(await manager(), { invoiceId: invoice.id, claimId: (await claimsOf(invoice.id))[0]!.id, reason: "tidak ada di mutasi" });
    for (const table of ["audit_log", "subscription_event", "job"]) {
      const [r] = (await admin.execute(sql`select count(*)::int as n from ${sql.identifier(table)} x where x::text like ${`%${SENDER}%`}`)) as unknown as { n: number }[];
      expect([table, r!.n]).toEqual([table, 0]);
    }
  });

  it("shows the name only to who records transfers, and records that read", async () => {
    const { s, invoice } = await pending("t204-name");
    await say(s, invoice);
    const reader = await operatorWith("billing.read");
    expect(JSON.stringify(await invoiceClaims(reader, invoice.id))).not.toContain(SENDER);
    expect(await code(claimSender(reader, invoice.id))).toBe("forbidden");
    expect(await claimSender(await manager(), invoice.id)).toBe(SENDER);
    const [n] = (await admin.execute(sql`select count(*)::int as n from personal_data_access_event where target_id = ${invoice.id} and field_class = 'name'`)) as unknown as { n: number }[];
    expect(n!.n).toBe(1);
  });

  it("not found: the seller reads the reason, gets a mail and may send again", async () => {
    const { s, invoice } = await pending("t204-notfound");
    await say(s, invoice);
    const [claim] = await claimsOf(invoice.id);
    const before = await mails();
    expect(await code(endTransferClaim(await operatorWith("billing.read"), { invoiceId: invoice.id, claimId: claim!.id, reason: "tidak ada di mutasi" }))).toBe("forbidden");
    expect(await endTransferClaim(await manager(), { invoiceId: invoice.id, claimId: claim!.id, reason: "tidak ada di mutasi" })).toBe("not_found");
    expect(await mails()).toBe(before + 1);
    expect(await transferClaims(await s.sellerAt())).toMatchObject([{ status: "not_found", endReason: "tidak ada di mutasi" }]);
    expect(await code(endTransferClaim(await manager(), { invoiceId: invoice.id, claimId: claim!.id, reason: "sekali lagi ya" }))).toBe("not_found");
    await say(s, invoice);
    expect((await claimsOf(invoice.id)).map((c) => c.status)).toEqual(["not_found", "open"]);
    expect((await invoiceNow(invoice.id)).status).toBe("pending");
  });

  it("a transfer that is asked to be recorded cannot be answered as missing, until the request is gone (T-218)", async () => {
    const { s, invoice } = await pending("t218-asked");
    await say(s, invoice);
    const op = await manager();
    const answer = async () => code(endTransferClaim(op, { invoiceId: invoice.id, claimId: (await claimsOf(invoice.id))[0]!.id, reason: "tidak ada di mutasi" }));
    const row = async () => (await consoleInvoices(op, { storeId: s.storeId })).invoices[0]!;
    expect((await row()).paidRequest).toBeNull();
    const r = await requestMarkPaidApproval(op, { invoiceId: invoice.id, storeId: s.storeId, evidence: "mutasi t218", transferDate: today(), reason: "ada di mutasi bank" });
    const before = await mails();
    expect([await answer(), (await row()).paidRequest]).toEqual(["approval_open", "pending"]);
    await decideApproval(await manager(), r.id, "approve");
    expect([await answer(), (await row()).paidRequest]).toEqual(["approval_open", "approved"]);
    expect(await claimsOf(invoice.id)).toMatchObject([{ status: "open" }]);
    expect(await mails()).toBe(before);
    // An expired request holds nothing.
    await admin.execute(sql`alter table approval_request disable trigger user`);
    await admin.execute(sql`update approval_request set created_at = now() - interval '3 days', expires_at = now() - interval '2 days' where id = ${r.id}`);
    await admin.execute(sql`alter table approval_request enable trigger user`);
    expect((await row()).paidRequest).toBeNull();
    expect(await answer()).toBe("allowed");
  });

  it("an invoice that is asked to be recorded as paid cannot be cancelled, also without a seller's claim (T-218)", async () => {
    const { s, invoice } = await pending("t218-void");
    const op = await manager();
    const cancel = () => code(voidInvoiceAsOperator(op, { invoiceId: invoice.id, storeId: s.storeId, reason: "Diganti tagihan baru" }));
    const r = await requestMarkPaidApproval(op, { invoiceId: invoice.id, storeId: s.storeId, evidence: "mutasi t218", transferDate: today(), reason: "ada di mutasi bank" });
    expect(await cancel()).toBe("approval_open");
    expect((await invoiceNow(invoice.id)).status).toBe("pending");
    await decideApproval(await manager(), r.id, "reject");
    expect(await cancel()).toBe("allowed");
  });

  it("the mails say what the team knows: a wrong amount is not 'not found', a recorded one has its bank date, a cancelled invoice its reason (T-218)", async () => {
    const { s, invoice } = await pending("t218-mail");
    const op = await manager();
    await say(s, invoice);
    await endTransferClaim(op, { invoiceId: invoice.id, claimId: (await claimsOf(invoice.id))[0]!.id, reason: "Masuk Rp 100.000, kurang Rp 25.000" });
    const refused = (await mailTexts()).at(-1)!;
    expect(refused.subject).toBe(`Transfer untuk tagihan ${invoice.number} belum bisa dicatat`);
    expect(refused.text).toContain("Masuk Rp 100.000, kurang Rp 25.000");
    expect(refused.text).not.toContain("ditemukan");
    const before = await mails();
    await voidInvoiceAsOperator(op, { invoiceId: invoice.id, storeId: s.storeId, reason: "Diganti tagihan baru" });
    expect(await mails()).toBe(before + 1);
    const cancelled = (await mailTexts()).at(-1)!;
    expect(cancelled.subject).toBe(`Tagihan ${invoice.number} dibatalkan`);
    expect(cancelled.text).toMatch(/Jangan transfer untuk tagihan ini\.\s+Alasan: Diganti tagihan baru/);
    const next = await chooseTerm(await s.sellerAt(), { termMonths: 1 });
    const r = await requestMarkPaidApproval(op, { invoiceId: next.id, storeId: s.storeId, evidence: "mutasi t218 b", transferDate: "2026-01-31", reason: "ada di mutasi bank" });
    await decideApproval(await manager(), r.id, "approve");
    await markApprovedInvoicePaid(op, { invoiceId: next.id, approvalId: r.id });
    expect((await mailTexts()).at(-1)!.text).toContain(`tanggal 31 Januari 2026 untuk tagihan ${next.number} sudah dicatat`);
  });

  it("recording the transfer ends the claim; nothing else can call it recorded", async () => {
    const { s, invoice } = await pending("t204-recorded");
    await say(s, invoice);
    const [claim] = await claimsOf(invoice.id);
    expect(await code(platform.execute(sql`update subscription_transfer_claim set status = 'recorded', ended_by = 'x', ended_at = now() where id = ${claim!.id}`))).toBe("23514");
    const op = await manager();
    await pay(op, invoice);
    expect(await claimsOf(invoice.id)).toMatchObject([{ status: "recorded", endedBy: op.userId }]);
    expect(await openTransferClaims(op)).toEqual({ count: 0, oldest: null });
    expect(await code(say(s, invoice))).toBe("not_found");
  });

  it("holds the invoice against another term, a comp, VIP and a cancel by hand, until it is answered", async () => {
    const { s, invoice } = await pending("t204-hold");
    await say(s, invoice);
    const op = await manager();
    expect(await code(chooseTerm(await s.sellerAt(), { termMonths: 3 }))).toBe("claim_open");
    expect(await code(voidInvoiceAsOperator(op, { invoiceId: invoice.id, storeId: s.storeId, reason: "salah jumlah" }))).toBe("claim_open");
    const vip = await requestVip(op, { storeId: s.storeId, endsOn: null, reason: "teman baik kami" });
    await decideApproval(await manager(), vip.id, "approve");
    expect(await code(grantApprovedVip(op, { storeId: s.storeId, approvalId: vip.id }))).toBe("claim_open");
    const payload = { storeId: s.storeId, periodIndex: 0, requestKey: "comp-t204-hold" };
    const comp = await approved(op, await manager(), { actionKey: "billing.comp", targetKind: "store", targetId: String(s.storeId), payload });
    expect(await code(grantComp(op, { ...payload, reason: "masa gratis", approvalId: comp }))).toBe("claim_open");
    expect((await invoiceNow(invoice.id)).status).toBe("pending");
    await endTransferClaim(op, { invoiceId: invoice.id, claimId: (await claimsOf(invoice.id))[0]!.id, reason: "tidak ada di mutasi" });
    expect(await code(chooseTerm(await s.sellerAt(), { termMonths: 3 }))).toBe("allowed");
  });

  it("never stops the hourly cycle: the period lapses, the next invoice comes, no time is given, and the claim stays in sight until handled", async () => {
    const { s, invoice } = await pending("t204-lapse");
    await say(s, invoice);
    const later = new Date(Date.now() + 45 * DAY_MS);
    const r = await runBillingCycle(platform, { now: later });
    expect(r.errors.filter((e) => e.storeId === s.storeId)).toEqual([]);
    expect(await invoiceNow(invoice.id)).toMatchObject({ status: "void", voidReason: "lapsed" });
    expect((await subscriptionOf(s.storeId))).toMatchObject({ currentPeriodEnd: null, status: "suspended" });
    const op = await manager();
    expect((await consoleInvoices(op, { status: "claimed" })).invoices.map((i) => i.id)).toEqual([invoice.id]);
    expect(await transferClaims(await s.sellerAt())).toMatchObject([{ invoiceId: invoice.id, status: "open" }]);
    expect(await endTransferClaim(op, { invoiceId: invoice.id, claimId: (await claimsOf(invoice.id))[0]!.id, reason: "dicatat di tagihan baru" })).toBe("handled");
    expect(await openTransferClaims(op)).toMatchObject({ count: 0 });
  });

  it("a claim and the recording of the same transfer at once leave no open claim on a paid invoice", async () => {
    const { s, invoice } = await pending("t204-race");
    const op = await manager();
    const approvalId = await approvedPaid(op, invoice);
    const [recorded, claimed] = await together(s.storeId, () => markApprovedInvoicePaid(op, { invoiceId: invoice.id, approvalId }), () => say(s, invoice));
    expect(recorded).toBe("allowed");
    expect(["allowed", "not_found"]).toContain(claimed);
    expect((await claimsOf(invoice.id)).filter((c) => c.status === "open")).toEqual([]);
  });

  it("an ended claim is final, but for the name, which goes after the retention period", async () => {
    const { s, invoice } = await pending("t204-erase");
    await say(s, invoice);
    const [claim] = await claimsOf(invoice.id);
    await endTransferClaim(await manager(), { invoiceId: invoice.id, claimId: claim!.id, reason: "tidak ada di mutasi" });
    expect(await code(platform.execute(sql`update subscription_transfer_claim set end_reason = 'alasan lain' where id = ${claim!.id}`))).toBe("23514");
    expect(await code(admin.execute(sql`delete from subscription_transfer_claim where id = ${claim!.id}`))).toBe("42501");
    expect(await eraseClaimSenders(platform)).toBe(0);
    await admin.execute(sql`alter table subscription_transfer_claim disable trigger subscription_transfer_claim_guard`);
    await admin.execute(sql`update subscription_transfer_claim set ended_at = now() - interval '91 days' where id = ${claim!.id}`);
    await admin.execute(sql`alter table subscription_transfer_claim enable trigger subscription_transfer_claim_guard`);
    await say(s, invoice); // an open claim keeps its name
    expect(await eraseClaimSenders(platform)).toBe(1);
    expect((await claimsOf(invoice.id)).map((c) => c.senderName)).toEqual([null, SENDER]);
  });
});

describe("G-06: a transfer recorded by mistake", () => {
  it("leaves every figure and gives back exactly the covered time of before, for a first payment", async () => {
    const { s, invoice } = await pending("t204-fix", 3);
    const op = await manager();
    const subBefore = await subscriptionOf(s.storeId);
    const figuresBefore = await subscriptionFigures(op);
    await pay(op, invoice);
    expect(await subscriptionFigures(op)).not.toEqual(figuresBefore);
    const paidRow = await invoiceNow(invoice.id);
    await correct(op, invoice.id);
    expect(await invoiceNow(invoice.id)).toMatchObject({ status: "void", voidReason: "transfer_corrected", paidAt: null, settlementSource: null, settlementRef: null, settledBy: null, coverageAppliedAt: null, totalIdr: invoice.totalIdr, periodEnd: invoice.periodEnd });
    const after = await subscriptionOf(s.storeId);
    expect([after.currentPeriodStart, after.currentPeriodEnd, after.trialEndsAt, after.status]).toEqual([null, null, subBefore.trialEndsAt, subBefore.status]);
    const figures = await subscriptionFigures(op);
    expect(figures).toEqual({ ...figuresBefore, pending: { count: 0, totalIdr: 0 } }); // it was waiting then, it is void now
    expect((await consoleDashboard(await operatorWith("dashboard.read", "billing.read"))).revenue).toMatchObject({ data: { paid: { count: 0, dppIdr: 0 }, invoiced: { count: 0 } } });
    expect((await consoleInvoices(op, { status: "paid" })).total).toBe(0);
    expect(await transferCorrectionOf(op, invoice)).toMatchObject({ reason: "transfer milik toko lain", settlementRef: paidRow.settlementRef, paidAt: paidRow.paidAt, restoredUntil: null });
    const csv = JSON.stringify(await exportSellerInvoices(await s.sellerAt(), { from: today(), to: today() }));
    expect(csv).toContain(invoice.number);
    expect(csv).not.toContain(paidRow.settlementRef!);
    expect((await eventsOf(s.storeId, "transfer_corrected"))).toHaveLength(1);
    // The period can be billed again, and the reference is free for the invoice it belongs to.
    const again = await chooseTerm(await s.sellerAt(), { termMonths: 1 });
    expect(again.id).not.toBe(invoice.id);
    const r = await requestMarkPaidApproval(op, { invoiceId: again.id, storeId: s.storeId, evidence: paidRow.settlementRef!, transferDate: today(), reason: "tagihan yang benar" });
    await decideApproval(await manager(), r.id, "approve");
    await markApprovedInvoicePaid(op, { invoiceId: again.id, approvalId: r.id });
    expect((await invoiceNow(again.id)).status).toBe("paid");
  });

  it("goes back to the earlier paid period, and takes the unpaid invoice after it along", async () => {
    const { s, invoice } = await pending("t204-second");
    const op = await manager();
    await pay(op, invoice);
    const first = await subscriptionOf(s.storeId);
    const nearEnd = new Date(first.currentPeriodEnd!.getTime() - DAY_MS);
    const second = await ensureSubscriptionInvoice(platform, { storeId: s.storeId, source: "cron", actor: "system:billing", now: nearEnd });
    if (second.kind !== "invoice") throw new Error(second.kind);
    await pay(op, second.invoice);
    const third = await ensureSubscriptionInvoice(platform, { storeId: s.storeId, source: "cron", actor: "system:billing", now: new Date((await subscriptionOf(s.storeId)).currentPeriodEnd!.getTime() - DAY_MS) });
    if (third.kind !== "invoice") throw new Error(third.kind);
    expect((await correctionState(op, await invoiceNow(invoice.id))).refused).toMatch(/periode terakhir/);
    expect(await code(requestTransferCorrection(op, { invoiceId: invoice.id, reason: "bukan yang terakhir" }))).toBe("not_correctable");
    await correct(op, second.invoice.id);
    const after = await subscriptionOf(s.storeId);
    expect([after.currentPeriodStart, after.currentPeriodEnd, after.status]).toEqual([first.currentPeriodStart, first.currentPeriodEnd, first.status]);
    expect((await invoicesOf(s.storeId)).map((i) => [i.status, i.voidReason])).toEqual([["paid", null], ["void", "transfer_corrected"], ["void", "transfer_corrected"]]);
  });

  it("is refused after a faktur, even a cancelled one, and the faktur list drops a corrected invoice", async () => {
    await confirmedVat({ rateBps: 1100, recognitionEvent: "payment_confirmed" });
    await setPpnSwitch(await operatorWith("tax.manage"), { enabled: true, confirmed: true, reason: "keputusan pemilik" });
    const { invoice } = await pending("t204-faktur");
    const op = await manager();
    const clerk = await operatorWith("tax.manage", "billing.read");
    await pay(op, invoice);
    const approvalId = await askCorrection(op, invoice.id);
    await recordFaktur(clerk, { invoiceId: invoice.id, fakturNumber: "1".repeat(17), fakturDate: today(), identityId: null });
    expect(await code(correctApprovedTransfer(op, { invoiceId: invoice.id, approvalId }))).toBe("not_correctable");
    const [f] = await platform.select().from(subscriptionFaktur).where(eq(subscriptionFaktur.invoiceId, invoice.id));
    await closeFaktur(clerk, { fakturId: f!.id, outcome: "cancelled", reason: "dibatalkan di Coretax" });
    expect(await code(correctApprovedTransfer(op, { invoiceId: invoice.id, approvalId }))).toBe("not_correctable");
    expect((await invoiceNow(invoice.id)).status).toBe("paid");
    const other = await pending("t204-faktur-b");
    await pay(op, other.invoice);
    expect((await fakturRegister(clerk, { view: "todo", page: 1 })).counts.todo).toBe(2);
    await correct(op, other.invoice.id);
    expect((await fakturRegister(clerk, { view: "todo", page: 1 })).counts.todo).toBe(1);
    expect(await code(recordFaktur(clerk, { invoiceId: other.invoice.id, fakturNumber: "2".repeat(17), fakturDate: today(), identityId: null }))).toBe("not_found");
  });

  it("is refused for a comp and once VIP was given on top", async () => {
    const op = await manager();
    const { s, invoice } = await pending("t204-vip");
    await pay(op, invoice);
    const approvalId = await askCorrection(op, invoice.id);
    const vip = await requestVip(op, { storeId: s.storeId, endsOn: null, reason: "teman baik kami" });
    await decideApproval(await manager(), vip.id, "approve");
    await grantApprovedVip(op, { storeId: s.storeId, approvalId: vip.id });
    expect(await code(correctApprovedTransfer(op, { invoiceId: invoice.id, approvalId }))).toBe("not_correctable");
    const c = await billingStore("t204-comp");
    const payload = { storeId: c.storeId, periodIndex: 0, requestKey: "comp-t204-c" };
    const comp = await grantComp(op, { ...payload, reason: "masa gratis", approvalId: await approved(op, await manager(), { actionKey: "billing.comp", targetKind: "store", targetId: String(c.storeId), payload }) });
    expect(await code(requestTransferCorrection(op, { invoiceId: comp.id, reason: "comp bukan transfer" }))).toBe("not_correctable");
  });

  it("needs a second person and runs once", async () => {
    const { invoice } = await pending("t204-eyes");
    const op = await manager();
    await pay(op, invoice);
    const r = await requestTransferCorrection(op, { invoiceId: invoice.id, reason: "transfer milik toko lain" });
    expect(await code(correctApprovedTransfer(op, { invoiceId: invoice.id, approvalId: r.id }))).not.toBe("allowed");
    expect(await code(decideApproval(op, r.id, "approve"))).not.toBe("allowed");
    await decideApproval(await manager(), r.id, "approve");
    const both = await Promise.all([1, 2].map(() => code(correctApprovedTransfer(op, { invoiceId: invoice.id, approvalId: r.id }))));
    expect(both.filter((x) => x === "allowed")).toHaveLength(1);
    expect(await platform.select().from(subscriptionTransferCorrection).where(eq(subscriptionTransferCorrection.invoiceId, invoice.id))).toHaveLength(1);
  });

  it("the database opens only that one way out of paid", async () => {
    const { s, invoice } = await pending("t204-guard");
    const op = await manager();
    await pay(op, invoice);
    const until = (await subscriptionOf(s.storeId)).currentPeriodEnd;
    const voided = sql`update subscription_invoice set status = 'void', voided_at = now(), void_reason = 'transfer_corrected', paid_at = null, settlement_source = null, settlement_ref = null, settled_by = null, coverage_applied_at = null where id = ${invoice.id}`;
    expect(await code(platform.execute(voided))).toBe("23514");
    expect(await code(platform.execute(sql`update store_subscription set current_period_end = current_period_end - interval '1 day' where store_id = ${s.storeId}`))).toBe("23514");
    const insert = (approvalId: number) => platform.execute(sql`insert into subscription_transfer_correction (store_id, invoice_id, approval_id, reason, corrected_by, paid_at, settlement_ref, settled_by, coverage_applied_at, covered_until) values (${s.storeId}, ${invoice.id}, ${approvalId}, 'langsung ke tabel', 'x', now(), 'x', 'x', now(), now())`);
    expect(await code(insert(await askCorrection(op, invoice.id)))).toBe("42501"); // approved, not consumed
    const [markPaid] = (await admin.execute(sql`select id from approval_request where action_key = 'billing.mark_paid' and target_id = ${invoice.id}`)) as unknown as { id: string }[];
    expect(await code(insert(Number(markPaid!.id)))).toBe("42501"); // executed, but for another action
    expect(await code(withStore(db, s.storeId, (tx) => tx.execute(sql`select * from subscription_transfer_correction`)))).toBe("42501");
    expect([(await invoiceNow(invoice.id)).status, (await subscriptionOf(s.storeId)).currentPeriodEnd]).toEqual(["paid", until]);
    await correctApprovedTransfer(op, { invoiceId: invoice.id, approvalId: (await correctionState(op, await invoiceNow(invoice.id))).request!.id });
    expect(await code(admin.execute(sql`update subscription_transfer_correction set reason = 'diganti nanti' where invoice_id = ${invoice.id}`))).toBe("42501");
  });

  it("the database repeats every refusal: a faktur, a later period and VIP, also with an executed approval", async () => {
    await confirmedVat({ rateBps: 1100, recognitionEvent: "payment_confirmed" });
    await setPpnSwitch(await operatorWith("tax.manage"), { enabled: true, confirmed: true, reason: "keputusan pemilik" });
    const op = await manager();
    const direct = async (invoice: Invoice, storeId: number, spoil: () => Promise<unknown>) => {
      await pay(op, invoice);
      const paid = await invoiceNow(invoice.id);
      const approvalId = await askCorrection(op, invoice.id);
      await spoil();
      const { payload } = (await correctionState(op, paid)).request!;
      const done = await code(platform.transaction(async (tx) => {
        await consumeApproval(tx, op, { approvalId, actionKey: "billing.correct_transfer", targetKind: "invoice", targetId: invoice.id, payloadSha256: payloadHash(payload) });
        await tx.execute(sql`insert into subscription_transfer_correction (store_id, invoice_id, approval_id, reason, corrected_by, paid_at, settlement_ref, settled_by, coverage_applied_at, covered_until) values (${storeId}, ${invoice.id}, ${approvalId}, 'langsung ke tabel', 'x', now(), 'x', 'x', now(), now())`);
      }));
      return [done, (await invoiceNow(invoice.id)).status];
    };
    const [a, b, c, d] = [await pending("t204-db-a"), await pending("t204-db-b"), await pending("t204-db-c"), await pending("t204-db-d")];
    expect(await direct(a.invoice, a.s.storeId, async () => {})).toEqual(["allowed", "void"]); // the direct way itself works
    expect(await direct(b.invoice, b.s.storeId, async () => recordFaktur(await operatorWith("tax.manage", "billing.read"), { invoiceId: b.invoice.id, fakturNumber: "4".repeat(17), fakturDate: today(), identityId: null }))).toEqual(["23514", "paid"]);
    expect(await direct(c.invoice, c.s.storeId, async () => {
      const next = await ensureSubscriptionInvoice(platform, { storeId: c.s.storeId, source: "cron", actor: "system:billing", now: new Date((await subscriptionOf(c.s.storeId)).currentPeriodEnd!.getTime() - DAY_MS) });
      if (next.kind !== "invoice") throw new Error(next.kind);
      await pay(op, next.invoice);
    })).toEqual(["23514", "paid"]);
    expect(await direct(d.invoice, d.s.storeId, async () => {
      const vip = await requestVip(op, { storeId: d.s.storeId, endsOn: null, reason: "teman baik kami" });
      await decideApproval(await manager(), vip.id, "approve");
      await grantApprovedVip(op, { storeId: d.s.storeId, approvalId: vip.id });
    })).toEqual(["23514", "paid"]);
  });

  it("a correction and a seller who pays the next invoice at the same moment: never a live payment on a void invoice", async () => {
    const { s, invoice } = await pending("t204-race4");
    const op = await manager();
    await pay(op, invoice);
    const nearEnd = new Date((await subscriptionOf(s.storeId)).currentPeriodEnd!.getTime() - DAY_MS);
    const next = await ensureSubscriptionInvoice(platform, { storeId: s.storeId, source: "cron", actor: "system:billing", now: nearEnd });
    if (next.kind !== "invoice") throw new Error(next.kind);
    const approvalId = await askCorrection(op, invoice.id);
    const seller = await s.sellerAt();
    const [corrected, paying] = await Promise.all([code(correctApprovedTransfer(op, { invoiceId: invoice.id, approvalId })), code(paySubscription(seller, { channel: "VABCA", invoiceId: next.invoice.id }, providersOf(new FakeAutoLaris())))]);
    const standing = [(await invoiceNow(invoice.id)).status, (await invoiceNow(next.invoice.id)).status, (await attemptsOf(next.invoice.id)).length];
    if (corrected === "allowed") expect([paying, ...standing]).toEqual(["invoice_void", "void", "void", 0]);
    else expect([corrected, paying, ...standing]).toEqual(["attempt_live", "allowed", "paid", "pending", 1]);
  });

  it("does not leave a corrected period under a seller who chooses the next term, or an hourly cycle that runs, at the same moment", async () => {
    const { s, invoice } = await pending("t204-race2");
    const op = await manager();
    await pay(op, invoice);
    const approvalId = await askCorrection(op, invoice.id);
    const nearEnd = new Date((await subscriptionOf(s.storeId)).currentPeriodEnd!.getTime() - DAY_MS);
    const [corrected, billed] = await together(s.storeId, () => correctApprovedTransfer(op, { invoiceId: invoice.id, approvalId }), () => ensureSubscriptionInvoice(platform, { storeId: s.storeId, source: "cron", actor: "system:billing", now: nearEnd }));
    expect([corrected, billed]).toEqual(["allowed", "allowed"]);
    // Whichever came first, a standing invoice starts where the covered time ends: at the first period again.
    const standing = (await invoicesOf(s.storeId)).filter((i) => i.status !== "void");
    expect(standing.every((i) => i.periodIndex === 0 && i.status === "pending")).toBe(true);
    expect((await subscriptionOf(s.storeId)).currentPeriodEnd).toBeNull();
  });

  it("waits for the subscription before it takes the invoice, the order of recording and the hourly cycle", async () => {
    const { s, invoice } = await pending("t204-order");
    const op = await manager();
    await pay(op, invoice);
    const approvalId = await askCorrection(op, invoice.id);
    let running: Promise<string>;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`select 1 from store_subscription where store_id = ${s.storeId} for update`);
      running = code(correctApprovedTransfer(op, { invoiceId: invoice.id, approvalId })) as Promise<string>;
      let waiting = 0;
      for (let i = 0; i < 100 && waiting === 0; i++) {
        await new Promise((r) => setTimeout(r, 20));
        waiting = ((await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)) as unknown as { n: number }[])[0]!.n;
      }
      expect(waiting).toBeGreaterThan(0);
      // Not locked by the one that waits: whoever holds the subscription can still take the invoice.
      expect(await code(tx.execute(sql`select 1 from subscription_invoice where id = ${invoice.id} for update nowait`))).toBe("allowed");
    });
    expect(await running!).toBe("allowed");
  });

  it("a correction and a faktur at the same moment: one of them wins", async () => {
    await confirmedVat({ rateBps: 1100, recognitionEvent: "payment_confirmed" });
    await setPpnSwitch(await operatorWith("tax.manage"), { enabled: true, confirmed: true, reason: "keputusan pemilik" });
    const { invoice } = await pending("t204-race3");
    const op = await manager();
    const clerk = await operatorWith("tax.manage", "billing.read");
    await pay(op, invoice);
    const approvalId = await askCorrection(op, invoice.id);
    const done = await Promise.all([code(correctApprovedTransfer(op, { invoiceId: invoice.id, approvalId })), code(recordFaktur(clerk, { invoiceId: invoice.id, fakturNumber: "3".repeat(17), fakturDate: today(), identityId: null }))]);
    expect(done.filter((x) => x === "allowed")).toHaveLength(1);
    const fakturs = await platform.select().from(subscriptionFaktur).where(eq(subscriptionFaktur.invoiceId, invoice.id));
    expect(fakturs.length).toBe((await invoiceNow(invoice.id)).status === "paid" ? 1 : 0);
  });
});

describe("G-07: reminders and the history", () => {
  it("one mail per invoice and day, also with dunning off, with one audit row, and in the history", async () => {
    const { s, invoice } = await pending("t204-remind");
    const op = await manager();
    const before = await mails();
    const send = () => sendInvoiceReminder(op, { invoiceId: invoice.id, storeId: s.storeId });
    const both = await Promise.all([code(send()), code(send())]);
    expect(both.sort()).toEqual(["allowed", "already_sent"]);
    expect(await mails()).toBe(before + 1);
    expect(await platform.select().from(auditLog).where(and(eq(auditLog.action, "billing.invoice.remind"), eq(auditLog.subjectId, invoice.id)))).toHaveLength(1);
    expect((await storeSubscriptionHistory(op, s.storeId)).find((e) => e.kind === "notice_reminder")).toMatchObject({ by: "team", invoiceId: invoice.id, invoiceNumber: invoice.number, recipients: 1 });
    // The next day it may go again: only the day in the reference stops it.
    await admin.execute(sql`alter table subscription_notice disable trigger subscription_notice_append_only`);
    await admin.update(subscriptionNotice).set({ ref: `${invoice.number}:2000-01-01` }).where(eq(subscriptionNotice.storeId, s.storeId));
    await admin.execute(sql`alter table subscription_notice enable trigger subscription_notice_append_only`);
    expect(await code(send())).toBe("allowed");
  });

  it("not for a paid invoice, one the seller says was paid, another store's, or without the right", async () => {
    const { s, invoice } = await pending("t204-remind-no");
    const op = await manager();
    expect(await code(sendInvoiceReminder(await operatorWith("billing.read"), { invoiceId: invoice.id, storeId: s.storeId }))).toBe("forbidden");
    expect(await code(sendInvoiceReminder(op, { invoiceId: invoice.id, storeId: (await billingStore("t204-remind-b")).storeId }))).toBe("not_found");
    await say(s, invoice);
    expect(await code(sendInvoiceReminder(op, { invoiceId: invoice.id, storeId: s.storeId }))).toBe("claim_open");
    await pay(op, invoice);
    expect(await code(sendInvoiceReminder(op, { invoiceId: invoice.id, storeId: s.storeId }))).toBe("not_found");
    expect(await platform.select().from(subscriptionNotice).where(eq(subscriptionNotice.storeId, s.storeId))).toEqual([]);
  });
});

describe("U-07: the counts of the dashboard", () => {
  it("are the rows their lists show, and are hidden without billing.read", async () => {
    await confirmedVat({ rateBps: 1100, recognitionEvent: "payment_confirmed" });
    await setPpnSwitch(await operatorWith("tax.manage"), { enabled: true, confirmed: true, reason: "keputusan pemilik" });
    const a = await pending("t204-dash");
    const b = await pending("t204-dash-b");
    const op = await operatorWith("billing.manage", "billing.read", "dashboard.read");
    await say(a.s, a.invoice);
    await pay(op, b.invoice);
    // Paid today is due next month: 7 days before the deadline it counts, 8 days before not yet.
    const dueIn = async () => (await fakturRegister(op, { view: "due", page: 1 })).total;
    const paidOn = async (day: string) => {
      await admin.execute(sql`alter table subscription_event disable trigger all`);
      await admin.execute(sql`update subscription_event set detail = jsonb_set(detail, '{transferDate}', to_jsonb(${day}::text)) where kind = 'invoice_marked_paid' and invoice_id = ${b.invoice.id}`);
      await admin.execute(sql`alter table subscription_event enable trigger all`);
    };
    await paidOn(today());
    const [d] = (await admin.execute(sql`select ((date_trunc('month', (now() at time zone 'Asia/Jakarta')) + interval '1 month 19 days')::date - (now() at time zone 'Asia/Jakarta')::date) as days`)) as unknown as { days: number }[];
    expect(await dueIn()).toBe(d!.days <= 7 ? 1 : 0);
    await paidOn("2026-01-05");
    expect(await dueIn()).toBe(1);
    const dash = await consoleDashboard(op);
    expect(dash.claims).toMatchObject({ state: "ok", data: { count: 1 } });
    expect(dash.fakturs).toEqual({ state: "ok", data: { count: 1, late: 1 } });
    const blind = await consoleDashboard(await operatorWith("dashboard.read"));
    expect([blind.claims.state, blind.fakturs.state]).toEqual(["hidden", "hidden"]);
  });
});
