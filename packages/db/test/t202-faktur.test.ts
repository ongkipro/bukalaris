import { inspect } from "node:util";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoiceBreakdown } from "../src/billing/breakdown.ts";
import { chooseTerm } from "../src/billing/attempts.ts";
import { markApprovedInvoicePaid, requestMarkPaidApproval, requestPlanPriceApproval, setPpnSwitch } from "../src/billing/console.ts";
import { consoleInvoices } from "../src/billing/console-invoices.ts";
import { closeFaktur, exportFakturCsv, FAKTUR_EXPORT_COLUMNS, fakturOf, fakturRegister, recordFaktur, sellerFaktur } from "../src/billing/faktur.ts";
import { exportSellerInvoices, INVOICE_EXPORT_COLUMNS } from "../src/billing/export.ts";
import { DAY_MS, jakartaDate, lastDay, monthOf } from "../src/billing/period.ts";
import { effectivePlan, termOffers } from "../src/billing/plan.ts";
import { subscriptionFaktur, subscriptionInvoice } from "../src/billing/schema-billing.ts";
import { storeTaxData, submitStoreTaxData } from "../src/billing/tax-data.ts";
import { effectiveVatPolicies } from "../src/billing/vat.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { consoleDashboard } from "../src/ops/console.ts";
import { withPersonalDataAccess } from "../src/ops/console-access.ts";
import { CONSOLE_ROUTES } from "../src/ops/console-routes.ts";
import { withAffiliate, withStore } from "../src/platform/tenant.ts";
import { auditLog, mailOutbox, membership } from "../src/schema.ts";
import { companyTaxProfile, invoiceIssuer, setCompanyTaxProfile } from "../src/tax/entity-profile.ts";
import { listTaxIdentities, ownTaxIdentities } from "../src/tax/identity.ts";
import { resealTaxIdentity } from "../src/tax/reseal.ts";
import { taxEntityProfile, taxIdentity, taxPolicyVersion } from "../src/tax/schema-tax.ts";
import { unsealTaxValue } from "../src/tax/seal.ts";
import { admin, db, makeUser, platform } from "./helpers.ts";
import { billingStore, billingTestSetup, confirmedVat, operatorWith, sellerAs, setSubscription } from "./t50-fixtures.ts";

// T-202: the written form of PPN, the store's tax data, the faktur register and the list to type from. Every identifier, name and address below is made up.
billingTestSetup();
const key = () => randomBytes(32).toString("base64");
const RING = `k1:${key()}`;
beforeEach(async () => {
  vi.stubEnv("KEYRING_TAX_IDENTITY", RING);
  vi.stubEnv("IDENTITY_FINGERPRINT_KEY", `f1:${key()}`);
  await admin.execute(sql`truncate tax_identity, tax_event restart identity cascade`);
});
afterEach(() => vi.unstubAllEnvs());

const code = (p: Promise<unknown>) => p.then(() => "allowed", (e: { code?: string; cause?: { code?: string }; message?: string }) => e.cause?.code ?? e.code ?? e.message);
const NIK = "0000111122223333", NPWP = "0999888877776666";
const person = (over: Record<string, unknown> = {}) => ({ requestKey: randomUUID(), payeeClass: "individual", idKind: "nik", identifier: NIK, registeredName: "Nama Contoh Satu", registeredAddress: "Jalan Contoh Nomor 1, Kota Contoh", ...over });
const company = (over: Record<string, unknown> = {}) => person({ payeeClass: "entity", idKind: "npwp", identifier: NPWP, registeredName: "PT Contoh Dua", ...over });
const daysAgo = (n: number) => jakartaDate(new Date(Date.now() - n * DAY_MS));
const today = () => daysAgo(0);
const number = (n: number) => String(n).padStart(17, "0");

async function vatOn() {
  await confirmedVat({ rateBps: 1100, recognitionEvent: "payment_confirmed", identityKindsAccepted: ["npwp", "nik"] });
  await setPpnSwitch(await operatorWith("tax.manage"), { enabled: true, confirmed: true, reason: "keputusan pemilik" });
}
async function paid(slug: string, o: { transferDate?: string; term?: 1 | 3 | 6 | 12 } = {}) {
  const s = await billingStore(slug);
  const invoice = await chooseTerm(await s.sellerAt(), { termMonths: o.term ?? 1 });
  const [op, second] = [await operatorWith("billing.manage"), await operatorWith("billing.manage")];
  const r = await requestMarkPaidApproval(op, { invoiceId: invoice.id, storeId: s.storeId, evidence: `mutasi bank ${invoice.id}`, transferDate: o.transferDate ?? today(), reason: "dibayar lewat transfer" });
  await decideApproval(second, r.id, "approve");
  await markApprovedInvoicePaid(op, { invoiceId: invoice.id, approvalId: r.id });
  return { ...s, invoice };
}
const clerk = () => operatorWith("billing.read", "tax.manage");
const all = (view: "todo" | "done" | "all" = "all") => ({ view, page: 1 });

describe("the written form of the stored PPN", () => {
  it("is price, 11/12 of it, 12% of that and the total, for the four terms", () => {
    for (const [price, base, ppn, total] of [[125_000, 114_583, 13_750, 138_750], [360_000, 330_000, 39_600, 399_600], [690_000, 632_500, 75_900, 765_900], [1_250_000, 1_145_833, 137_500, 1_387_500]] as const) {
      expect(invoiceBreakdown({ dppIdr: price, ppnIdr: price * 0.11, totalIdr: total, ppnRateBps: 1100 })).toEqual({ priceIdr: price, baseIdr: base, rateBps: 1200, ppnIdr: ppn, totalIdr: total, legal: true });
    }
  });
  it("gives the stored 11% of the price for every price in whole hundreds up to Rp10 million, checked in whole numbers", () => {
    for (let price = 100; price <= 10_000_000; price += 100) {
      const b = invoiceBreakdown({ dppIdr: price, ppnIdr: (price / 100) * 11, totalIdr: (price / 100) * 111, ppnRateBps: 1100 });
      if (!b.legal || Math.floor((b.baseIdr * 12 + 50) / 100) !== b.ppnIdr) throw new Error(`Rp${price}`);
    }
  });
  it("leaves another rate, no PPN and an amount that does not fit as they are stored", () => {
    expect(invoiceBreakdown({ dppIdr: 100_000, ppnIdr: 12_000, totalIdr: 112_000, ppnRateBps: 1200 })).toMatchObject({ baseIdr: 100_000, rateBps: 1200, legal: false });
    expect(invoiceBreakdown({ dppIdr: 100_000, ppnIdr: 0, totalIdr: 100_000, ppnRateBps: null })).toMatchObject({ baseIdr: 100_000, rateBps: null, legal: false });
    expect(invoiceBreakdown({ dppIdr: 100_000, ppnIdr: 11_001, totalIdr: 111_001, ppnRateBps: 1100 }).legal).toBe(false);
  });
  it("a plan price outside whole hundreds is refused", async () => {
    const ask = { monthlyDppIdr: 125_000, dpp3mIdr: 360_000, dpp6mIdr: 690_000, dpp12mIdr: 1_250_000, reason: "harga baru" };
    await expect(requestPlanPriceApproval(await operatorWith("billing.manage"), { ...ask, monthlyDppIdr: 125_050 })).rejects.toThrow("kelipatan Rp100");
    await requestPlanPriceApproval(await operatorWith("billing.manage"), ask);
  });
});

describe("migrations 0054 and 0057, and the public price page", () => {
  const decision = (file: string, has: string) => readFileSync(new URL(`../drizzle/${file}.sql`, import.meta.url), "utf8").split("--> statement-breakpoint").filter((x) => x.includes(has));
  const first = async () => { for (const s of decision("0054_t197_t198_terms_vip", "Keputusan pemilik 2026-12-25")) await admin.execute(sql.raw(s)); };
  const correct = async () => { const s = decision("0057_t202_faktur_pajak", "Keputusan pemilik 2026-12-25"); expect(s).toHaveLength(1); await admin.execute(sql.raw(s[0]!)); };

  it("the policy the migration wrote is retired and one corrected version is in force, once, however often it runs", async () => {
    await first(); await correct(); await correct();
    const versions = await platform.select().from(taxPolicyVersion).orderBy(taxPolicyVersion.version);
    expect(versions).toMatchObject([
      { version: 1, status: "retired", recognitionEvent: "invoice_created" },
      { version: 2, status: "confirmed", recognitionEvent: "payment_confirmed", identityKindsAccepted: ["npwp", "nik"], brackets: [{ up_to_idr: null, rate_bps: 1100 }], baseFractionBps: 10_000, supersedesVersionId: versions[0]!.id },
    ]);
    for (const day of [today(), daysAgo(-1), daysAgo(-400)]) expect((await effectiveVatPolicies(platform, day)).map((p) => p.id)).toEqual([versions[1]!.id]);
  });
  it("a policy a person confirmed is left alone", async () => {
    const mine = await confirmedVat({ rateBps: 1100 });
    await correct();
    expect(await platform.select().from(taxPolicyVersion)).toEqual([mine]);
  });
  it("what the public pages promise is what the plan and the policy hold", async () => {
    await first(); await correct();
    const site = (await import(/* @vite-ignore */ new URL("../../../apps/web/src/components/site/plan.ts", import.meta.url).href)) as Record<string, unknown> & { BILLING_TERMS: { months: number; baseIdr: number; totalWithVatIdr: number }[] };
    const [plan, offers, [policy]] = [await effectivePlan(platform, new Date()), await termOffers(platform, new Date()), await effectiveVatPolicies(platform, today())];
    expect(offers.map((o) => [o.termMonths, o.dppIdr, o.totalIdr])).toEqual(site.BILLING_TERMS.map((t) => [t.months, t.baseIdr, t.totalWithVatIdr]));
    expect(policy!.brackets[0]!.rate_bps).toBe((site.PLAN_VAT_PERCENT as number) * 100);
    expect(policy!.brackets[0]!.rate_bps).toBe(Math.round((site.PLAN_VAT_RATE as number) * 10_000));
    expect([plan.trialDays, plan.graceDays]).toEqual([site.PLAN_TRIAL_DAYS, site.PLAN_GRACE_DAYS]);
  });
});

describe("the store's tax data", () => {
  it("the owner gives it, only the last four digits come back, and nothing readable is stored", async () => {
    const s = await billingStore("toko-a");
    expect(await storeTaxData(await s.sellerAt())).toBeNull();
    const saved = await submitStoreTaxData(await s.sellerAt(), person({ identifier: "0000 1111-2222.3333", registeredAddress: "Jalan Contoh\nNomor 1" }));
    expect(saved).toMatchObject({ payeeClass: "individual", idKind: "nik", idLast4: "3333" });
    expect(await storeTaxData(await s.sellerAt())).toEqual(saved);
    const [raw] = await admin.select().from(taxIdentity);
    expect(JSON.stringify([raw, await admin.select().from(auditLog), saved])).not.toMatch(/0000111122223333|Nama Contoh|Jalan Contoh/);
    const bound = { subjectKind: "store" as const, subjectId: s.storeId, version: 1, idKind: "nik" };
    expect(unsealTaxValue(raw!.registeredAddressSealed!, "k1", { ...bound, field: "registered_address" })).toBe("Jalan Contoh Nomor 1");
    expect(() => unsealTaxValue(raw!.registeredAddressSealed!, "k1", { ...bound, subjectId: s.storeId + 1, field: "registered_address" })).toThrow();
  });
  it("refuses 15 digits, a NIK for a company, letters and an empty name or address", async () => {
    const seller = await (await billingStore("toko-a")).sellerAt();
    for (const bad of [person({ identifier: "012345678901234" }), company({ idKind: "nik" }), person({ identifier: "00001111222233AB" }), person({ registeredName: " " }), person({ registeredAddress: "x" }), person({ storeId: 1 })]) expect(await code(submitStoreTaxData(seller, bad))).toBe("invalid");
    expect(await admin.select().from(taxIdentity)).toEqual([]);
  });
  it("the same form twice at once is one version; new data replaces the old one", async () => {
    const s = await billingStore("toko-a");
    const seller = await s.sellerAt();
    const form = person();
    const [a, b] = await Promise.all([submitStoreTaxData(seller, form), submitStoreTaxData(seller, form)]);
    expect(a).toEqual(b);
    await Promise.all([submitStoreTaxData(seller, company()), submitStoreTaxData(seller, company())]);
    expect((await admin.select().from(taxIdentity).orderBy(taxIdentity.version)).map((t) => [t.version, t.status])).toEqual([[1, "superseded"], [2, "superseded"], [3, "submitted"]]);
    expect(await storeTaxData(seller)).toMatchObject({ payeeClass: "entity", idLast4: "6666" });
  });
  it("an old form sent again after newer data is refused in words, and an error of the database never carries the sealed values", async () => {
    const seller = await (await billingStore("toko-a")).sellerAt();
    const old = person();
    await submitStoreTaxData(seller, old);
    await submitStoreTaxData(seller, company());
    expect(await code(submitStoreTaxData(seller, old))).toBe("conflict");
    expect(await storeTaxData(seller)).toMatchObject({ idLast4: "6666" });
    await admin.execute(sql`alter table tax_identity add constraint t202_refuses check (version < 3)`);
    try {
      const err = await submitStoreTaxData(seller, person()).then(() => null, (e: Error) => e);
      expect(err!.message).toMatch(/\(23514 t202_refuses\)$/);
      expect(inspect(err)).not.toMatch(/params|3333|detail/); // all a log could print
    } finally {
      await admin.execute(sql`alter table tax_identity drop constraint t202_refuses`);
    }
  });
  it("a store that can only be read still gives it", async () => {
    const s = await billingStore("toko-a");
    const past = (n: number) => new Date(Date.now() - n * DAY_MS);
    await setSubscription(s.storeId, { trialEndsAt: past(30), status: "suspended", pastDueAt: past(30), graceEndsAt: past(20) });
    const seller = await s.sellerAt();
    expect(seller.billing.writable).toBe(false);
    expect(await submitStoreTaxData(seller, person())).toMatchObject({ idLast4: "3333" });
  });
  it("staff neither read nor write it, by the service and by the database", async () => {
    const s = await billingStore("toko-a");
    const staffId = await makeUser("staff");
    await admin.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    const staff = await sellerAs(staffId, s.storeId);
    expect(await code(submitStoreTaxData(staff, person()))).toBe("forbidden");
    expect(await code(storeTaxData(staff))).toBe("forbidden");
    const submit = (storeId: number, actor: string) => code(withStore(db, storeId, (tx) => tx.execute(sql`select store_tax_identity_submit(1, 'individual', 'nik', 'a.b.c', 'k1', '0000', 'x', 'f1', 'a.b.c', 'a.b.c', ${randomUUID()}, ${actor})`)));
    expect(await submit(s.storeId, staffId)).toBe("42501");
    expect(await submit((await billingStore("toko-b")).storeId, s.ownerId)).toBe("42501"); // the owner of another store
    expect(await code(db.execute(sql`select store_tax_identity_submit(1, 'individual', 'nik', 'a.b.c', 'k1', '0000', 'x', 'f1', 'a.b.c', 'a.b.c', 'r', ${s.ownerId})`))).toBe("42501"); // no store at all
  });
  it("no other store and no affiliate sees it, and the app role reads no sealed column", async () => {
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    await submitStoreTaxData(await a.sellerAt(), person());
    expect(await storeTaxData(await b.sellerAt())).toBeNull();
    expect(await withStore(db, a.storeId, (tx) => tx.execute(sql`select id from tax_identity`))).toHaveLength(0); // the table itself, even in the own store
    expect(await withAffiliate(db, a.storeId, (tx) => tx.execute(sql`select id from tax_identity`))).toHaveLength(0);
    expect(await ownTaxIdentities({ affiliateId: a.storeId, userId: "x", exec: db })).toEqual([]);
    expect(await listTaxIdentities(await operatorWith("tax.read"))).toEqual([]); // the operators' list of affiliates
    expect(await code(withStore(db, a.storeId, (tx) => tx.execute(sql`select registered_address_sealed from tax_identity`)))).toBe("42501");
    expect(await code(db.insert(taxIdentity).values({ subjectKind: "store", storeId: b.storeId, version: 1, payeeClass: "individual", idKind: "nik", idLast4: "0000", clientRequestKey: "x" }))).toBe("42501");
  });
  it("a new key re-seals the address with the rest", async () => {
    const s = await billingStore("toko-a");
    const { id } = await submitStoreTaxData(await s.sellerAt(), person());
    vi.stubEnv("KEYRING_TAX_IDENTITY", `k2:${key()},${RING}`);
    await admin.execute(sql`alter table tax_identity add constraint t202_refuses check (id_key_version <> 'k2')`);
    try {
      const err = await resealTaxIdentity(platform, id).then(() => null, (e: Error) => e);
      expect(err!.message).toMatch(/\(23514 t202_refuses\)$/);
      expect(inspect(err)).not.toMatch(/params|detail/); // the sealed values are parameters, and the failing row is the detail
    } finally {
      await admin.execute(sql`alter table tax_identity drop constraint t202_refuses`);
    }
    expect(await resealTaxIdentity(platform, id)).toBe(true);
    const [raw] = await admin.select().from(taxIdentity);
    expect(unsealTaxValue(raw!.registeredAddressSealed!, "k2", { subjectKind: "store", subjectId: s.storeId, version: 1, idKind: "nik", field: "registered_address" })).toBe("Jalan Contoh Nomor 1, Kota Contoh");
  });
});

describe("the faktur register", () => {
  it("holds paid invoices with PPN only, late ones first, due on the 20th of the month after the money", async () => {
    const plain = await paid("tanpa-ppn");
    await vatOn();
    const fresh = await paid("baru");
    const old = await paid("lama", { transferDate: daysAgo(75) });
    const open = await billingStore("belum-bayar");
    await chooseTerm(await open.sellerAt(), { termMonths: 1 });
    await submitStoreTaxData(await fresh.sellerAt(), person());
    const r = await fakturRegister(await operatorWith("billing.read"), all("todo"));
    expect(r.rows.map((x) => [x.storeId, x.late, x.state, x.identityId === null])).toEqual([[old.storeId, true, "none", true], [fresh.storeId, false, "none", false]]);
    expect(r).toMatchObject({ late: 1, oldest: daysAgo(75), counts: { todo: 2, done: 0, all: 2 } });
    const [y, m] = daysAgo(75).split("-").map(Number) as [number, number];
    expect(r.rows[0]).toMatchObject({ paidOn: daysAgo(75), dueOn: `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-20` });
    expect(await fakturOf(await operatorWith("billing.read"), plain.invoice.id)).toBeNull();
    expect(await code(fakturRegister(await operatorWith("tax.manage"), all()))).toBe("forbidden");
  });

  it("records a number and a date once, also when sent twice at once; the seller sees both, another store and the reason column do not come along", async () => {
    await vatOn();
    const [a, b] = [await paid("toko-a"), await paid("toko-b")];
    const op = await clerk();
    const form = { invoiceId: a.invoice.id, fakturNumber: "0400.0000-0000 00001", fakturDate: today(), identityId: null };
    const both = await Promise.all([code(recordFaktur(op, form)), code(recordFaktur(op, form))]);
    expect(both.sort()).toEqual(["allowed", "faktur_exists"]);
    expect(await sellerFaktur(db, a.storeId, a.invoice.id)).toEqual({ fakturNumber: "04000000000000001", fakturDate: today() });
    expect(await sellerFaktur(db, b.storeId, a.invoice.id)).toBeNull();
    expect(await withStore(db, b.storeId, (tx) => tx.execute(sql`select invoice_id from subscription_faktur`))).toHaveLength(0);
    expect(await code(withStore(db, a.storeId, (tx) => tx.execute(sql`select recorded_by from subscription_faktur`)))).toBe("42501");
    expect(await code(recordFaktur(op, { ...form, invoiceId: b.invoice.id }))).toBe("faktur_exists"); // the number of another record
    expect(await admin.select().from(auditLog).where(eq(auditLog.action, "billing.faktur.record"))).toMatchObject([{ actorUserId: op.userId, subjectId: a.invoice.id, actorCapability: "tax.manage" }]);
  });

  it("refuses a wrong number, a date ahead or before both the invoice and the money, a store's data that changed, and an invoice that needs none", async () => {
    const plain = await paid("tanpa-ppn");
    await vatOn();
    const s = await paid("toko-a", { transferDate: daysAgo(5) });
    const op = await clerk();
    const form = { invoiceId: s.invoice.id, fakturNumber: number(1), fakturDate: daysAgo(5), identityId: null };
    expect(await code(recordFaktur(op, { ...form, fakturNumber: "1234567890123456" }))).toBe("invalid");
    expect(await code(recordFaktur(op, { ...form, fakturDate: daysAgo(-1) }))).toBe("invalid");
    expect(await code(recordFaktur(op, { ...form, fakturDate: daysAgo(6) }))).toBe("invalid");
    expect(await code(recordFaktur(op, { ...form, invoiceId: plain.invoice.id }))).toBe("not_found");
    await submitStoreTaxData(await s.sellerAt(), person());
    expect(await code(recordFaktur(op, form))).toBe("identity_changed");
    await recordFaktur(op, { ...form, identityId: (await storeTaxData(await s.sellerAt()))!.id });
    // T-203: the console's search finds the invoice by that number and by the bank reference it was paid with, and by nothing of another store.
    const [settled] = await admin.select({ ref: subscriptionInvoice.settlementRef }).from(subscriptionInvoice).where(eq(subscriptionInvoice.id, s.invoice.id));
    for (const q of [form.fakturNumber, settled!.ref!]) expect((await consoleInvoices(op, { q })).invoices.map((i) => i.id)).toEqual([s.invoice.id]);
  });

  it("T-205: mails the owners the numbers and the link once, never the tax identity, and nothing for a refused record", async () => {
    await vatOn();
    const s = await paid("toko-a");
    await submitStoreTaxData(await s.sellerAt(), person());
    const op = await clerk();
    const form = { invoiceId: s.invoice.id, fakturNumber: number(77), fakturDate: today(), identityId: (await storeTaxData(await s.sellerAt()))!.id };
    const sent = () => admin.select({ to: mailOutbox.toEmail, text: mailOutbox.textBody }).from(mailOutbox).where(sql`${mailOutbox.subject} like 'Faktur pajak%' and ${mailOutbox.textBody} like ${`%${s.invoice.id}%`}`);
    expect(await code(recordFaktur(op, { ...form, identityId: null }))).toBe("identity_changed");
    expect(await sent()).toEqual([]);
    await recordFaktur(op, form);
    expect(await code(recordFaktur(op, form))).toBe("faktur_exists");
    const [m, ...rest] = await sent();
    expect(rest).toEqual([]);
    for (const part of [s.invoice.number, number(77), `/seller/billing/invoices/${s.invoice.id}`]) expect(m!.text).toContain(part);
    expect(m!.text).toContain(`Tanggal faktur: ${new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "UTC" }).format(new Date(form.fakturDate))}\n`);
    expect(m!.text).not.toMatch(new RegExp(`${NIK}|Nama Contoh|Jalan Contoh`));
  });

  it("cancelled, then replaced, then recorded again: nothing is overwritten and the last one counts", async () => {
    await vatOn();
    const s = await paid("toko-a");
    const op = await clerk();
    const record = (n: number) => recordFaktur(op, { invoiceId: s.invoice.id, fakturNumber: number(n), fakturDate: today(), identityId: null });
    const issued = async () => (await fakturOf(op, s.invoice.id))!.history[0]!.id;
    await record(1);
    const first = await issued();
    expect(await code(closeFaktur(op, { fakturId: first, outcome: "cancelled", reason: "x" }))).toBe("invalid");
    await closeFaktur(op, { fakturId: first, outcome: "cancelled", reason: "nama pembeli salah" });
    expect(await code(closeFaktur(op, { fakturId: first, outcome: "replaced", reason: "nama pembeli salah" }))).toBe("not_found");
    expect((await fakturRegister(op, all("todo"))).rows).toMatchObject([{ state: "cancelled" }]);
    expect(await sellerFaktur(db, s.storeId, s.invoice.id)).toBeNull();
    expect(await code(record(1))).toBe("faktur_exists");
    await record(2);
    await closeFaktur(op, { fakturId: await issued(), outcome: "replaced", reason: "alamat pembeli pindah" });
    expect((await fakturOf(op, s.invoice.id))!.row.state).toBe("replaced");
    await record(3);
    expect((await fakturOf(op, s.invoice.id))!.history.map((f) => [f.fakturNumber, f.status, f.endReason])).toEqual([[number(3), "issued", null], [number(2), "replaced", "alamat pembeli pindah"], [number(1), "cancelled", "nama pembeli salah"]]);
    expect((await fakturRegister(op, all("done"))).total).toBe(1);
  });

  it("the database holds the same rules for the platform role", async () => {
    const plain = await paid("tanpa-ppn");
    await vatOn();
    const [a, b] = [await paid("toko-a"), await paid("toko-b")];
    await submitStoreTaxData(await b.sellerAt(), person());
    const other = (await storeTaxData(await b.sellerAt()))!.id;
    const row = { storeId: a.storeId, invoiceId: a.invoice.id, fakturNumber: number(1), fakturDate: today(), recordedBy: "x" };
    const insert = (over: Partial<typeof subscriptionFaktur.$inferInsert>) => code(platform.insert(subscriptionFaktur).values({ ...row, ...over }));
    expect(await insert({ storeId: plain.storeId, invoiceId: plain.invoice.id })).toBe("23514");
    expect(await insert({ storeId: b.storeId })).toBe("23514");
    expect(await insert({ taxIdentityId: other })).toBe("23514");
    expect(await insert({ fakturDate: daysAgo(-1) })).toBe("23514");
    expect(await insert({ fakturNumber: "1" })).toBe("23514");
    expect(await insert({})).toBe("allowed");
    expect(await insert({ fakturNumber: number(2) })).toBe("23505");
    expect(await code(platform.execute(sql`update subscription_faktur set faktur_number = ${number(9)}`))).toBe("42501");
    expect(await code(admin.execute(sql`update subscription_faktur set faktur_number = ${number(9)}`))).toBe("23514");
    expect(await code(admin.execute(sql`delete from subscription_faktur`))).toBe("42501");
  });

  it("data a faktur was made with cannot be erased", async () => {
    await vatOn();
    const s = await paid("toko-a");
    const { id } = await submitStoreTaxData(await s.sellerAt(), person());
    await recordFaktur(await clerk(), { invoiceId: s.invoice.id, fakturNumber: number(1), fakturDate: today(), identityId: id });
    const erase = () => code(platform.execute(sql`update tax_identity set status = 'withdrawn', id_sealed = null, registered_name_sealed = null, registered_address_sealed = null, id_key_version = null, id_fingerprint = null, fingerprint_key_id = null where id = ${id}`));
    expect(await erase()).toBe("23514");
    await submitStoreTaxData(await s.sellerAt(), company());
    expect(await erase()).toBe("23514");
  });
  it("an erasure during the recording waits and is refused; erased data is not recorded", async () => {
    await vatOn();
    const s = await paid("toko-a");
    const { id } = await submitStoreTaxData(await s.sellerAt(), person());
    const row = { storeId: s.storeId, invoiceId: s.invoice.id, fakturNumber: number(1), fakturDate: today(), taxIdentityId: id, recordedBy: "x" };
    const erase = () => code(platform.execute(sql`update tax_identity set status = 'withdrawn', id_sealed = null, registered_name_sealed = null, registered_address_sealed = null, id_key_version = null, id_fingerprint = null, fingerprint_key_id = null where id = ${id}`));
    let erased: Promise<unknown>;
    await platform.transaction(async (tx) => {
      await tx.insert(subscriptionFaktur).values(row);
      erased = erase();
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(await erased!).toBe("23514");
    await admin.execute(sql`truncate subscription_faktur`);
    expect(await erase()).toBe("allowed");
    expect(await code(platform.insert(subscriptionFaktur).values(row))).toBe("23514");
  });

  it("writing needs tax.manage; reading and managing bills is not enough", async () => {
    await vatOn();
    const s = await paid("toko-a");
    const op = await operatorWith("billing.read", "billing.manage", "tax.read");
    expect(await code(recordFaktur(op, { invoiceId: s.invoice.id, fakturNumber: number(1), fakturDate: today(), identityId: null }))).toBe("forbidden");
    expect(await code(closeFaktur(op, { fakturId: 1, outcome: "cancelled", reason: "alasan contoh" }))).toBe("forbidden");
    expect(await code(exportFakturCsv(op, { from: daysAgo(30), to: today(), reason: "faktur masa ini" }))).toBe("forbidden");
    expect(await code(setCompanyTaxProfile(op, { legalName: "x", npwp: "", pkpSince: "", registeredAddress: "", reason: "alasan contoh" }))).toBe("forbidden");
    expect(CONSOLE_ROUTES.find((r) => r.path === "/admin/billing/faktur/export")!.capabilities).toEqual(["tax.manage"]);
  });
});

describe("the list to type from", () => {
  const events = async (actor: string) => (await admin.execute(sql`select actor_user_id, purpose_code, access_level, field_class, target_id, reason from personal_data_access_event where actor_user_id = ${actor}`)) as unknown as Record<string, unknown>[];

  it("holds every invoice paid in the range that still needs a faktur, with whole numbers a spreadsheet leaves alone; the access and the download are written down", async () => {
    await vatOn();
    const a = await paid("toko-a", { transferDate: daysAgo(3) });
    const b = await paid("toko-b", { transferDate: daysAgo(2), term: 3 });
    const none = await paid("toko-c");
    const done = await paid("toko-d");
    await paid("toko-e", { transferDate: daysAgo(40) });
    await submitStoreTaxData(await a.sellerAt(), person({ registeredName: "=HYPERLINK(1)", registeredAddress: 'Jalan "Contoh", Nomor 1' }));
    await submitStoreTaxData(await b.sellerAt(), company());
    const op = await clerk();
    await recordFaktur(op, { invoiceId: done.invoice.id, fakturNumber: number(1), fakturDate: today(), identityId: null });
    const out = await exportFakturCsv(op, { from: daysAgo(3), to: today(), reason: "faktur masa ini" });
    const lines = out.csv.replace("\uFEFF", "").trimEnd().split("\r\n");
    expect(out.rows).toBe(3);
    expect(lines[0]).toBe(FAKTUR_EXPORT_COLUMNS.map((c) => `"${c}"`).join(","));
    const cells = (l: string) => l.slice(1, -1).split('","');
    expect(cells(lines[1]!)).toEqual([a.invoice.number, daysAgo(3), expect.stringMatching(/-20$/), "'04", "Toko toko-a", "perorangan", "NIK", `'${NIK}`, "'=HYPERLINK(1)", 'Jalan ""Contoh"", Nomor 1', expect.stringMatching(/^Langganan Bukalaris 1 bulan, /), "125000", "114583", "12", "13750", "138750", ""]);
    expect(cells(lines[2]!)).toEqual(expect.arrayContaining(["badan usaha", "NPWP", `'${NPWP}`, "PT Contoh Dua", "360000", "330000", "39600", "399600"]));
    expect(cells(lines[3]!)[0]).toBe(none.invoice.number);
    expect(lines[3]).toContain("Penjual belum mengisi data pajak");
    expect(await events(op.userId)).toMatchObject([{ actor_user_id: op.userId, purpose_code: "tax_filing_export", access_level: "export", field_class: "tax_identity", target_id: `${daysAgo(3)}..${today()}`, reason: "faktur masa ini" }]);
    expect(await admin.select().from(auditLog).where(and(eq(auditLog.action, "billing.faktur.export"), eq(auditLog.actorUserId, op.userId)))).toMatchObject([{ accessLevel: "export", reason: expect.stringContaining('"rows":3') }]);
  });

  it("says when an earlier faktur was cancelled, or replaced and only its new number is missing", async () => {
    await vatOn();
    const op = await clerk();
    for (const [i, outcome] of (["cancelled", "replaced"] as const).entries()) {
      const s = await paid(`toko-${i}`, { transferDate: daysAgo(2 - i) });
      await recordFaktur(op, { invoiceId: s.invoice.id, fakturNumber: number(i + 1), fakturDate: today(), identityId: null });
      await closeFaktur(op, { fakturId: (await fakturOf(op, s.invoice.id))!.history[0]!.id, outcome, reason: "alasan contoh" });
    }
    const lines = (await exportFakturCsv(op, { from: daysAgo(3), to: today(), reason: "faktur masa ini" })).csv.trimEnd().split("\r\n");
    expect(lines[1]).toContain(`"Faktur ${number(1)} dibatalkan; Penjual belum mengisi data pajak"`);
    expect(lines[2]).toContain(`"Faktur ${number(2)} diganti: catat nomor penggantinya, jangan buat lagi; Penjual`);
  });

  it("no reason, no range, no capability or another purpose: no value and no access event", async () => {
    const op = await clerk();
    const ask = { from: daysAgo(3), to: today(), reason: "faktur masa ini" };
    for (const bad of [{ ...ask, reason: "" }, { ...ask, from: daysAgo(-1) }, { ...ask, from: daysAgo(400) }, { ...ask, to: "kemarin" }]) expect(await code(exportFakturCsv(op, bad))).toBe("invalid");
    expect(await code(withPersonalDataAccess(op, { capability: "tax.manage", targetKind: "x", targetId: "1", fieldClass: "tax_identity", purposeCode: "support_case", caseId: "c", reason: "r", accessLevel: "full", expiresAt: new Date(Date.now() + 1000) }, async () => 1))).toBe("purpose_not_allowed");
    expect(await events(op.userId)).toEqual([]);
  });
});

describe("the month of the register", () => {
  /** A paid invoice of the store with its own amounts, settled at `paidAt`; `transferDate` as the operator recorded it. The guards are skipped: they allow no date of long ago. */
  async function settled(storeId: number, planId: number, n: number, o: { paidAt: string; transferDate?: string; price: number; faktur?: boolean }) {
    const ppn = (o.price / 100) * 11;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      const [i] = await tx.execute<{ id: string }>(sql`insert into subscription_invoice (store_id, number, period_index, term_months, period_start, period_end, kind, status, plan_id, dpp_idr, ppn_enabled, ppn_rate_bps, tax_policy_version_id, tax_type_code, tax_category_code, ppn_idr, total_idr, due_at, paid_at, source, settlement_source, settlement_ref, settled_by, created_by, coverage_applied_at)
        values (${storeId}, ${`SUB-T222${String(n).padStart(8, "0")}`}, ${n}, 1, date '2026-01-01' + ${n}::int, date '2026-02-01' + ${n}::int, 'subscription', 'paid', ${planId}, ${o.price}, true, 1100, (select id from tax_policy_version limit 1), 'vat_output', 'subscription', ${ppn}, ${o.price + ppn}, ${o.paidAt}, ${o.paidAt}, 'cron', 'bookkeeping', ${`ref-${n}`}, 'op', 'system:billing', ${o.paidAt}) returning id`);
      if (o.transferDate) await tx.execute(sql`insert into subscription_event (store_id, invoice_id, kind, actor, from_status, to_status, detail) values (${storeId}, ${i!.id}, 'invoice_marked_paid', 'op', 'pending', 'paid', ${JSON.stringify({ transferDate: o.transferDate })}::jsonb)`);
      if (o.faktur) await tx.execute(sql`insert into subscription_faktur (store_id, invoice_id, faktur_number, faktur_date, recorded_by) values (${storeId}, ${i!.id}, ${number(n)}, '2026-03-01', 'op')`);
    });
  }
  const setup = async () => { await vatOn(); const s = await billingStore("toko-a"); return { storeId: s.storeId, planId: (await effectivePlan(platform, new Date())).id, op: await operatorWith("billing.read") }; };

  it("a transfer of 31 December recorded on 2 January is December's, and without a transfer date the WIB day decides, not the UTC one", async () => {
    const { storeId, planId, op } = await setup();
    await settled(storeId, planId, 1, { paidAt: "2026-01-02T03:00:00Z", transferDate: "2025-12-31", price: 100_000 });
    await settled(storeId, planId, 2, { paidAt: "2025-12-31T16:59:59Z", price: 200_000 }); // 31 December 23:59:59 WIB
    await settled(storeId, planId, 3, { paidAt: "2025-12-31T17:00:00Z", price: 400_000 }); // 1 January 00:00 WIB, still December in UTC
    await settled(storeId, planId, 4, { paidAt: "2026-01-31T16:59:59Z", price: 800_000, faktur: true });
    await settled(storeId, planId, 5, { paidAt: "2026-01-31T17:00:00Z", price: 1_600_000, faktur: true });
    const of = async (month: unknown, view: "todo" | "done" | "all" = "all") => { const r = await fakturRegister(op, { view, page: 1, month }); return [r.month, r.sum.priceIdr, r.rows.map((x) => x.number.slice(-1)).sort().join("")]; };
    expect(await of("2025-12")).toEqual(["2025-12", 300_000, "12"]);
    expect(await of("2026-01")).toEqual(["2026-01", 1_200_000, "34"]);
    expect(await of("2026-01", "done")).toEqual(["2026-01", 800_000, "4"]);
    expect(await of("2026-02")).toEqual(["2026-02", 1_600_000, "5"]);
    expect(await of("2026-03")).toEqual(["2026-03", 0, ""]);
    expect(await of("2026-01", "todo")).toEqual([null, 700_000, "123"]); // work to do is never hidden behind a month
    const r = await fakturRegister(op, { view: "all", page: 1, month: "2026-01" });
    expect(r).toMatchObject({ months: ["2026-02", "2026-01", "2025-12"], ever: 5, counts: { todo: 3, done: 1, all: 2 }, sum: { priceIdr: 1_200_000, ppnIdr: 132_000, totalIdr: 1_332_000 } });
    for (const bad of [undefined, "", "2026-13", "2026-00", "2026-1", "0000-01", "9999-12", "2026-01-01", "2026-01' or 1=1", ["2026-01"], 202601]) { expect(monthOf(bad)).toBeNull(); expect(await of(bad)).toEqual([null, 3_100_000, "12345"]); }
  });

  it("the sum is of the whole filter, also over more than one page", async () => {
    const { storeId, planId, op } = await setup();
    for (let n = 1; n <= 30; n++) await settled(storeId, planId, n, { paidAt: "2026-01-10T03:00:00Z", price: n * 1_000 });
    await settled(storeId, planId, 31, { paidAt: "2026-02-10T03:00:00Z", price: 5_000_000 });
    const pages = [await fakturRegister(op, { view: "all", page: 1, month: "2026-01" }), await fakturRegister(op, { view: "all", page: 2, month: "2026-01" })];
    expect(pages.map((p) => [p.rows.length, p.pages, p.total])).toEqual([[25, 2, 30], [5, 2, 30]]);
    for (const p of pages) expect(p.sum).toEqual({ priceIdr: 465_000, ppnIdr: 51_150, totalIdr: 516_150 });
    const rows = pages.flatMap((p) => p.rows);
    expect([rows.reduce((n, r) => n + r.dppIdr, 0), rows.reduce((n, r) => n + r.ppnIdr, 0), rows.reduce((n, r) => n + r.totalIdr, 0)]).toEqual([465_000, 51_150, 516_150]);
  });

  it("the Owner home counts this month by the same day as the register", async () => {
    const { storeId, planId } = await setup();
    const month = today().slice(0, 7), lastMonth = lastDay(`${month}-01`), now = new Date().toISOString();
    await settled(storeId, planId, 1, { paidAt: now, transferDate: lastMonth, price: 100_000 });
    await settled(storeId, planId, 2, { paidAt: now, transferDate: `${month}-01`, price: 200_000 });
    await settled(storeId, planId, 3, { paidAt: now, price: 400_000 });
    const op = await operatorWith("dashboard.read", "billing.read", "tax.read");
    const r = await fakturRegister(op, { view: "all", page: 1, month });
    expect(r.sum).toEqual({ priceIdr: 600_000, ppnIdr: 66_000, totalIdr: 666_000 });
    expect((await consoleDashboard(op)).revenue).toMatchObject({ state: "ok", data: { paid: { count: r.total, dppIdr: r.sum.priceIdr }, ppn: { paidIdr: r.sum.ppnIdr } } });
  });
});

describe("the seller's invoice CSV", () => {
  it("has the figures of the invoice and the faktur list, the last day of the period and the words of the page", async () => {
    await vatOn();
    const s = await paid("toko-a", { term: 3 });
    const words = { kind: () => "Langganan", status: (v: string) => ({ paid: "Lunas" })[v] ?? v, source: () => "Transfer bank", voidReason: () => "tidak dipakai" };
    const { csv } = await exportSellerInvoices(await s.sellerAt(), { from: today(), to: today() }, words);
    const [head, row] = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((l) => l.slice(1, -1).split('","'));
    expect(head).toEqual([...INVOICE_EXPORT_COLUMNS]);
    const cell = Object.fromEntries(head!.map((h, i) => [h, row![i]]));
    const [stored] = await platform.select().from(subscriptionInvoice).where(eq(subscriptionInvoice.id, s.invoice.id));
    const b = invoiceBreakdown(stored!);
    expect(b).toMatchObject({ priceIdr: 360_000, baseIdr: 330_000, rateBps: 1200, ppnIdr: 39_600, totalIdr: 399_600 });
    expect(cell).toMatchObject({ harga: String(b.priceIdr), dpp_nilai_lain: String(b.baseIdr), tarif_persen: "12", ppn: String(b.ppnIdr), total: String(b.totalIdr) });
    expect(cell).toMatchObject({ nomor_tagihan: stored!.number, jenis: "Langganan", status: "Lunas", cara_bayar: "Transfer bank", alasan_batal: "", periode_mulai: stored!.periodStart, periode_sampai: lastDay(stored!.periodEnd), lama_bulan: "3" });
    const list = (await exportFakturCsv(await clerk(), { from: today(), to: today(), reason: "membuat faktur" })).csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((l) => l.slice(1, -1).split('","'));
    for (const c of ["nomor_tagihan", "harga", "dpp_nilai_lain", "tarif_persen", "ppn", "total"]) expect(cell[c], c).toBe(list[1]![list[0]!.indexOf(c)]);
  });
  it("the last day of a period is the day before its stored end", () => {
    expect(["2026-03-01", "2028-03-01", "2027-01-01", "2026-05-15"].map(lastDay)).toEqual(["2026-02-28", "2028-02-29", "2026-12-31", "2026-05-14"]);
  });
});

describe("the company behind the faktur", () => {
  afterEach(async () => {
    await admin.execute(sql`truncate tax_entity_profile cascade`);
    await admin.execute(sql`insert into tax_setting (version, effective_from, reason) values (1, 'epoch', 'startup')`);
  });
  it("is empty until it is filled in; the NPWP is sealed, shown as four digits and kept when the field is left empty", async () => {
    const op = await clerk();
    expect(await companyTaxProfile(op)).toEqual({ legalName: null, npwp: false, pkpSince: null, registeredAddress: null });
    const form = { legalName: "CV Contoh Tiga", npwp: "", pkpSince: "", registeredAddress: "", reason: "mengisi sebagian" };
    await setCompanyTaxProfile(op, form);
    expect(await companyTaxProfile(op)).toEqual({ legalName: "CV Contoh Tiga", npwp: false, pkpSince: null, registeredAddress: null });
    expect(await code(setCompanyTaxProfile(op, { ...form, npwp: "123" }))).toBe("invalid");
    await setCompanyTaxProfile(op, { ...form, npwp: NPWP, pkpSince: "2020-01-02" });
    await setCompanyTaxProfile(op, { ...form, registeredAddress: "Jalan Contoh Nomor 3", pkpSince: "2020-01-02" });
    expect(await companyTaxProfile(op)).toEqual({ legalName: "CV Contoh Tiga", npwp: { last4: "6666" }, pkpSince: "2020-01-02", registeredAddress: "Jalan Contoh Nomor 3" });
    expect(JSON.stringify(await admin.select().from(taxEntityProfile))).not.toContain(NPWP);
  });
  it("the app role gets the newest name and address for the printed invoice, nothing else, and does not read the table", async () => {
    expect(await invoiceIssuer(db)).toEqual({ legalName: null, registeredAddress: null });
    const op = await clerk();
    const form = { legalName: "CV Contoh Tiga", npwp: NPWP, pkpSince: "2020-01-02", registeredAddress: "Jalan Contoh Nomor 3", reason: "mengisi data" };
    await setCompanyTaxProfile(op, form);
    expect(await invoiceIssuer(db)).toEqual({ legalName: "CV Contoh Tiga", registeredAddress: "Jalan Contoh Nomor 3" });
    await setCompanyTaxProfile(op, { ...form, npwp: "", legalName: "CV Contoh Empat", registeredAddress: "" });
    expect(await invoiceIssuer(db)).toEqual({ legalName: "CV Contoh Empat", registeredAddress: null }); // the newest version whole, never a field of an older one
    expect([...(await db.execute(sql`select * from invoice_issuer()`))]).toEqual([{ legal_name: "CV Contoh Empat", registered_address: null }]);
    for (const what of ["*", "legal_name", "npwp_sealed"]) expect(await code(db.execute(sql`select ${sql.raw(what)} from tax_entity_profile`)), what).toBe("42501");
    expect(await code(platform.execute(sql`select * from invoice_issuer()`))).toBe("42501");
  });
  it("two saves at once: one stands and the other is told, and an error of the database carries none of the values", async () => {
    const op = await clerk();
    const form = { legalName: "CV Contoh Tiga", npwp: NPWP, pkpSince: "", registeredAddress: "Jalan Contoh Nomor 3", reason: "mengisi data" };
    let second: Promise<unknown>;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`insert into tax_entity_profile (version, effective_from, pkp_status) values (1, now(), 'unknown')`);
      second = code(setCompanyTaxProfile(op, form)); // reads no version yet, then waits for the unique one
      await new Promise((r) => setTimeout(r, 500));
    });
    expect(await second!).toBe("conflict");
    await admin.execute(sql`alter table tax_entity_profile add constraint t202_refuses check (version < 2)`);
    try {
      const err = await setCompanyTaxProfile(op, form).then(() => null, (e: Error) => e);
      expect(err!.message).toMatch(/\(23514 t202_refuses\)$/);
      expect(inspect(err)).not.toMatch(/params|detail|CV Contoh|6666/);
    } finally {
      await admin.execute(sql`alter table tax_entity_profile drop constraint t202_refuses`);
    }
  });
});
