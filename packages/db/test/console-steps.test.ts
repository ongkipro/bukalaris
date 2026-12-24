import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { adjustmentRequests, applyApprovedLedgerAdjustment, consoleMoneyPosition, moneyPositionStores, reconciliationBatches, requestLedgerAdjustment } from "../src/ledger/console.ts";
import { openTransferCounts, transferQueue } from "../src/ledger/payouts.ts";
import { applyApprovedManualCompletion, manualCompletionRequests, prepareEvidenceBatch, previewEvidence, readEvidenceLines, requestManualCompletion } from "../src/ledger/reconciliation.ts";
import { verifyLedger } from "../src/ledger/verify.ts";
import { consoleAudit } from "../src/ops/console.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { setStoreStatus } from "../src/platform/platform.ts";
import { ledgerEntry, order, orderFinancials, payout, reconciliationBatch, reconciliationBatchItem, store } from "../src/schema.ts";
import { admin, makeOperator, makeStore, platform } from "./helpers.ts";
import { activateDestination, deliveredCod, deliveredPrepaid, fund, place, requestPayoutOf, toShipped } from "./t37-fixtures.ts";

// The Owner console's steps (C-06, C-12 to C-14): what a page may name, and what the service takes from the approved request instead.
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code);
const payableOf = async (id: number) => (await platform.select({ p: orderFinancials.payableIdr }).from(orderFinancials).where(eq(orderFinancials.orderId, id)))[0]!.p;

describe("C-06: suspending a store asks for its name", () => {
  it("a wrong name changes nothing and writes no audit row; the right one suspends, and the store's own audit list shows it", async () => {
    const s = await makeStore("toko-a");
    const other = await makeStore("toko-b");
    const op = await makeOperator(["tenants.manage", "audit.read"]);
    const input = { status: "suspended" as const, reason: "laporan penipuan masuk" };
    const audits = async () => (await consoleAudit(op, { storeId: s.storeId })).items.filter((r) => r.action === "store.suspended").length;
    expect(await code(setStoreStatus(op, s.storeId, { ...input, storeName: "Toko toko-b" }))).toBe("name_mismatch");
    expect((await platform.select().from(store).where(eq(store.id, s.storeId)))[0]!.status).toBe("active");
    expect(await audits()).toBe(0);
    // A page shows two spaces as one, so a name copied from it has to do.
    await platform.update(store).set({ name: "Toko  toko-a" }).where(eq(store.id, s.storeId));
    await setStoreStatus(op, s.storeId, { ...input, storeName: " Toko toko-a" });
    expect((await platform.select().from(store).where(eq(store.id, s.storeId)))[0]!.status).toBe("suspended");
    expect(await audits()).toBe(1);
    expect((await consoleAudit(op, { storeId: other.storeId })).items.filter((r) => r.action === "store.suspended")).toEqual([]);
  });
});

describe("C-12: the queue's total is its rows", () => {
  it("sums the filter, oldest first; a finished period counts by the finish day; the tab counts are the open rows", async () => {
    const s = await makeStore("toko-a", { price: 500_000 });
    await fund(s, 2);
    await activateDestination(s);
    const first = await requestPayoutOf(s, 200_000);
    const second = await requestPayoutOf(s, 150_000);
    const op = await makeOperator(["payouts.process"]);
    const q = await transferQueue(op, "payout", ["requested", "processing"], { oldestFirst: true });
    expect([q.items.map((i) => i.id), q.sumIdr, q.total]).toEqual([[first.payoutId, second.payoutId], 350_000, 2]);
    expect(await openTransferCounts(op)).toEqual({ payout: 2, refund: undefined }); // no refund capability, no count
    const now = Date.now();
    const day = { from: new Date(now - 86_400_000), to: new Date(now + 86_400_000) };
    expect((await transferQueue(op, "payout", ["paid", "rejected"], { finished: day })).sumIdr).toBe(0);
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.update(payout).set({ status: "rejected", rejectionReason: "uji", processedAt: new Date(now - 3_600_000) }).where(eq(payout.id, first.payoutId));
    });
    expect((await transferQueue(op, "payout", ["paid", "rejected"], { finished: day })).sumIdr).toBe(200_000);
    expect((await transferQueue(op, "payout", ["paid", "rejected"], { finished: { from: new Date(now - 9 * 86_400_000), to: new Date(now - 86_400_000) } })).total).toBe(0);
  });
});

describe("C-13: balances and the adjustment", () => {
  it("every balance equals its store rows, and the approved adjustment runs exactly once with exactly what was approved", async () => {
    const [s, t] = [await makeStore("toko-a", { price: 100_000 }), await makeStore("toko-b", { price: 70_000 })];
    await fund(s);
    await deliveredPrepaid(t);
    await deliveredCod(t);
    const reader = await makeOperator(["finance.read"]);
    const equalRows = async () => {
      const parts = await moneyPositionStores(reader);
      const position = await consoleMoneyPosition(reader);
      expect(position.some((p) => p.amountIdr !== 0)).toBe(true);
      for (const p of position) expect([p.class, (parts[p.class]?.stores.reduce((n, r) => n + r.amountIdr, 0) ?? 0) + (parts[p.class]?.others.amountIdr ?? 0)]).toEqual([p.class, p.amountIdr]);
    };
    await equalRows();
    const [a, b] = [await makeOperator(["ledger.adjust"]), await makeOperator(["ledger.adjust"])];
    const on = { storeId: s.storeId, businessRef: "ADJ-C13-0001" };
    const { approvalId } = await requestLedgerAdjustment(a, { ...on, amountIdr: 5_000, reason: "koreksi uji" });
    expect(await adjustmentRequests(a)).toMatchObject([{ id: approvalId, step: "waiting", storeName: "Toko toko-a", payload: { amountIdr: 5_000 } }]);
    expect(await code(applyApprovedLedgerAdjustment(a, { ...on, approvalId }))).toBe("approval_invalid"); // one person is not enough
    await decideApproval(b, approvalId, "approve");
    expect(await code(applyApprovedLedgerAdjustment(b, { ...on, approvalId }))).toBe("approval_invalid"); // the approver does not run it
    expect(await code(applyApprovedLedgerAdjustment(a, { ...on, storeId: t.storeId, approvalId }))).toBe("approval_invalid");
    expect(await code(applyApprovedLedgerAdjustment(a, { ...on, businessRef: "ADJ-C13-0002", approvalId }))).toBe("approval_invalid");
    const { entryId } = await applyApprovedLedgerAdjustment(a, { ...on, approvalId });
    expect((await platform.select().from(ledgerEntry).where(eq(ledgerEntry.id, entryId)))[0]).toMatchObject({ storeId: s.storeId, amountIdr: 5_000, businessRef: on.businessRef, kind: "adjustment" });
    expect(await code(applyApprovedLedgerAdjustment(a, { ...on, approvalId }))).not.toBe("ok");
    await equalRows();
    expect((await verifyLedger(platform)).violations).toEqual([]);
  });
});

describe("C-14: the courier's lines before the batch", () => {
  it("reads whole rupiah only, passes over a head row and names the wrong line by its number", () => {
    const read = readEvidenceLines('\n\uFEFFPesanan;Ref;Jumlah;Tanggal\n12;L1;Rp 125.000;2026-10-28\n13;"L;2";125000;2026-10-28\n\n14;L3;125,5;2026-10-28\n15;L4;1000;2026-02-30\nabc;L5;1000;2026-10-28'.replace("\n\uFEFF", "\uFEFF"));
    expect(read.map((r) => [r.line, r.read?.evidenceAmountIdr ?? null, r.read?.evidenceLineRef ?? r.error])).toEqual([
      [2, 125_000, "L1"],
      [3, 125_000, "L;2"],
      [5, null, "Jumlah harus rupiah utuh, misalnya 125000 atau 125.000."],
      [6, null, "Tanggal harus YYYY-MM-DD."],
      [7, null, "ID pesanan tidak terbaca."],
    ]);
    expect(readEvidenceLines("\n\n7, L1, 1000, 2026-10-28")[0]).toMatchObject({ line: 3, read: { orderId: 7 } });
    // Only a row without any digit is a head; a first line that was typed wrong is shown, not passed over.
    expect(readEvidenceLines("abc;L1;seratus;2026-10-28\n7;L2;1000;2026-10-28").map((l) => [l.line, !!l.error])).toEqual([[1, true], [2, false]]);
  });

  it("the preview marks every line the batch would refuse and stores nothing; the batch refuses all lines when one is wrong", async () => {
    const s = await makeStore("toko-a", { price: 55_000 });
    const [cod, short, prepaid] = [await deliveredCod(s), await deliveredCod(s), (await deliveredPrepaid(s)).orderId];
    const op = await makeOperator(["payouts.reconcile"]);
    const [full, half] = [await payableOf(cod), await payableOf(short)];
    const good = `${cod}; L1; ${full}; 2026-10-28\n${short}; L2; ${half - 1_000}; 2026-10-28`;
    const text = `${good}\n${prepaid}; L3; 1000; 2026-10-28\n${cod}; L4; ${full}; 2026-10-28\n999999; L5; 1000; 2026-10-28\n${cod}; L6; 10.5; 2026-10-28`;
    const p = await previewEvidence(op, text);
    expect(p.rows.map((r) => [r.line, r.error === null])).toEqual([[1, true], [2, true], [3, false], [4, false], [5, false], [6, false]]);
    expect([p.wrong, p.expectedIdr, p.receivedIdr]).toEqual([4, full + half, full + half - 1_000]);
    expect(p.rows[3]!.error).toContain("baris 1");
    expect(await code(prepareEvidenceBatch(op, { evidenceRef: "INV-C14", text }))).toBe("bad_line");
    expect(await code(prepareEvidenceBatch(op, { evidenceRef: "INV-C14", text: `${good}\n${prepaid}; L3; 1000; 2026-10-28` }))).toBe("not_reconcilable");
    expect([(await platform.select().from(reconciliationBatch)).length, (await platform.select().from(reconciliationBatchItem)).length]).toEqual([0, 0]);
    const { batchId } = await prepareEvidenceBatch(op, { evidenceRef: "INV-C14", text: good });
    expect((await reconciliationBatches(op)).map((b) => b.id)).toEqual([batchId]);
    expect((await previewEvidence(op, good)).rows.map((r) => r.error)).toEqual([`Sudah masuk batch #${batchId}.`, `Sudah masuk batch #${batchId}.`]);
    expect(await code(previewEvidence(await makeOperator(["finance.read"]), good))).toBe("forbidden");
  });

  it("an order is completed by hand only from its own approved request, by the one who asked", async () => {
    const s = await makeStore("toko-a", { price: 65_000 });
    const [id, other] = [await place(s, { paymentMethod: "cod" }), await place(s, { paymentMethod: "cod" })];
    for (const o of [id, other]) await toShipped(s, o, true);
    const [a, b] = [await makeOperator(["payouts.process"]), await makeOperator(["payouts.process"])];
    const { approvalId } = await requestManualCompletion(a, { orderId: id, evidenceRef: "POD-C14-1", reason: "kurir kirim foto bukti" });
    expect(await code(applyApprovedManualCompletion(a, { orderId: id, approvalId }))).toBe("approval_invalid");
    await decideApproval(b, approvalId, "approve");
    expect(await manualCompletionRequests(a)).toMatchObject([{ id: approvalId, step: "ready", orderId: id, evidenceRef: "POD-C14-1" }]);
    expect(await code(applyApprovedManualCompletion(a, { orderId: other, approvalId }))).toBe("approval_invalid");
    expect(await code(applyApprovedManualCompletion(b, { orderId: id, approvalId }))).toBe("approval_invalid");
    expect(await applyApprovedManualCompletion(a, { orderId: id, approvalId })).toEqual({ status: "completed" });
    expect((await platform.select({ s: order.status }).from(order).where(eq(order.id, other)))[0]!.s).toBe("shipped");
  });
});
