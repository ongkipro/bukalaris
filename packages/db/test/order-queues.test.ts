import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { getOrderForLink } from "../src/ops/jobs/notify.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, bankTransferOffer, confirmBankTransfer, extendBankTransfer, sellerBankTransfer, sellerBankTransferOrder, setBankTransferSettings } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import type { SellerScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { auditLog, membership } from "../src/schema.ts";
import { buyerChats, buyerStatusLink } from "../src/seller/commerce/buyer-contact.ts";
import { sellerWork } from "../src/seller/commerce/insights.ts";
import { applyProviderTransition, getOrder, listOrders, orderStatusCounts, recordSellerRefund, transitionOrder, wibToday } from "../src/seller/commerce/orders.ts";
import { shipQueue, shipQueueStateOf } from "../src/seller/commerce/ship-queue.ts";
import { admin, db, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { booked, codOrder, ownStore, type Own } from "./w3-own-store.ts";

// The queues of order work: money to give back (N-03), the message of an unpaid transfer (N-13), and the parcel whose buyer has to be called (N-12).

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
async function transferStore(slug: string, uniqueCode = true) {
  const s = await ownStore(slug);
  await addBankAccount(s.me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
  if (uniqueCode) await setBankTransferSettings(s.me, { enabled: true, paymentWindowHours: 24, uniqueCode, revision: (await sellerBankTransfer(s.me)).revision });
  return s;
}
const transfer = (s: Own) => codOrder(s, { paymentMethod: "bank_transfer" });
const paid = async (s: Own) => {
  const id = await transfer(s);
  await confirmBankTransfer(s.me, { orderId: id, reason: "mutasi BCA cocok" });
  return id;
};
const cancel = async (s: Own, id: number, step: "cancel" | "reject" = "cancel") => {
  await transitionOrder(s.owner, id, step, { reason: "stok habis di gudang" });
  return id;
};
const comeBack = async (s: Own, id: number) => {
  for (const step of ["process", "ship"] as const) await transitionOrder(s.owner, id, step, step === "ship" ? { trackingNumber: `HAND-${id}` } : {});
  await withStore(platform, s.storeId, (tx) => applyProviderTransition(tx, s.storeId, id, "returned", { source: "provider", note: "RTS uji" }));
  return id;
};
const refund = (s: Own, id: number, amountIdr: number) => code(recordSellerRefund(s.me, id, { amountIdr, refundedOn: wibToday(), method: "bank_transfer", reason: "barang habis" }));
const owed = async (scope: SellerScope) => (await listOrders(scope, { status: ["cancelled", "returned"], refund: true, limit: 100 })).orders.map((o) => o.id).sort((a, b) => a - b);

beforeEach(async () => {
  setProviderCheckTransport(new FakeProviderCheck());
  await admin.execute(sql`truncate shipping_area, provider_live_setting, mail_outbox`);
});
afterEach(() => setProviderCheckTransport(null));

describe("N-03 orders that ended while the store still holds the buyer's money", () => {
  it("lists paid orders that were cancelled or came back until the whole bill went back, and nothing the buyer never paid", async () => {
    const s = await transferStore("queue-refund");
    const other = await transferStore("queue-refund-b");
    const foreign = await cancel(other, await paid(other));
    const cancelled = await cancel(s, await paid(s));
    const returned = await comeBack(s, await paid(s));
    await cancel(s, await codOrder(s), "reject");
    const cod = await codOrder(s);
    await transitionOrder(s.owner, cod, "confirm");
    await comeBack(s, cod);
    await cancel(s, await transfer(s)); // never paid
    await paid(s); // still going on

    /** The queue is exactly where the order page can record a refund. */
    const agrees = async () => {
      const all = (await listOrders(s.me, { limit: 100 })).orders;
      expect(all).toHaveLength(6);
      for (const row of all) {
        const o = (await getOrder(s.me, row.id))!;
        const open = ["cancelled", "returned"].includes(o.status) && (!!o.paidAt || o.paidAfterClose) && o.money!.mode === "seller_owned" && o.money!.refundableIdr > 0;
        expect(row.refundOwed, `#${row.id} ${o.status}`).toBe(open);
      }
      const ids = await owed(s.me);
      expect(all.filter((o) => o.refundOwed).map((o) => o.id).sort((a, b) => a - b)).toEqual(ids);
      const counts = await orderStatusCounts(s.me, { refund: true });
      expect([(await sellerWork(s.me)).refundsOpen, counts.cancelled + counts.returned]).toEqual([ids.length, ids.length]);
      return ids;
    };
    expect(await agrees()).toEqual([cancelled, returned]);

    const bill = (await getOrder(s.me, cancelled))!.money!.billIdr;
    expect((await sellerBankTransferOrder(s.me, cancelled))!.uniqueCode).toBeGreaterThan(0);
    expect(await refund(s, cancelled, bill - 1)).toBe("ok");
    expect(await agrees()).toEqual([cancelled, returned]);
    expect(await refund(s, cancelled, 1)).toBe("ok"); // the bill without the unique code is all of it
    expect(await agrees()).toEqual([returned]);

    const staff = await makeUser("queue-staff");
    await admin.insert(membership).values({ storeId: s.storeId, userId: staff, role: "staff" });
    expect(await owed(await seller(staff, s.storeId))).toEqual([returned]);
    expect(await owed(other.me)).toEqual([foreign]);
  });

  it("an order whose money Bukalaris holds keeps its own refund flow", async () => {
    const s = await transferStore("queue-held");
    const id = await cancel(s, await paid(s));
    expect(await owed(s.me)).toEqual([id]);
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(sql`update order_financials set money_mode = 'platform_held', payment_fee_bearer = null, cod_fee_bearer = null, fee_rate_version = null, expected_cod_fee_idr = 0, buyer_fee_idr = 0 where order_id = ${id}`);
    });
    expect(await refund(s, id, 1)).toBe("platform_held_order");
    expect(await owed(s.me)).toEqual([]);
    expect((await sellerWork(s.me)).refundsOpen).toBe(0);
  });
});

describe("N-13 one message for an unpaid transfer", () => {
  const issued = (id: number) => platform.select().from(auditLog).where(and(eq(auditLog.action, "order.status_link.issue"), eq(auditLog.subjectId, String(id))));
  const text = (url: string) => new URL(url).searchParams.get("text")!;
  it("names the account, the exact amount, the deadline in force and the buyer's link, which is still made on request and on record", async () => {
    const s = await transferStore("queue-pay");
    const id = await transfer(s);
    expect(text((await buyerChats(s.me, [id])).get(id)!)).not.toContain("/o/");
    expect(await issued(id)).toEqual([]);
    const until = (d: Date) => `sebelum ${new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(d)} WIB.`;
    const bank = (await sellerBankTransferOrder(s.me, id))!;
    const link = (await buyerStatusLink(s.me, id))!;
    const amount = `Rp ${bank.transferIdr.toLocaleString("id-ID")}`;
    expect(text(link.chat)).toContain(`Mohon transfer tepat ${amount} (sudah dengan kode unik ${bank.uniqueCode}) ke BCA 1234567890 a.n. Budi Pemilik ${until(bank.expiresAt)}`);
    expect(text(link.chat).endsWith(link.url)).toBe(true);
    expect(await getOrderForLink(db, link.url.split("/o/")[1]!)).toMatchObject({ id });
    expect(await issued(id)).toHaveLength(1);

    const { expiresAt } = await extendBankTransfer(s.me, { orderId: id, days: 2, from: bank.expiresAt.toISOString() });
    expect(expiresAt.getTime()).toBeGreaterThan(bank.expiresAt.getTime());
    expect(text((await buyerStatusLink(s.me, id))!.chat)).toContain(until(expiresAt));

    await confirmBankTransfer(s.me, { orderId: id, reason: "mutasi BCA cocok" });
    const after = text((await buyerStatusLink(s.me, id))!.chat);
    expect(after).toContain(`status pesanan #${id}`);
    expect(after).not.toContain("transfer");
  });

  it("asks for no money while the buyer's proof waits for the store", async () => {
    const s = await transferStore("queue-proof");
    const id = await transfer(s);
    await admin.execute(sql`insert into payment_proof (store_id, order_id, files) values (${s.storeId}, ${id}, '[{}]'::jsonb)`);
    expect(text((await buyerStatusLink(s.me, id))!.chat)).not.toContain("1234567890");
  });

  it("the form of a chat order knows whether a code will be added", async () => {
    const s = await transferStore("queue-form", false);
    expect(await bankTransferOffer(db, s.storeId)).toEqual({ ready: true, uniqueCode: false });
    await setBankTransferSettings(s.me, { enabled: true, paymentWindowHours: 24, uniqueCode: true, revision: (await sellerBankTransfer(s.me)).revision });
    expect(await bankTransferOffer(db, s.storeId)).toEqual({ ready: true, uniqueCode: true });
  });
});

describe("N-12 a parcel in trouble", () => {
  it("is in trouble on its own page exactly where the shipping queue says so", async () => {
    const s = await ownStore("queue-parcel");
    const other = await makeStore("queue-parcel-b");
    const id = await booked(s);
    const now = async () => {
      const state = await shipQueueStateOf(s.me, id);
      expect((await shipQueue(s.me)).rows.find((r) => r.orderId === id)?.queueState ?? null).toBe(state);
      return state;
    };
    expect(await now()).toBe("awaiting_pickup");
    await admin.execute(sql`update shipment set status = 'problem', provider_status = 'UNDELIVERED', provider_status_at = now() where order_id = ${id}`);
    expect(await now()).toBe("problem");
    await admin.execute(sql`update shipment set status = 'in_transit', provider_status = 'ON PROCESS', provider_status_at = now() - interval '30 days' where order_id = ${id}`);
    expect(await now()).toBe("stuck");
    expect(await shipQueueStateOf(other.owner, id)).toBeNull();
  });
});
