import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, buyerBankTransfer, confirmBankTransfer, expireBankTransferOrders, extendBankTransfer, sellerBankTransferOrder, uploadPaymentProof } from "../src/payments/bank-transfer.ts";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { membership } from "../src/schema.ts";
import { codPayoutNotes, codPayouts, markCodPaidOut, undoCodPayout } from "../src/seller/commerce/cod-payout.ts";
import { sellerCollected, sellerDashboard } from "../src/seller/commerce/dashboard.ts";
import { INCOME_CSV_COLUMNS, sellerIncome, sellerIncomeCsv, sellerMoneyIn } from "../src/seller/commerce/income.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { buyerChats } from "../src/seller/commerce/buyer-contact.ts";
import "../src/ops/jobs/notify.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { deliver } from "./deliver.ts";
import { withStore } from "../src/platform/tenant.ts";
import { admin, db, makeUser, platform } from "./helpers.ts";
import { withoutGuard } from "./t37-fixtures.ts";
import { codOrder, ownStore, type Own } from "./w3-own-store.ts";

// T-204, lane finance: COD at the courier (S-01), the note that it was paid out (S-03) and a longer payment window (S-08).

const markReal = () => withoutGuard(`"order"`, "order_test_marker_guard", () => admin.execute(sql`update "order" set test_order = false`));
async function delivered(s: Own) {
  const id = await codOrder(s);
  await transitionOrder(s.owner, id, "confirm");
  await transitionOrder(s.owner, id, "process");
  await transitionOrder(s.owner, id, "ship", { trackingNumber: `T204-${id}` });
  await deliver(s.storeId, id);
  return id;
}
const bank = async (s: Own) => addBankAccount(s.me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
const billOf = async (id: number) => Number((await admin.execute<{ n: string }>(sql`select payable_idr + buyer_fee_idr as n from order_financials where order_id = ${id}`))[0]!.n);
const csvCells = (csv: string) => csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((l) => [...l.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!));

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const wib = (offset = 0) => new Date(Date.now() + 7 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const pg = (e: unknown): string => (e instanceof Error ? `${e.message} ${pg(e.cause)}` : "");
/** Everything a payout note must leave alone. */
const untouched = async (id: number) => (await admin.execute(sql`select o.status, o.paid_at, o.updated_at, o.total, (select row_to_json(f) from order_financials f where f.order_id = o.id) as f, (select count(*)::int from ledger_entry l where l.order_id = o.id) as ledger, (select count(*)::int from order_status_history h where h.order_id = o.id) as history, (select json_agg(c order by c.id) from affiliate_commission c where c.order_id = o.id) as commission from "order" o where o.id = ${id}`))[0];

beforeEach(async () => {
  setProviderCheckTransport(new FakeProviderCheck());
  await admin.execute(sql`truncate shipping_area, provider_live_setting, mail_outbox`);
});
afterEach(() => setProviderCheckTransport(null));

describe("S-01 COD at the courier is not money in the store", () => {
  it("shows delivered COD apart in every figure and in the export", async () => {
    const s = await ownStore("t204-courier");
    await bank(s);
    const cod = await delivered(s);
    const open = await codOrder(s);
    const transfer = await codOrder(s, { paymentMethod: "bank_transfer" });
    await confirmBankTransfer(s.me, { orderId: transfer, reason: "mutasi BCA cocok" });
    await markReal();
    const [codBill, paidBill] = [await billOf(cod), await billOf(transfer)];
    const courier = { orders: 1, amountIdr: codBill };

    const own = (await sellerCollected(s.me))!;
    expect(own.last30).toMatchObject({ totalIdr: codBill + paidBill, withCourier: courier });
    expect(own.allTime.withCourier).toEqual(courier);
    expect((await sellerDashboard(s.me, "today")).collected?.withCourier).toEqual(courier);
    const income = await sellerIncome(s.me, { range: "today" });
    expect(income.totals).toMatchObject({ orders: 3, collectedOrders: 2, collectedIdr: codBill + paidBill, withCourierOrders: 1, withCourierIdr: codBill });
    expect(income.byMethod.find((m) => m.method === "bank")).toMatchObject({ withCourierOrders: 0, withCourierIdr: 0 });
    const money = await sellerMoneyIn(s.me, "today");
    expect(money.withCourier).toEqual(courier);
    expect(money.days.reduce((a, d) => a + d.withCourierIdr, 0)).toBe(codBill);

    const [head, ...lines] = csvCells((await sellerIncomeCsv(s.me, "today")).csv);
    expect(head).toEqual([...INCOME_CSV_COLUMNS]);
    const held = Object.fromEntries(lines.map((l) => [l[0], Number(l[INCOME_CSV_COLUMNS.indexOf("with_courier_idr")])]));
    expect(held).toEqual({ [cod]: codBill, [open]: 0, [transfer]: 0 });
  });
});

describe("S-03 the store notes that the courier paid out", () => {
  it("lists what waits oldest first, moves a noted order to the store's money, and takes a note back", async () => {
    const s = await ownStore("t204-payout");
    const [a, b, c] = [await delivered(s), await delivered(s), await delivered(s)];
    await codOrder(s); // on its way: not on the list
    await markReal();
    await withoutGuard(`"order"`, "order_status_guard", () => admin.execute(sql`update "order" set paid_at = now() - case id when ${b} then interval '9 days' when ${c} then interval '4 days' else interval '0' end where id in (${b}, ${c})`));
    const list = await codPayouts(s.me, { view: "waiting" });
    expect(list.rows.map((r) => [r.orderId, r.waitingDays])).toEqual([[b, 9], [c, 4], [a, 0]]);
    expect(list.waiting).toEqual({ orders: 3, amountIdr: (await billOf(a)) + (await billOf(b)) + (await billOf(c)) });
    const before = [await untouched(b), await untouched(c)];

    expect(await markCodPaidOut(s.me, { orderIds: [b, c], receivedOn: wib(-1), courierRef: " PAY-77 " })).toEqual({ marked: 2, already: 0 });
    expect(await markCodPaidOut(s.me, { orderIds: [b, c, a], receivedOn: wib() })).toEqual({ marked: 1, already: 2 }); // a repeated submit adds nothing
    await undoCodPayout(s.me, { orderId: a, reason: "salah pilih pesanan" });
    const after = await codPayouts(s.me, { view: "received" });
    expect(after.rows.map((r) => [r.orderId, r.receivedOn, r.courierRef])).toEqual([[c, wib(-1), "PAY-77"], [b, wib(-1), "PAY-77"]]);
    expect(after.waiting).toEqual({ orders: 1, amountIdr: await billOf(a) });

    // The money screens follow the note; the buyer's payment, status, commission and ledger do not move.
    const own = (await sellerCollected(s.me))!.allTime;
    expect([own.orders, own.withCourier]).toEqual([3, { orders: 1, amountIdr: await billOf(a) }]);
    const income = await sellerIncome(s.me, { range: "30d", basis: "paid" });
    expect(income.states).toMatchObject({ cod_collected: 1, cod_paid_out: 2 });
    expect(income.totals.withCourierIdr).toBe(await billOf(a));
    expect((await sellerIncome(s.me, { range: "30d", basis: "paid", state: "cod_paid_out" })).rows.map((r) => r.orderId)).toEqual([c, b]);
    expect((await sellerDashboard(s.me, "today")).money.states.cod_paid_out.orders).toBe(2);
    expect([await untouched(b), await untouched(c)]).toEqual(before);

    expect((await codPayoutNotes(s.me, a)).map((n) => [n.receivedOn, n.reason])).toEqual([[wib(), null], [null, "salah pilih pesanan"]]);
    expect(await code(undoCodPayout(s.me, { orderId: a, reason: "dua kali batal" }))).toBe("not_marked");
    expect(await markCodPaidOut(s.me, { orderIds: [a], receivedOn: wib() })).toEqual({ marked: 1, already: 0 });
  });

  it("refuses staff, another store, an undelivered order and a wrong day, and marks all or none", async () => {
    const [s, other] = [await ownStore("t204-pay-a"), await ownStore("t204-pay-b")];
    const [cod, road] = [await delivered(s), await codOrder(s)];
    await markReal();
    const mark = (orderIds: number[], receivedOn = wib()) => code(markCodPaidOut(s.me, { orderIds, receivedOn }));
    expect(await mark([cod, road])).toBe("not_delivered_cod");
    expect(await mark([cod], wib(1))).toBe("payout_date");
    expect(await mark([cod], wib(-1))).toBe("payout_date");
    expect(await code(markCodPaidOut(other.me, { orderIds: [cod], receivedOn: wib() }))).toBe("not_found");
    expect((await codPayouts(other.me, { view: "waiting" })).rows).toEqual([]);
    const staff = { ...s.me, role: "staff" as const };
    for (const p of [codPayouts(staff, { view: "waiting" }), markCodPaidOut(staff, { orderIds: [cod], receivedOn: wib() }), undoCodPayout(staff, { orderId: cod, reason: "coba-coba" })]) expect(await code(p)).toBe("forbidden");
    expect((await codPayouts(s.me, { view: "waiting" })).rows.map((r) => r.orderId)).toEqual([cod]);
    // Paid at the door and returned later: the courier no longer owes it.
    await withoutGuard(`"order"`, "order_status_guard", () => withStore(admin, s.storeId, (tx) => tx.execute(sql`update "order" set status = 'returned' where id = ${cod}`)));
    expect(await mark([cod])).toBe("not_delivered_cod");
    expect((await codPayouts(s.me, { view: "waiting" })).rows).toEqual([]);
  });

  it("keeps the rules in the database: owner only, in sequence, delivered only, never changed", async () => {
    const s = await ownStore("t204-pay-db");
    const [cod, road] = [await delivered(s), await codOrder(s)];
    const staff = await makeUser("t204-staff@example.invalid");
    await admin.insert(membership).values({ storeId: s.storeId, userId: staff, role: "staff" });
    const insert = (orderId: number, seq: number, actor = s.ownerId, day: string | null = wib(), reason: string | null = null) =>
      withStore(db, s.storeId, (tx) => tx.execute(sql`insert into order_cod_payout (store_id, order_id, seq, received_on, reason, actor_user_id) values (${s.storeId}, ${orderId}, ${seq}, ${day}, ${reason}, ${actor})`)).then(() => "ok", pg);
    expect(await insert(road, 1)).toMatch(/delivered COD order/);
    expect(await insert(cod, 1, staff)).toMatch(/only an owner/);
    expect(await insert(cod, 1, s.ownerId, wib(1))).toMatch(/between the delivery and today/);
    expect(await insert(cod, 3)).toMatch(/follow each other/);
    expect(await insert(cod, 1)).toBe("ok");
    expect(await insert(cod, 2)).toMatch(/order_cod_payout_chk/); // an even row takes back: it needs a reason
    for (const change of [sql`update order_cod_payout set received_on = received_on - 1`, sql`delete from order_cod_payout`]) expect(await withStore(db, s.storeId, (tx) => tx.execute(change)).then(() => "ok", pg)).toMatch(/permission denied/);
    expect(await admin.execute(sql`update order_cod_payout set courier_ref = 'x'`).then(() => "ok", pg)).toMatch(/never changed/);
  });

  it("two submits at once write one note", async () => {
    const s = await ownStore("t204-pay-race");
    const cod = await delivered(s);
    await markReal();
    const both = await Promise.all([1, 2].map(() => markCodPaidOut(s.me, { orderIds: [cod], receivedOn: wib() })));
    expect(both.reduce((n, r) => n + r.marked, 0)).toBe(1);
    expect(await codPayoutNotes(s.me, cod)).toHaveLength(1);
  });
});

describe("S-08 the store gives an unpaid transfer more time", () => {
  const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  const DAY = 86_400_000;
  /** Moves the frozen end of the window: the order is as old as the test needs. */
  const windowEnds = (id: number, seconds: number) => withoutGuard("order_bank_transfer", "order_bank_transfer_append_only", () => admin.execute(sql`update order_bank_transfer set created_at = now() - interval '9 days', expires_at = now() + ${seconds}::int * interval '1 second' where order_id = ${id}`));
  const deadline = async (s: Own, id: number) => (await sellerBankTransferOrder(s.me, id))!.expiresAt;
  const extend = async (s: Own, id: number, days: number) => extendBankTransfer(s.me, { orderId: id, days, from: (await deadline(s, id)).toISOString() });
  const statusOf = async (id: number) => (await admin.execute<{ status: string }>(sql`select status from "order" where id = ${id}`))[0]!.status;
  async function transferStore(slug: string) {
    const s = await ownStore(slug);
    await bank(s);
    return { s, id: await codOrder(s, { paymentMethod: "bank_transfer", buyerEmail: "budi@example.com" }) };
  }

  it("moves one deadline for every reader and leaves the frozen record alone", async () => {
    const { s, id } = await transferStore("t204-ext");
    const frozen = await admin.execute(sql`select * from order_bank_transfer where order_id = ${id}`);
    const first = await deadline(s, id);
    const { expiresAt } = await extend(s, id, 2);
    expect(expiresAt.getTime() - first.getTime()).toBe(2 * DAY);
    expect(await admin.execute(sql`select * from order_bank_transfer where order_id = ${id}`)).toEqual(frozen);

    // The original window is over, the extension is not: seller, buyer, mail, WhatsApp, upload and the sweep all follow the extension.
    await windowEnds(id, -60);
    expect(await deadline(s, id)).toEqual(expiresAt);
    const seen = (await buyerBankTransfer(db, { storeId: s.storeId, orderId: id }))!;
    expect([seen.expiresAt, seen.canUpload]).toEqual([expiresAt, true]);
    const wibText = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(expiresAt);
    expect(decodeURIComponent((await buyerChats(s.me, [id])).get(id)!)).toContain(`sebelum ${wibText} WIB`);
    await runOnce(platform, { workerId: "t204" }); // the order mail is written now, from the deadline in force
    expect(await admin.execute(sql`select 1 from mail_outbox where to_email = 'budi@example.com' and text_body like ${`%sebelum ${wibText} WIB%`}`)).toHaveLength(1);
    expect(await expireBankTransferOrders(admin)).toBe(0);
    expect(await statusOf(id)).toBe("awaiting_payment");
    await windowEnds(id, -3_600);

    const late = await codOrder(s, { paymentMethod: "bank_transfer" });
    await extend(s, late, 1);
    await windowEnds(late, -60);
    await withoutGuard("order_bank_transfer_extension", "order_bank_transfer_extension_guard", () => admin.execute(sql`update order_bank_transfer_extension set previous_expires_at = now() - interval '1 day', expires_at = now() - interval '1 second' where order_id = ${late}`));
    expect(await code(uploadPaymentProof(db, { storeId: s.storeId, orderId: late }, [PNG], async () => undefined))).toBe("window_closed");
    expect(await expireBankTransferOrders(admin, 1)).toBe(1); // the extended deadline ends the order too, and an older extended order does not take its place in a full sweep
    expect([await statusOf(late), await statusOf(id)]).toEqual(["cancelled", "awaiting_payment"]);
    await uploadPaymentProof(db, { storeId: s.storeId, orderId: id }, [PNG], async () => undefined);
  });

  it("adds 1, 2 or 3 days, seven in all, once per shown deadline, and only for the owner of an unpaid order in time", async () => {
    const { s, id } = await transferStore("t204-ext-limit");
    const shown = (await deadline(s, id)).toISOString();
    const press = (days: number, from = shown, me = s.me) => code(extendBankTransfer(me, { orderId: id, days, from }));
    expect((await sellerBankTransferOrder(s.me, id))!.extendDays).toEqual([1, 2, 3]);
    expect(await press(4)).not.toBe("ok");
    expect(await press(0)).not.toBe("ok");
    expect(await press(3)).toBe("ok");
    expect(await press(3)).toBe("conflict"); // the same form again
    await extend(s, id, 3);
    expect((await sellerBankTransferOrder(s.me, id))!.extendDays).toEqual([1]);
    expect(await code(extend(s, id, 2))).toBe("extend_limit");
    await extend(s, id, 1);
    const full = (await sellerBankTransferOrder(s.me, id))!;
    expect([full.expiresAt.getTime() - new Date(shown).getTime(), full.extendDays, full.extensions.map((x) => x.days)]).toEqual([7 * DAY, [], [3, 3, 1]]);
    expect(await press(1, shown, { ...s.me, role: "staff" })).toBe("forbidden");
    expect(await code(extendBankTransfer((await ownStore("t204-ext-other")).me, { orderId: id, days: 1, from: shown }))).toBe("not_found");

    const late = await codOrder(s, { paymentMethod: "bank_transfer" });
    await windowEnds(late, -1);
    expect(await code(extend(s, late, 1))).toBe("window_closed");
    const paid = await codOrder(s, { paymentMethod: "bank_transfer" });
    await confirmBankTransfer(s.me, { orderId: paid, reason: "mutasi BCA cocok" });
    expect(await code(extend(s, paid, 1))).toBe("not_awaiting");
    expect((await sellerBankTransferOrder(s.me, paid))!.extendDays).toEqual([]);
  });

  it("keeps the rules in the database", async () => {
    const { s, id } = await transferStore("t204-ext-db");
    const staff = await makeUser("t204-ext-staff@example.invalid");
    await admin.insert(membership).values({ storeId: s.storeId, userId: staff, role: "staff" });
    const before = await deadline(s, id);
    const insert = (orderId: number, seq: number, days: number, actor = s.ownerId) =>
      withStore(db, s.storeId, (tx) => tx.execute(sql`insert into order_bank_transfer_extension (store_id, order_id, seq, days, previous_expires_at, expires_at, actor_user_id) values (${s.storeId}, ${orderId}, ${seq}, ${days}, now(), now() + interval '90 days', ${actor})`)).then(() => "ok", pg);
    expect(await insert(id, 1, 1, staff)).toMatch(/only an owner/);
    expect(await insert(id, 2, 1)).toMatch(/follow each other/);
    expect(await insert(id, 1, 4)).toMatch(/order_bank_transfer_extension_chk/);
    for (const [seq, days] of [[1, 3], [2, 3]] as const) expect(await insert(id, seq, days)).toBe("ok");
    expect((await deadline(s, id)).getTime() - before.getTime()).toBe(6 * DAY); // never the 90 days the writer asked for
    expect(await insert(id, 3, 2)).toMatch(/at most seven days/);
    expect(await insert(await codOrder(s), 1, 1)).toMatch(/only an unpaid bank-transfer order/);
    const late = await codOrder(s, { paymentMethod: "bank_transfer" });
    await windowEnds(late, -1);
    expect(await insert(late, 1, 1)).toMatch(/before it passes/);
    for (const change of [sql`update order_bank_transfer_extension set days = 1`, sql`delete from order_bank_transfer_extension`]) expect(await withStore(db, s.storeId, (tx) => tx.execute(change)).then(() => "ok", pg)).toMatch(/permission denied/);
    expect(await admin.execute(sql`update order_bank_transfer_extension set days = 1`).then(() => "ok", pg)).toMatch(/never changed/);
  });

  it("an extension and the expiry sweep that meet on one order: whoever holds it first decides, never both", async () => {
    const { s, id } = await transferStore("t204-ext-race");
    const from = (await deadline(s, id)).toISOString();
    // The extension holds the order, and the deadline passes for the sweep's scan while it waits for the lock.
    await windowEnds(id, 1);
    const near = (await deadline(s, id)).toISOString();
    let sweep: Promise<number> | undefined;
    await withStore(db, s.storeId, async (tx) => {
      await extendBankTransfer({ ...s.me, exec: tx }, { orderId: id, days: 1, from: near });
      await new Promise((r) => setTimeout(r, 1_300));
      sweep = expireBankTransferOrders(admin); // scans now: the uncommitted extension is invisible, the order looks overdue
      await new Promise((r) => setTimeout(r, 500));
    });
    expect(await sweep).toBe(0);
    expect(await statusOf(id)).toBe("awaiting_payment");

    // The sweep first: the cancelled order gets no extension.
    const gone = await codOrder(s, { paymentMethod: "bank_transfer" });
    await windowEnds(gone, -1);
    expect(await expireBankTransferOrders(admin)).toBe(1);
    expect(await code(extendBankTransfer(s.me, { orderId: gone, days: 1, from }))).toBe("not_awaiting");
    expect(await admin.execute(sql`select 1 from order_bank_transfer_extension where order_id = ${gone}`)).toHaveLength(0);
  });
});
