import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import "../src/ops/jobs/notify.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, buyerBankTransfer, confirmBankTransfer, freezeBankTransfer, sellerBankTransfer, sellerBankTransferOrder, setBankTransferSettings } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { membership } from "../src/schema.ts";
import { withStore } from "../src/platform/tenant.ts";
import { saveVoucher } from "../src/promotions/manage.ts";
import { buyerChats } from "../src/seller/commerce/buyer-contact.ts";
import { createProduct, updateProduct } from "../src/seller/commerce/catalog.ts";
import { addAccessLink } from "../src/seller/commerce/digital.ts";
import { chatOrderChoices, placeChatOrder } from "../src/seller/commerce/chat-order.ts";
import { sellerCollected } from "../src/seller/commerce/dashboard.ts";
import { INCOME_CSV_COLUMNS, incomeLines, orderIncome, sellerIncome, sellerIncomeCsv } from "../src/seller/commerce/income.ts";
import { ORDERS_CSV_COLUMNS, ordersCsv } from "../src/seller/commerce/orders-export.ts";
import { listOrders, recordSellerRefund, transitionOrder } from "../src/seller/commerce/orders.ts";
import { formatShippingQuote } from "../src/shipping/rules.ts";
import { shippingOptions } from "../src/shipping/shipping.ts";
import { admin, buyer, db, DESTINATION, makeUser, platform, seller } from "./helpers.ts";
import { withoutGuard } from "./t37-fixtures.ts";
import { codOrder, ownStore, type Own } from "./w3-own-store.ts";

// T-204 (S-04): a unique code of 1 to 999 rupiah on the amount of a bank transfer, only in a store that turned it on. The store keeps it, and it is in no
// figure made from the bill.

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const pg = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => { const text = (x: unknown): string => (x instanceof Error ? `${x.message} ${text(x.cause)}` : ""); return text(e); });
const csvRows = (csv: string, columns: readonly string[]) => csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").slice(1).map((l) => Object.fromEntries([...l.matchAll(/"((?:[^"]|"")*)"/g)].map((m, i) => [columns[i]!, m[1]!])));
const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

async function transferStore(slug: string, uniqueCode = true) {
  const s = await ownStore(slug);
  await addBankAccount(s.me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
  if (uniqueCode) await turn(s, true);
  return s;
}
const turn = async (s: Own, uniqueCode: boolean) => setBankTransferSettings(s.me, { enabled: true, paymentWindowHours: 24, uniqueCode, revision: (await sellerBankTransfer(s.me)).revision });
const transfer = (s: Own, over: Record<string, unknown> = {}) => codOrder(s, { paymentMethod: "bank_transfer", ...over });
const codeOf = async (id: number) => (await admin.execute<{ c: number | null }>(sql`select unique_code as c from order_bank_transfer where order_id = ${id}`))[0]!.c;
const totalOf = async (id: number) => Number((await admin.execute<{ t: string }>(sql`select total as t from "order" where id = ${id}`))[0]!.t);
/** Unpaid transfer orders like `id`, one per code from `from` to `to`, `more` rupiah dearer; triggers are off, so only the rows count. */
const occupy = (id: number, from: number, to: number, more: number) => admin.transaction(async (tx) => {
  await tx.execute(sql`set local session_replication_role = replica`);
  await tx.execute(sql`
    with made as (
      insert into "order" overriding system value
      select (jsonb_populate_record(null::"order", to_jsonb(o) || jsonb_build_object('id', 900000 + g, 'cart_id', gen_random_uuid(), 'idempotency_key', gen_random_uuid(), 'subtotal', o.subtotal + ${more}::int, 'total', o.total + ${more}::int))).*
        from "order" o, generate_series(${from}::int, ${to}::int) g where o.id = ${id} returning store_id, id)
    insert into order_bank_transfer (store_id, order_id, accounts, expires_at, unique_code)
    select m.store_id, m.id, t.accounts, t.expires_at, m.id - 900000 from made m, order_bank_transfer t where t.order_id = ${id}`);
});

beforeEach(async () => {
  setProviderCheckTransport(new FakeProviderCheck());
  await admin.execute(sql`truncate shipping_area, provider_live_setting, mail_outbox`);
});
afterEach(() => setProviderCheckTransport(null));

describe("S-04 a unique code on a transfer", () => {
  it("race: the code is turned on only after an order that is on its way without one (T-209)", async () => {
    const s = await transferStore("t209-code", false);
    const waiting = async (n: number) => vi.waitFor(async () => expect((await admin.execute<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`))[0]!.n).toBe(n), { timeout: 5_000, interval: 20 });
    let order!: Promise<number>, on!: Promise<string>;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`select 1 from variant where store_id = ${s.storeId} for no key update`); // the order stands at its stock write
      order = transfer(s);
      await waiting(1);
      on = code(turn(s, true));
      await waiting(2);
    });
    expect(await on).toBe("ok");
    expect(await codeOf(await order)).toBeNull();
    expect(await codeOf(await transfer(s))).toEqual(expect.any(Number));
  });

  it("is off until the owner turns it on, and only new orders get one", async () => {
    const s = await transferStore("t204-code-off", false);
    expect((await sellerBankTransfer(s.me)).uniqueCode).toBe(false);
    const before = await transfer(s);
    expect(await codeOf(before)).toBeNull();
    await turn(s, true);
    expect(await codeOf(await transfer(s))).toEqual(expect.any(Number));
    expect(await codeOf(before)).toBeNull();
    // A caller that says nothing about the code keeps it.
    await setBankTransferSettings(s.me, { enabled: true, paymentWindowHours: 48, revision: (await sellerBankTransfer(s.me)).revision });
    expect(await sellerBankTransfer(s.me)).toMatchObject({ uniqueCode: true, paymentWindowHours: 48 });
    await turn(s, false);
    expect(await codeOf(await transfer(s))).toBeNull();
    const staff = await makeUser("t204-code-staff");
    await admin.insert(membership).values({ storeId: s.storeId, userId: staff, role: "staff" });
    expect(await code(setBankTransferSettings(await seller(staff, s.storeId), { enabled: true, paymentWindowHours: 24, uniqueCode: true, revision: (await sellerBankTransfer(s.me)).revision }))).toBe("forbidden");
  });

  it("is in what the buyer transfers and in no other figure", async () => {
    const s = await transferStore("t204-code-money", false);
    const plain = await transfer(s);
    await turn(s, true);
    const coded = await transfer(s, { buyerEmail: "budi@example.com" });
    const [bill, extra] = [await totalOf(coded), (await codeOf(coded))!];
    expect(extra).toBeGreaterThanOrEqual(1);
    expect(extra).toBeLessThanOrEqual(999);

    // The same order without a code has the same money record: order total, bill, bases of commission, fees and platform figures.
    const money = async (id: number) => (await admin.execute(sql`select to_jsonb(f) - 'order_id' - 'created_at' - 'updated_at' as f, o.total, o.subtotal, o.shipping_fee, o.goods_discount from order_financials f join "order" o on o.id = f.order_id where f.order_id = ${id}`))[0];
    expect(await money(coded)).toEqual(await money(plain));

    // Buyer page, order page, order list, WhatsApp and mail name the same amount.
    expect(await buyerBankTransfer(db, { storeId: s.storeId, orderId: coded })).toMatchObject({ totalIdr: bill + extra, uniqueCode: extra });
    expect(await buyerBankTransfer(db, { storeId: s.storeId, orderId: plain })).toMatchObject({ totalIdr: bill, uniqueCode: 0 });
    expect(await sellerBankTransferOrder(s.me, coded)).toMatchObject({ transferIdr: bill + extra, uniqueCode: extra });
    const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
    expect(decodeURIComponent((await buyerChats(s.me, [coded])).get(coded)!)).toContain(`transfer tepat ${rupiah(bill + extra)} (sudah dengan kode unik ${extra})`);
    expect(decodeURIComponent((await buyerChats(s.me, [plain])).get(plain)!)).toContain(`transfer ${rupiah(bill)} ke`);
    await runOnce(platform, { workerId: "t204", batch: 50 });
    const [mail] = await admin.execute<{ text_body: string }>(sql`select text_body from mail_outbox where to_email = 'budi@example.com'`);
    expect(mail!.text_body.replace(/\u00a0/g, " ")).toMatch(new RegExp(`Jumlah transfer: ${rupiah(bill + extra)}\\n[^]*sudah termasuk kode unik ${rupiah(extra)}\\. Jangan dibulatkan[^]*Total ${rupiah(bill)}\\n`));
    // Typed as the bank statement shows it, the amount finds the order.
    for (const q of [String(bill + extra), (bill + extra).toLocaleString("id-ID")]) expect((await listOrders(s.me, { q })).orders).toMatchObject([{ id: coded, billIdr: bill, uniqueCode: extra }]);

    for (const id of [plain, coded]) await confirmBankTransfer(s.me, { orderId: id, reason: "mutasi BCA cocok" });
    await withoutGuard(`"order"`, "order_test_marker_guard", () => admin.execute(sql`update "order" set test_order = false`));
    const [one, other] = [(await orderIncome(s.me, plain))!, (await orderIncome(s.me, coded))!];
    expect(other).toMatchObject({ buyerPaysIdr: one.buyerPaysIdr, goodsIdr: one.goodsIdr, shippingIdr: one.shippingIdr, netIdr: one.netIdr, uniqueCodeIdr: extra });
    const { totals } = await sellerIncome(s.me, { range: "today" });
    expect(totals).toMatchObject({ collectedIdr: 2 * bill, otherIdr: 0, uniqueCodeIdr: extra });
    expect(incomeLines(totals).reduce((n, l) => n + l.idr, 0)).toBe(totals.netIdr);
    expect((await sellerCollected(s.me))!.last30.totalIdr).toBe(2 * bill);
    const income = csvRows((await sellerIncomeCsv(s.me, "today")).csv, INCOME_CSV_COLUMNS).find((r) => r.order_id === String(coded))!;
    expect(income).toMatchObject({ buyer_pays_idr: String(bill), unique_code_idr: String(extra) });
    const sold = csvRows((await ordersCsv(s.me, {})).csv, ORDERS_CSV_COLUMNS).find((r) => r.order_id === String(coded))!;
    expect(sold).toMatchObject({ total_idr: String(bill), unique_code_idr: String(extra) });

    // A refund is of the bill: the code is not part of what the sale was.
    const refund = (amountIdr: number) => code(recordSellerRefund(s.me, coded, { amountIdr, refundedOn: today(), method: "bank_transfer", reason: "barang habis" }));
    expect(await refund(bill + 1)).toBe("refund_exceeds_bill");
    expect(await refund(bill)).toBe("ok");
  });

  it("counts a code as income only once the transfer is confirmed", async () => {
    const s = await transferStore("t204-code-open");
    await transfer(s);
    await withoutGuard(`"order"`, "order_test_marker_guard", () => admin.execute(sql`update "order" set test_order = false`));
    expect((await sellerIncome(s.me, { range: "today" })).totals.uniqueCodeIdr).toBe(0);
  });

  it("is given to a chat order, and never to COD or to a bill of nothing", async () => {
    const s = await transferStore("t204-code-kinds");
    const { options } = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 });
    const { paymentChannel: _online, ...details } = buyer({ shippingQuote: formatShippingQuote(options) });
    const chat = await placeChatOrder(s.me, { ...details, idempotencyKey: randomUUID(), buyerPhone: "081700001111", paymentMethod: "bank_transfer", items: [{ variantId: s.variantId, quantity: 1 }] });
    expect(await codeOf(chat.orderId)).toEqual(expect.any(Number));
    expect(await admin.execute(sql`select 1 from order_bank_transfer where order_id = ${await codOrder(s)}`)).toHaveLength(0);
    // A voucher for the whole bill of a digital product leaves nothing to transfer.
    const id = await createProduct(s.me, { title: "Kursus", kind: "digital", status: "draft", variant: { title: "Akses", price: 50_000, stock: 0 } });
    await addAccessLink(s.me, id, { url: "https://materi.example/kursus", label: "Materi" });
    await updateProduct(s.me, id, { title: "Kursus", description: "", kind: "digital", status: "active", slug: null });
    const all = await saveVoucher(s.owner, { kind: "percent", scope: "all", value: 10_000, startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) });
    const variantId = (await chatOrderChoices(s.me, "Kursus"))[0]!.variantId;
    const free = await placeChatOrder(s.me, { ...details, shippingAddress: "", destinationAreaId: "", destinationAreaLabel: "", courier: "", shippingQuote: "", buyerEmail: "budi@example.com", idempotencyKey: randomUUID(), buyerPhone: "081700002222", paymentMethod: "bank_transfer", voucherCode: all.code, items: [{ variantId, quantity: 1 }] });
    expect([await totalOf(free.orderId), await codeOf(free.orderId)]).toEqual([0, null]);
  });

  it("never gives two unpaid orders the same code or the same amount, and sells without a code when none is free", async () => {
    const s = await transferStore("t204-code-full");
    const first = await transfer(s);
    const mine = (await codeOf(first))!;
    // Every code but `mine` and one more is taken by an unpaid order of another amount.
    const last = mine === 500 ? 501 : 500;
    await occupy(first, 1, 999, 1_000_000);
    await admin.transaction(async (tx) => { await tx.execute(sql`set local session_replication_role = replica`); await tx.execute(sql`delete from order_bank_transfer where order_id in (${900000 + mine}, ${900000 + last})`); });
    // Two buyers at the same moment and one free code: one gets it, the other buys without.
    const both = await Promise.all([transfer(s), transfer(s)]);
    expect((await Promise.all(both.map(codeOf))).sort()).toEqual([last, null].sort());
    // A cancelled order gives its code back.
    await transitionOrder(s.owner, first, "cancel", { reason: "pembeli batal" });
    expect(await codeOf(await transfer(s))).toBe(mine);
  });

  it("makes a second sale wait for the code of the first, so both go through", async () => {
    const s = await transferStore("t204-code-race");
    const [first, a, b] = [await transfer(s), await transfer(s), await transfer(s)];
    const last = (await codeOf(first)) === 500 ? 501 : 500;
    await occupy(first, 1, 999, 1_000_000);
    await admin.transaction(async (tx) => { await tx.execute(sql`set local session_replication_role = replica`); await tx.execute(sql`delete from order_bank_transfer where order_id in (${a}, ${b}, ${900000 + last})`); });
    let frozen!: () => void;
    const taken = new Promise<void>((r) => { frozen = r; });
    const one = withStore(db, s.storeId, async (tx) => { await freezeBankTransfer(tx, s.storeId, a); frozen(); await new Promise((r) => setTimeout(r, 400)); });
    await taken;
    const two = withStore(db, s.storeId, (tx) => freezeBankTransfer(tx, s.storeId, b));
    expect([await pg(one), await pg(two)]).toEqual(["ok", "ok"]);
    expect([await codeOf(a), await codeOf(b)]).toEqual([last, null]);
  });

  it("skips a code that would make the amount of another unpaid order", async () => {
    const s = await transferStore("t204-code-amount");
    const first = await transfer(s);
    // Unpaid orders with codes 1 to 998, one rupiah dearer, wait for the amounts of codes 2 to 999: 999 is the only unused code, and its amount is taken.
    await occupy(first, 1, 998, 1);
    await transitionOrder(s.owner, first, "cancel", { reason: "pembeli batal" });
    expect(await codeOf(await transfer(s))).toBeNull();
  });

  it("keeps the rules in the database", async () => {
    const s = await transferStore("t204-code-guard");
    const [a, b] = [await transfer(s), await transfer(s)];
    const taken = (await codeOf(a))!;
    const unused = taken === 7 || (await codeOf(b)) === 7 ? 8 : 7;
    await admin.transaction(async (tx) => { await tx.execute(sql`set local session_replication_role = replica`); await tx.execute(sql`delete from order_bank_transfer where order_id = ${b}`); });
    const put = (c: number) => pg(withStore(db, s.storeId, (tx) => tx.execute(sql`insert into order_bank_transfer (store_id, order_id, accounts, expires_at, unique_code) select store_id, ${b}, accounts, expires_at, ${c} from order_bank_transfer where order_id = ${a}`)));
    const setTotal = (total: number) => admin.transaction(async (tx) => { await tx.execute(sql`set local session_replication_role = replica`); await tx.execute(sql`update "order" set shipping_discount = shipping_discount + case when ${total}::bigint = 0 then shipping_fee else 0 end, shipping_fee = case when ${total}::bigint = 0 then 0 else shipping_fee end, subtotal = goods_discount + ${total}::bigint - case when ${total}::bigint = 0 then 0 else shipping_fee end, total = ${total}::bigint where id = ${b}`); });
    const total = await totalOf(b);
    await setTotal(total + 5_000); // the same code on another amount
    expect(await put(taken)).toMatch(/waits for this unique code or amount/);
    await setTotal(total + taken - unused);
    expect(await put(unused)).toMatch(/waits for this unique code or amount/);
    await setTotal(0);
    expect(await put(unused)).toMatch(/needs an unpaid order with a bill/);
    await admin.transaction(async (tx) => { await tx.execute(sql`set local session_replication_role = replica`); await tx.execute(sql`update "order" set shipping_fee = shipping_discount, shipping_discount = 0, total = shipping_discount where id = ${b}`); });
    expect(await put(1000)).toMatch(/order_bank_transfer_code_chk/);
    expect(await put(0)).toMatch(/order_bank_transfer_code_chk/);
    await turn(s, false);
    expect(await put(unused)).toMatch(/no unique code on its transfers/);
    await turn(s, true);
    expect(await put(unused)).toBe("ok");
    expect(await pg(withStore(db, s.storeId, (tx) => tx.execute(sql`update order_bank_transfer set unique_code = 9 where order_id = ${b}`)))).not.toBe("ok");
  });
});
