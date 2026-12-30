import { consoleInvoices } from "../src/billing/console-invoices.ts";
import { sql, type SQL } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ensureSubscriptionInvoice } from "../src/billing/invoices.ts";
import { grantComp, markInvoicePaidByTransfer, requestMarkPaidApproval, setPpnSwitch, voidInvoiceAsOperator } from "../src/billing/console.ts";
import { jakartaDate } from "../src/billing/period.ts";
import { moveCase, openCase } from "../src/ops/accounts-governance-cases.ts";
import { acknowledgeRisk } from "../src/ops/accounts-governance-stores.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { consoleDashboard } from "../src/ops/console.ts";
import { JOB_PRIORITIES, job } from "../src/ops/jobs/schema-jobs.ts";
import { setStoreStatus } from "../src/platform/platform.ts";
import { admin, platform } from "./helpers.ts";
import { approved, billingStore, billingTestSetup, confirmedVat, operatorWith, setSubscription } from "./t50-fixtures.ts";

// T-157: the SA-14 cards whose sources exist now: subscription revenue of the month in WIB (BILL-7, D-73), open cases with the
// oldest, the open store risk flags of the SA-18 queue, the stores by billing state and the outbox backlog.

billingTestSetup();

/** A fixture rewrite of history (a row from last month); the guard triggers are skipped for this one statement only. */
async function rewrite(statement: SQL) {
  await admin.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(statement);
  });
}
const lastMonth = sql`(date_trunc('month', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta') - interval '1 day'`;

async function stores(...slugs: string[]) {
  const out = [];
  for (const slug of slugs) out.push(await billingStore(slug));
  return out;
}
async function invoiceFor(storeId: number) {
  const r = await ensureSubscriptionInvoice(platform, { storeId, source: "operator", actor: "op", periodIndex: 0 });
  if (r.kind !== "invoice") throw new Error("expected invoice");
  return r.invoice;
}

describe("dashboard (SA-14): subscription revenue of the month, open cases, open risk flags", () => {
  it("invoiced counts this month's non-void subscription invoices, paid counts this month's payments; comp, void and last month stay out; PPN is apart and needs a tax capability", async () => {
    await confirmedVat();
    await setPpnSwitch(await operatorWith("tax.manage"), { enabled: true, confirmed: true, reason: "tarif sudah dikonfirmasi pemilik" });
    const requester = await operatorWith("billing.read", "billing.manage");
    const approver = await operatorWith("billing.manage");
    const markPaid = async (storeId: number, invoiceId: string, transferDate = jakartaDate(new Date())) => {
      const evidence = `transfer bank uji ${invoiceId}`;
      const input = { invoiceId, storeId, evidence, transferDate, reason: "dibayar lewat transfer" };
      const { id: approvalId } = await requestMarkPaidApproval(requester, input);
      await decideApproval(approver, approvalId, "approve");
      await markInvoicePaidByTransfer(requester, { ...input, approvalId });
    };
    const [a, b, c, d, e, f, g] = await stores("toko-a", "toko-b", "toko-c", "toko-d", "toko-e", "toko-f", "toko-g");

    const issuedEarlier = await invoiceFor(a!.storeId); // issued last month, paid this month: paid only
    await rewrite(sql`update subscription_invoice set created_at = ${lastMonth} where id = ${issuedEarlier.id}`);
    await markPaid(a!.storeId, issuedEarlier.id);
    const pending = await invoiceFor(b!.storeId); // issued this month, not paid: invoiced only
    const paidNow = await invoiceFor(c!.storeId); // issued and paid this month: both
    await markPaid(c!.storeId, paidNow.id);
    const voided = await invoiceFor(d!.storeId); // void: neither
    await voidInvoiceAsOperator(requester, { invoiceId: voided.id, storeId: d!.storeId, reason: "nominal salah, terbit ulang" });
    const requestKey = "comp-t157-toko-e"; // comp: a Rp0 grant, never revenue
    const compApproval = await approved(requester, approver, { actionKey: "billing.comp", targetKind: "store", targetId: String(e!.storeId), payload: { storeId: e!.storeId, periodIndex: 0, requestKey } });
    await grantComp(requester, { approvalId: compApproval, storeId: e!.storeId, periodIndex: 0, requestKey, reason: "kompensasi gangguan layanan" });
    const old = await invoiceFor(f!.storeId); // issued and paid last month: neither
    await markPaid(f!.storeId, old.id, "2026-10-28");
    await rewrite(sql`update subscription_invoice set created_at = ${lastMonth}, paid_at = ${lastMonth} where id = ${old.id}`);
    const late = await invoiceFor(g!.storeId); // the money came last month and is recorded only now: invoiced, not paid this month
    await markPaid(g!.storeId, late.id, new Date(Date.parse(`${jakartaDate(new Date()).slice(0, 8)}01`) - 86_400_000).toISOString().slice(0, 10));
    expect(pending.ppnIdr).toBeGreaterThan(0); // the fixture really carries PPN, so a PPN/DPP mix-up shows

    const viewer = await operatorWith("dashboard.read", "billing.read");
    const plain = await consoleDashboard(viewer);
    expect(plain.revenue).toMatchObject({
      state: "ok",
      data: { invoiced: { count: 3, dppIdr: pending.dppIdr + paidNow.dppIdr + late.dppIdr }, paid: { count: 2, dppIdr: issuedEarlier.dppIdr + paidNow.dppIdr }, ppn: null },
    });
    // Open invoices with their total, PPN included, as the invoice list counts them; received is every month's DPP. Void and comp are in neither.
    expect(plain.subscriptions).toMatchObject({
      state: "ok",
      data: { pending: { count: 1, totalIdr: pending.totalIdr }, received: { count: 4, dppIdr: issuedEarlier.dppIdr + paidNow.dppIdr + old.dppIdr + late.dppIdr } },
    });
    expect((await consoleInvoices(viewer, { status: "pending" })).total).toBe(1);
    const since = plain.revenue.state === "ok" ? plain.revenue.data.since : null;
    expect(since).toBeInstanceOf(Date);
    expect(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(since!)).toBe("01, 00:00"); // midnight of the 1st, WIB
    expect(plain.cases).toEqual({ state: "hidden" });
    expect(plain.risk).toEqual({ state: "hidden" });

    const taxViewer = await operatorWith("dashboard.read", "billing.read", "tax.read");
    const withTax = await consoleDashboard(taxViewer);
    expect(withTax.revenue).toMatchObject({ state: "ok", data: { ppn: { invoicedIdr: pending.ppnIdr + paidNow.ppnIdr + late.ppnIdr, paidIdr: issuedEarlier.ppnIdr + paidNow.ppnIdr } } });
    expect((await consoleDashboard(await operatorWith("dashboard.read", "tax.read"))).revenue).toEqual({ state: "hidden" }); // a tax capability alone opens no billing data
  });

  it("open cases are those not resolved or closed, with the oldest; risk flags leave out acknowledged ones and carry no store identity", async () => {
    const support = await operatorWith("cases.read", "cases.write");
    const first = await openCase(support, { title: "kasus pertama", reason: "pelapor meminta bantuan" });
    const second = await openCase(support, { title: "kasus kedua", reason: "pelapor meminta bantuan" });
    const done = await openCase(support, { title: "kasus selesai", reason: "pelapor meminta bantuan" });
    await moveCase(support, second.id, { from: "open", to: "in_progress", reason: "dikerjakan" });
    await moveCase(support, done.id, { from: "open", to: "in_progress", reason: "dikerjakan" });
    await moveCase(support, done.id, { from: "in_progress", to: "resolved", resolutionCode: "done", reason: "selesai" });
    await rewrite(sql`update support_case set created_at = now() - interval '3 days' where id = ${first.id}`);
    await rewrite(sql`update support_case set created_at = now() - interval '9 days' where id = ${done.id}`); // the oldest case is resolved: not the age shown
    const [{ oldest }] = (await admin.execute(sql`select created_at as oldest from support_case where id = ${first.id}`)) as unknown as [{ oldest: string | Date }];

    const shops = await stores("toko-a", "toko-b", "toko-c");
    for (const s of shops) await setSubscription(s.storeId, { status: "past_due", pastDueAt: new Date(Date.now() - 2 * 86_400_000), graceEndsAt: new Date(Date.now() + 5 * 86_400_000) });
    await acknowledgeRisk(await operatorWith("tenants.manage"), shops[2]!.storeId, { flagKey: "subscription_past_due", reason: "penjual sudah dihubungi", expiresAt: new Date(Date.now() + 86_400_000) });

    const d = await consoleDashboard(await operatorWith("dashboard.read", "cases.read", "tenants.read"));
    expect(d.cases).toMatchObject({ state: "ok", data: { open: 2, oldest: new Date(oldest), statuses: [{ status: "open", count: 1, oldest: new Date(oldest) }, { status: "in_progress", count: 1 }] } });
    expect(d.risk).toMatchObject({ state: "ok", data: { flags: 2, stores: 2, top: [{ key: "subscription_past_due", rule: "Langganan lewat jatuh tempo atau masa tenggang habis", stores: 2 }] } });
    expect(JSON.stringify(d.risk)).not.toMatch(/toko-/); // neither store names nor slugs reach the overview
    expect(d.revenue).toEqual({ state: "hidden" });
  });

  it("the store card slices the same stores by operator status and by billing state, each summing to the total; the job card counts the backlog and the oldest due wait", async () => {
    const [a, b, c] = await stores("toko-a", "toko-b", "toko-c");
    await setSubscription(a!.storeId, { status: "past_due", trialEndsAt: new Date(Date.now() - 2 * 86_400_000), pastDueAt: new Date(Date.now() - 2 * 86_400_000), graceEndsAt: new Date(Date.now() + 5 * 86_400_000) });
    await rewrite(sql`delete from store_subscription where store_id = ${b!.storeId}`); // a store without a subscription row still counts once
    await setStoreStatus(await operatorWith("tenants.manage"), c!.storeId, { status: "suspended", reason: "uji penangguhan" }); // operator-suspended, billing state still trial
    const now = Date.now();
    // Two kinds: the lag source returns one row per kind (identity before bulk), and the oldest due job sits in the later row.
    const bulk = { kind: "signal.deliver", storeId: a!.storeId, priority: JOB_PRIORITIES.bulk };
    const identity = { kind: "order.notify", storeId: a!.storeId, priority: JOB_PRIORITIES.identity };
    await platform.insert(job).values([
      { ...identity, key: "t157-due-recently", nextAttemptAt: new Date(now - 60_000) },
      { ...identity, key: "t157-unknown", status: "unknown" },
      { ...bulk, key: "t157-due-first", nextAttemptAt: new Date(now - 10 * 60_000) },
      { ...bulk, key: "t157-not-due", nextAttemptAt: new Date(now + 3_600_000) },
      { ...bulk, key: "t157-dead", status: "dead" },
    ]);
    const d = await consoleDashboard(await operatorWith("dashboard.read", "tenants.read", "ops.read"));
    expect(d.stores).toEqual({ state: "ok", data: { total: 3, active: 2, suspended: 1, billing: { trial: 1, active: 0, pastDue: 1, suspended: 0, vip: 0, none: 1 } } });
    expect(d.jobs).toMatchObject({ state: "ok", data: { dead: 1, unknown: 1, pending: 4 } }); // three of the jobs above and the suspension mail to the owner of toko-c
    const due = d.jobs.state === "ok" ? d.jobs.data.oldestDueAt : null;
    expect(Math.abs(due!.getTime() - (now - 10 * 60_000))).toBeLessThan(5_000); // the oldest due job, not the newest or a future one
    expect(JSON.stringify(d.stores)).not.toMatch(/toko-/);
  });
});
