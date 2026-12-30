import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { exportSellerInvoices, INVOICE_EXPORT_COLUMNS, invoiceExportDefaults } from "../src/billing/export.ts";
import { newReference } from "../src/billing/invoices.ts";
import { subscriptionInvoice, subscriptionPlan } from "../src/billing/schema-billing.ts";
import { periodBounds } from "../src/billing/period.ts";
import { auditLog, membership } from "../src/schema.ts";
import { admin, makeUser, platform } from "./helpers.ts";
import { billingStore, billingTestSetup, sellerAs, subscriptionOf } from "./t50-fixtures.ts";

// T-71 slice 2 / HTTP-29 (TX-P3): a seller's own subscription invoices as CSV, by WIB creation date, from the stored snapshots, audited.
billingTestSetup();
const DAY = 86_400_000;

/** An invoice row as the billing services store it, created at a chosen instant (the snapshot trigger forbids re-dating one afterwards). */
async function invoiceAt(storeId: number, createdAt: string, periodIndex: number, voidReason?: string) {
  const [plan] = await platform.select({ id: subscriptionPlan.id }).from(subscriptionPlan).limit(1);
  const period = periodBounds((await subscriptionOf(storeId)).billingAnchorDate, periodIndex);
  const at = new Date(createdAt);
  const [row] = await admin
    .insert(subscriptionInvoice)
    .values({
      storeId, number: newReference(at), periodIndex, periodStart: period.start, periodEnd: period.end, planId: plan!.id,
      dppIdr: 125_000, totalIdr: 125_000, dueAt: new Date(at.getTime() + 3 * DAY), createdAt: at, source: "cron", createdBy: "system:billing",
    })
    .returning();
  if (!voidReason) return row!;
  // Inserted pending (the guard), then voided the way the services do.
  const [voided] = await admin.update(subscriptionInvoice).set({ status: "void", voidedAt: at, voidReason }).where(eq(subscriptionInvoice.id, row!.id)).returning();
  return voided!;
}
/** RFC 4180 rows of the export (every cell is quoted). */
const parse = (csv: string) => csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!.replaceAll('""', '"')));

describe("T-71 slice 2: seller invoice CSV export (HTTP-29)", () => {
  it("exports the stored snapshots of this store only, by WIB creation date with both ends inclusive, and audits the download", async () => {
    const a = await billingStore("toko-a");
    const b = await billingStore("toko-b");
    // 2026-03-31 17:00 UTC is 1 April 00:00 WIB: inside a range that starts on 1 April, outside one that ends on 31 March.
    const voided = await invoiceAt(a.storeId, "2026-03-31T17:00:00Z", 0, "=HYPERLINK(\"https://x.test\",\"klik\")");
    const live = await invoiceAt(a.storeId, "2026-04-30T16:59:59Z", 1); // 30 April 23:59:59 WIB
    await invoiceAt(b.storeId, "2026-04-10T03:00:00Z", 0);
    const seller = await a.sellerAt();

    const out = await exportSellerInvoices(seller, { from: "2026-04-01", to: "2026-04-30" });
    const [header, ...rows] = parse(out.csv);
    expect(out.csv.startsWith('\uFEFF"nomor_tagihan",')).toBe(true); // UTF-8 byte order mark for Excel
    expect(header).toEqual([...INVOICE_EXPORT_COLUMNS]);
    expect(out.rows).toBe(2);
    expect(rows.map((r) => r[0])).toEqual([voided.number, live.number]); // never toko-b's invoice
    expect(rows[1]).toEqual([
      live.number, "subscription", "pending", live.periodStart, new Date(Date.parse(live.periodEnd) - DAY).toISOString().slice(0, 10), "1", String(live.dppIdr), "", "", "0", String(live.totalIdr),
      "2026-04-30T23:59:59+07:00", `${new Date(live.dueAt.getTime() + 7 * 3_600_000).toISOString().slice(0, 19)}+07:00`, "", "", "", "",
    ]);
    // A formula in a stored free-text field is neutralised with a leading apostrophe, the text itself kept.
    expect(rows[0]![2]).toBe("void");
    expect(rows[0]![16]).toBe("'=HYPERLINK(\"https://x.test\",\"klik\")");
    expect(rows[0]![15]).toBe("2026-04-01T00:00:00+07:00");

    expect((await exportSellerInvoices(seller, { from: "2026-03-01", to: "2026-03-31" })).rows).toBe(0);
    expect((await exportSellerInvoices(seller, { from: "2026-05-01", to: "2026-05-31" })).rows).toBe(0);

    const audits = await platform.select().from(auditLog).where(and(eq(auditLog.storeId, a.storeId), eq(auditLog.action, "billing.invoices.export"))).orderBy(auditLog.id);
    expect(audits.map((x) => JSON.parse(x.reason!))).toEqual([{ from: "2026-04-01", to: "2026-04-30", rows: 2 }, { from: "2026-03-01", to: "2026-03-31", rows: 0 }, { from: "2026-05-01", to: "2026-05-31", rows: 0 }]);
    expect(audits[0]).toMatchObject({ actorUserId: a.ownerId, actorCapability: "billing.read", accessLevel: "export", outcome: "allowed", subjectKind: "subscription_invoice" });
  });

  it("refuses a reversed, malformed or longer-than-a-year range", async () => {
    const a = await billingStore("toko-a");
    const seller = await a.sellerAt();
    const code = (raw: unknown) => exportSellerInvoices(seller, raw).then(() => "allowed", (e: { code?: string }) => e.code);
    expect(await code({ from: "2026-05-01", to: "2026-04-30" })).toBe("range_invalid");
    expect(await code({ from: "2026-02-30", to: "2026-03-01" })).toBe("range_invalid");
    expect(await code({ from: "2026-01-01", to: "2027-01-02" })).toBe("range_invalid"); // 367 days
    expect(await code({ from: "2024-01-01", to: "2024-12-31", storeId: 2 })).toBe("range_invalid"); // no extra keys, a store id above all
    expect(await code({ from: "2025-01-01", to: "2026-01-01" })).toBe("allowed"); // 366 days
    expect(await code({ from: "0001-01-01", to: "0001-12-31" })).toBe("range_invalid"); // a valid ISO date the database cannot compare: refused, never a 500
    expect(await code({ from: "1999-12-31", to: "2000-01-31" })).toBe("range_invalid");
    expect(await code({ from: "2099-12-01", to: "2100-01-01" })).toBe("range_invalid");
    expect(await code({ from: "2000-01-01", to: "2000-01-31" })).toBe("allowed");
    expect(invoiceExportDefaults(new Date("2026-12-31T17:30:00Z"))).toEqual({ from: "2027-01-01", to: "2027-01-01" }); // already 1 January in WIB
  });

  it("refuses more than 1,000 invoices instead of truncating the file, and audits nothing then", async () => {
    const a = await billingStore("toko-a");
    const [plan] = await platform.select({ id: subscriptionPlan.id }).from(subscriptionPlan).limit(1);
    const anchor = (await subscriptionOf(a.storeId)).billingAnchorDate;
    const base = Date.parse("2026-04-01T00:00:00Z");
    // One live invoice per period: 1,001 periods, one pending invoice each, all created inside April (WIB).
    await admin.insert(subscriptionInvoice).values(
      Array.from({ length: 1_001 }, (_, i) => {
        const at = new Date(base + i * 60_000);
        const period = periodBounds(anchor, i);
        return {
          storeId: a.storeId, number: newReference(at), periodIndex: i, periodStart: period.start, periodEnd: period.end, planId: plan!.id,
          dppIdr: 125_000, totalIdr: 125_000, dueAt: new Date(at.getTime() + 3 * DAY), createdAt: at, source: "cron" as const, createdBy: "system:billing",
        };
      }),
    );
    const seller = await a.sellerAt();
    await expect(exportSellerInvoices(seller, { from: "2026-04-01", to: "2026-04-30" })).rejects.toMatchObject({ code: "export_too_large" });
    expect(await platform.select().from(auditLog).where(and(eq(auditLog.storeId, a.storeId), eq(auditLog.action, "billing.invoices.export")))).toHaveLength(0);
  });

  it("stays available to staff and to a store in arrears (billing.read is in the read-only allow-list)", async () => {
    const a = await billingStore("toko-a");
    await invoiceAt(a.storeId, "2026-04-02T03:00:00Z", 0);
    const staffId = await makeUser("staff-a");
    await platform.insert(membership).values({ storeId: a.storeId, userId: staffId, role: "staff" });
    const staff = await sellerAs(staffId, a.storeId);
    expect((await exportSellerInvoices(staff, { from: "2026-04-01", to: "2026-04-30" })).rows).toBe(1);
    const pastDue = await a.sellerAt(new Date((await subscriptionOf(a.storeId)).trialEndsAt.getTime() + 10 * DAY));
    expect(pastDue.billing.writable).toBe(false);
    expect((await exportSellerInvoices(pastDue, { from: "2026-04-01", to: "2026-04-30" })).rows).toBe(1);
  });
});
