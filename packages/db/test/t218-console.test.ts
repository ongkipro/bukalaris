import { and, desc, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chooseTerm } from "../src/billing/attempts.ts";
import { requestMarkPaidApproval, voidInvoiceAsOperator } from "../src/billing/console.ts";
import { jakartaDate } from "../src/billing/period.ts";
import { claimSubscriptionTransfer, endTransferClaim, TRANSFER_CLAIM_NOTIFY } from "../src/billing/transfer-claim.ts";
import { accountDiagnostics, searchAccounts } from "../src/ops/accounts-governance-accounts.ts";
import { getCase, openCase } from "../src/ops/accounts-governance-cases.ts";
import { requestApproval } from "../src/ops/capabilities-approvals.ts";
import { approvalInbox } from "../src/ops/console-approvals.ts";
import { consoleAudit, consoleDashboard, consoleFailedJobs, consoleJobHealth, consoleMailHealth, consoleWaiting } from "../src/ops/console.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { MAIL_DELIVER } from "../src/ops/jobs/mail.ts";
import { resendRefusedMails } from "../src/ops/jobs/manage.ts";
import { dbMailer } from "../src/platform/accounts.ts";
import { setMailTransport, type MailTransport } from "../src/platform/mail-transport.ts";
import { setStoreStatus, storeAudit } from "../src/platform/platform.ts";
import { DomainError } from "../src/platform/scoped.ts";
import { sellingBlockers } from "../src/payments/setup-checklist.ts";
import { approvalRequest, auditLog, job, mailOutbox, membership, operatorGrant, personalDataAccessEvent, platformOperator, store, supportCaseNote, user } from "../src/schema.ts";
import { shippingAccountHealth } from "../src/shipping/accounts.ts";
import { providerGuard, SHIPPING_NOT_READY_MESSAGE } from "../src/shipping/shipping.ts";
import { createStoreForOwnerEmail } from "../src/storefront/content.ts";
import { admin, makeStore, makeUser, platform } from "./helpers.ts";
import { billingStore, billingTestSetup, operatorWith } from "./t50-fixtures.ts";

// T-218, console lane: what the team reads about mail, approvals, stores without an owner and the audit trail. Every name, address and number is a synthetic test value.
billingTestSetup();
beforeEach(() => { setMailTransport(null); });
/** Production serves the console on its own host; a link on the seller's host answers "not found" there. */
const separateHosts = () => { vi.stubEnv("APP_ORIGIN", "https://app.example.test"); vi.stubEnv("OWNER_ORIGIN", "https://owner.example.test"); };

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const emailOf = async (id: string) => (await platform.select({ email: user.email }).from(user).where(eq(user.id, id)))[0]!.email;
const sentTo = async () => (await platform.select({ to: mailOutbox.toEmail }).from(mailOutbox).orderBy(mailOutbox.id)).map((m) => m.to).sort();
/** A provider that answers every mail with this error. */
const failing = (message: string): MailTransport => ({ provider: "fake", send: async () => { throw new Error(message); } });
async function deliver(to: string, message: string, subject = "Uji") {
  vi.stubEnv("MAIL_MODE", "provider");
  vi.stubEnv("MAIL_PROVIDER", "fake");
  vi.stubEnv("MAIL_FROM", "no-reply@mail.example.test");
  setMailTransport(failing(message));
  await dbMailer(platform).send({ to, subject, text: "Isi rahasia" });
  await runOnce(platform, { workerId: "t218" });
}
const mailJobs = () => platform.select().from(job).where(eq(job.kind, MAIL_DELIVER)).orderBy(job.id);

describe("failed mail", () => {
  it("keeps the provider's own code as the reason, and never any other text of an error", async () => {
    await deliver("satu@example.com", "mail provider refused: http_403:10000");
    await deliver("dua@example.com", "could not send to dua@example.com: Isi rahasia");
    await deliver("tiga@example.com", "mail provider refused: http_403:10000 for tiga@example.com");
    const errors = (await mailJobs()).map((j) => [j.status, j.lastError]);
    expect(errors[0]![0]).toBe("unknown");
    expect(errors[0]![1]).toContain("mail provider refused: http_403:10000");
    for (const [, e] of errors.slice(1)) { expect(e).toContain("mail transport outcome unknown"); expect(e).not.toMatch(/@|rahasia|refused/); }
  });

  it("shows the kind and a masked address per mail, and records that read", async () => {
    await deliver("budi.santoso@example.com", "mail provider refused: http_403:10000", "Judul rahasia");
    const op = await operatorWith("ops.read");
    const health = await consoleJobHealth(op);
    expect(health.letters.groups[0]!.jobs[0]!.mail).toMatchObject({ kind: "other" });
    expect(JSON.stringify(health)).not.toMatch(/budi\.santoso|rahasia/i);
    const reads = await admin.select().from(personalDataAccessEvent).where(eq(personalDataAccessEvent.actorUserId, op.userId));
    expect(reads.map((r) => [r.targetKind, r.fieldClass, r.purposeCode, r.accessLevel])).toEqual([["job", "email", "mail_delivery", "masked"]]);
    expect(await code(consoleFailedJobs(op))).toBe("forbidden");
  });

  it("only a group the provider surely refused is sent again, with ops.jobs.manage, one audit row per job", async () => {
    await deliver("a@example.com", "mail provider refused: http_403:10000");
    await deliver("b@example.com", "mail provider refused: http_403:10000");
    await deliver("c@example.com", "mail provider refused: network");
    await deliver("d@example.com", "mail provider refused: http_500:unrecognised");
    const op = await operatorWith("ops.jobs.manage");
    const { groups } = await consoleFailedJobs(op);
    expect(Object.fromEntries(groups.map((g) => [/http_\d+|network/.exec(g.lastError!)![0], g.resendable]))).toEqual({ http_403: true, network: false, http_500: false });
    const evidence = "token diganti, izin kirim aktif";
    for (const g of groups) {
      expect(await code(resendRefusedMails(await operatorWith("ops.read"), { key: g.key, evidence }))).toBe("forbidden");
      expect(await resendRefusedMails(op, { key: g.key, evidence }), g.lastError!).toBe(g.resendable ? 2 : 0);
    }
    expect((await mailJobs()).map((j) => j.status)).toEqual(["pending", "pending", "unknown", "unknown"]);
    expect(await platform.select({ id: auditLog.id }).from(auditLog).where(and(eq(auditLog.action, "jobs.reconcile"), eq(auditLog.actorUserId, op.userId)))).toHaveLength(2);
  });

  it("mail health counts an unknown mail apart from a waiting one", async () => {
    await deliver("a@example.com", "mail provider refused: http_403:10000");
    await dbMailer(platform).send({ to: "b@example.com", subject: "Uji", text: "Isi" });
    expect((await consoleMailHealth(await operatorWith("ops.read"))).rows.find((r) => r.kind === "other")).toMatchObject({ pending: 1, unknown: 1 });
  });
});

describe("the account page and the search", () => {
  it("lists the last mails to the account without subject, and none the person got as a buyer", async () => {
    const s = await makeStore("toko-a");
    const to = await emailOf(s.ownerId);
    await deliver(to, "mail provider refused: http_403:10000", "Judul rahasia");
    await dbMailer(platform).send({ to, subject: "Kode pembeli", text: "Kode", oneTime: { purpose: "buyer_proof", expiresAt: new Date(Date.now() + 600_000) } });
    await dbMailer(platform).send({ to: "lain@example.com", subject: "Uji", text: "Isi" });
    const view = await accountDiagnostics(await operatorWith("accounts.read"), "seller", s.ownerId);
    expect(view.mails.map((m) => [m.kind, m.state])).toEqual([["other", "unknown"]]);
    expect(JSON.stringify(view)).not.toMatch(/Judul rahasia|Isi rahasia/);
    expect(await code(accountDiagnostics(await operatorWith("tenants.read"), "seller", s.ownerId))).toBe("forbidden");
  });

  it("a phone number finds the owner of the store that shows it, never its staff, masked like every hit", async () => {
    const [s, other] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const staff = await makeUser("staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staff, role: "staff" });
    await platform.update(store).set({ whatsapp: "6281234567890" }).where(eq(store.id, s.storeId));
    const { hits } = await searchAccounts(await operatorWith("accounts.read"), { query: "0812-3456-7890" });
    expect(hits.map((h) => h.id)).toEqual([s.ownerId]);
    expect(JSON.stringify(hits)).not.toContain(await emailOf(s.ownerId));
    expect(hits.map((h) => h.id)).not.toContain(other.ownerId);
  });
});

describe("an approval request reaches the second person", () => {
  const ask = (op: Awaited<ReturnType<typeof operatorWith>>) => requestApproval(op, { actionKey: "ledger.adjust", targetKind: "store", targetId: "7", payload: { storeId: 7, amountIdr: 25_123 }, reason: "koreksi saldo Siti" });

  it("mails every other active holder of the permission, not the requester, and no amount, reason or target", async () => {
    const [asker, second, reader, gone, lapsed] = [await operatorWith("ledger.adjust"), await operatorWith("ledger.adjust"), await operatorWith("dashboard.read"), await operatorWith("ledger.adjust"), await operatorWith("ledger.adjust")];
    await admin.update(platformOperator).set({ deactivatedAt: new Date() }).where(eq(platformOperator.userId, gone.userId));
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.update(operatorGrant).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(operatorGrant.userId, lapsed.userId));
    });
    void reader;
    separateHosts();
    const { id } = await ask(asker);
    const mails = await platform.select().from(mailOutbox);
    expect(mails.map((m) => m.toEmail)).toEqual([await emailOf(second.userId)]);
    expect(mails[0]!.subject).toContain(`#${id}`);
    expect(mails[0]!.textBody).toContain("Buka: https://owner.example.test/admin/approvals");
    expect(mails[0]!.subject + mails[0]!.textBody).not.toMatch(/25.?123|Siti|koreksi|store/i);
  });

  it("stands oldest first, with the invoice number beside an unchanged request", async () => {
    const s = await billingStore("toko-a");
    const invoice = await chooseTerm(await s.sellerAt(), { termMonths: 1 });
    const asker = await operatorWith("billing.manage", "billing.read", "ledger.adjust");
    await ask(asker);
    const { id } = await requestMarkPaidApproval(asker, { invoiceId: invoice.id, storeId: s.storeId, evidence: "mutasi 1", transferDate: jakartaDate(new Date()), reason: "ada di mutasi bank" });
    const { items } = await approvalInbox(await operatorWith("billing.manage", "ledger.adjust"), "waiting");
    expect(items.map((i) => i.id)).toEqual([...items.map((i) => i.id)].sort((a, b) => a - b));
    expect(items.map((i) => i.invoiceNumber)).toEqual([null, invoice.number]);
    const [stored] = await platform.select().from(approvalRequest).where(eq(approvalRequest.id, id));
    expect(items[1]).toMatchObject({ targetId: invoice.id, payloadCanonical: stored!.payloadCanonical, payloadSha256: stored!.payloadSha256 });
  });
});

describe("a seller's 'Saya sudah transfer'", () => {
  const claims = () => platform.select().from(job).where(eq(job.kind, TRANSFER_CLAIM_NOTIFY));
  async function claimed() {
    const s = await billingStore("toko-a");
    const invoice = await chooseTerm(await s.sellerAt(), { termMonths: 1 });
    const say = async () => claimSubscriptionTransfer(await s.sellerAt(), { invoiceId: invoice.id, transferDate: jakartaDate(new Date()), senderName: "Siti Pengirim" });
    await say();
    return { invoice, say };
  }

  it("mails whoever can record it once per claim: the invoice number, no sender, store or amount", async () => {
    const [manager, reader] = [await operatorWith("billing.manage"), await operatorWith("billing.read")];
    const { invoice, say } = await claimed();
    await say().catch(() => undefined); // said again: still one claim
    expect(await claims()).toHaveLength(1);
    separateHosts();
    await runOnce(platform, { workerId: "t218", batch: 50 });
    const mails = (await platform.select().from(mailOutbox)).filter((m) => m.subject.includes("perlu dicek"));
    expect(mails.map((m) => m.toEmail)).toEqual([await emailOf(manager.userId)]);
    expect(await sentTo()).not.toContain(await emailOf(reader.userId));
    const text = mails[0]!.subject + mails[0]!.textBody;
    expect(text).toContain(invoice.number);
    expect(text).toContain(`Buka: https://owner.example.test/admin/billing/invoices/${invoice.id}`);
    expect(text).not.toMatch(/Siti|toko-a|125\.?000/);
  });

  it("mails nobody once it was answered, and is counted in the menu for billing.read only", async () => {
    const manager = await operatorWith("billing.manage", "billing.read");
    const { invoice } = await claimed();
    expect(await consoleWaiting(manager)).toMatchObject({ claims: 1 });
    expect(await consoleWaiting(await operatorWith("dashboard.read"))).not.toHaveProperty("claims");
    await endTransferClaim(manager, { invoiceId: invoice.id, claimId: ((await claims())[0]!.payload as { claimId: number }).claimId, reason: "tidak ada di mutasi" });
    await runOnce(platform, { workerId: "t218", batch: 50 });
    expect((await platform.select().from(mailOutbox)).filter((m) => m.subject.includes("perlu dicek"))).toEqual([]);
  });
});

describe("a store without an owner", () => {
  it("is blocked by its invitation before any setup step, in each state of it", async () => {
    const op = await operatorWith("tenants.read", "tenants.manage");
    const make = (slug: string) => createStoreForOwnerEmail(op, { slug, name: slug, ownerEmail: `${slug}@example.com` }, (t) => `http://localhost:3000/invite/${t}`);
    const [waiting, bounced, expired, none] = [await make("tunggu"), await make("tolak"), await make("lewat"), await make("tanpa")];
    const manned = await makeStore("ada", { legacy: false });
    await admin.execute(sql`update mail_outbox set delivery_status = 'bounced' where to_email = 'tolak@example.com'`);
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(sql`update store_invitation set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where store_id = ${expired}`);
      await tx.execute(sql`update store_invitation set revoked_at = now() where store_id = ${none}`);
    });
    const blockers = await sellingBlockers(op);
    expect([waiting, bounced, expired, none, manned.storeId].map((id) => blockers.get(id))).toEqual(["owner_waiting", "owner_undelivered", "owner_expired", "owner_none", "terms"]);
  });

  it("is 'unconnected' at the couriers, not in need of attention, while a legacy store is judged by its platform account", async () => {
    const fresh = await makeStore("baru", { legacy: false });
    const old = await makeStore("lama");
    const op = await operatorWith("shipping.manage", "tenants.read");
    const { stores, counts } = await shippingAccountHealth(op);
    const state = (id: number) => stores.find((x) => x.storeId === id)?.state;
    expect(state(fresh.storeId)).toBe("unconnected");
    expect(state(old.storeId)).not.toBe("unconnected");
    expect(counts.unconnected).toBe(1);
  });
});

describe("the audit trail of a store", () => {
  it("holds what was done to it and to its invoice, by the store filter, with the invoice id whole", async () => {
    const [s, other] = [await billingStore("toko-a"), await billingStore("toko-b")];
    const invoice = await chooseTerm(await s.sellerAt(), { termMonths: 1 });
    const op = await operatorWith("billing.manage", "audit.read", "tenants.read");
    await voidInvoiceAsOperator(op, { invoiceId: invoice.id, storeId: s.storeId, reason: "salah durasi" });
    await platform.insert(auditLog).values({ actorUserId: op.userId, action: "lama.toko", subjectKind: "store", subjectId: String(s.storeId) }); // a row of before T-218
    const seen = (await consoleAudit(op, { storeId: s.storeId })).items;
    expect(seen.find((r) => r.action === "billing.invoice.void")).toMatchObject({ storeId: s.storeId, subjectId: invoice.id });
    expect(seen.map((r) => r.action)).toContain("lama.toko");
    const foreign = (await consoleAudit(op, { storeId: other.storeId })).items.map((r) => r.action);
    expect(foreign).not.toContain("billing.invoice.void");
    expect(foreign).not.toContain("lama.toko");
    expect((await storeAudit(op, s.storeId)).map((r) => r.action)).toContain("lama.toko");
  });

  it("names the case that was opened, and the case keeps its reason, scrubbed, as the first note", async () => {
    const op = await operatorWith("cases.read", "cases.write");
    const c = await openCase(op, { title: "tidak bisa masuk", reason: "menelepon dari 081234567890 soal login" });
    const [row] = await platform.select().from(auditLog).where(eq(auditLog.action, "case.open")).orderBy(desc(auditLog.id)).limit(1);
    expect(row!.subjectId).toBe(String(c.id));
    const { notes } = (await getCase(op, c.id))!;
    expect(notes.map((n) => n.kind)).toEqual(["note"]);
    expect(notes[0]!.body).toMatch(/^menelepon dari .* soal login$/);
    const [stored] = await platform.select().from(supportCaseNote).where(eq(supportCaseNote.caseId, c.id)); // the page scrubs once more, so the row itself is read
    expect(stored!.body).not.toMatch(/\d{8,}/);
  });
});

describe("what leaves the team", () => {
  it("a suspended owner reads the message written for them and never the recorded reason", async () => {
    const s = await makeStore("toko-a");
    await setStoreStatus(s.op, s.storeId, { status: "suspended", reasonCode: "payment_dispute", reason: "laporan pembeli Siti", ownerMessage: "Ada laporan barang tidak dikirim." });
    const [m] = await platform.select().from(mailOutbox);
    expect(m!.textBody).toContain("Alasan: Ada laporan barang tidak dikirim.");
    expect(m!.textBody).not.toMatch(/Siti|payment_dispute/);
  });

  it("a buyer reads the general shipping message while the platform's switch is off, the seller's own form the real one", async () => {
    const off = () => Promise.reject(new DomainError("provider_off", "Mode produksi belum dibuka oleh Bukalaris."));
    await expect(providerGuard(off)).rejects.toMatchObject({ code: "provider_off", message: SHIPPING_NOT_READY_MESSAGE });
    await expect(providerGuard(off, "kunci ditolak")).rejects.toMatchObject({ message: "Mode produksi belum dibuka oleh Bukalaris." });
  });
});

describe("the billing mails that stayed off", () => {
  it("the dashboard says so once a real mail was accepted, for billing.read only", async () => {
    const op = await operatorWith("dashboard.read", "billing.read");
    const state = async () => (await consoleDashboard(op)).dunning;
    expect(await state()).toEqual({ state: "ok", data: { forgotten: false } });
    await dbMailer(platform).send({ to: "a@example.com", subject: "Uji", text: "Isi" });
    await admin.execute(sql`update mail_outbox set delivery_status = 'accepted'`);
    expect(await state()).toEqual({ state: "ok", data: { forgotten: true } });
    expect((await consoleDashboard(await operatorWith("dashboard.read"))).dunning).toEqual({ state: "hidden" });
    await admin.execute(sql`update billing_control set dunning_enabled = true`);
    expect(await state()).toEqual({ state: "ok", data: { forgotten: false } });
  });
});
