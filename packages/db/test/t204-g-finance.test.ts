import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, confirmBankTransfer } from "../src/payments/bank-transfer.ts";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { sellerCollected, sellerDashboard } from "../src/seller/commerce/dashboard.ts";
import { INCOME_CSV_COLUMNS, sellerIncome, sellerIncomeCsv, sellerMoneyIn } from "../src/seller/commerce/income.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { deliver } from "./deliver.ts";
import { admin } from "./helpers.ts";
import { withoutGuard } from "./t37-fixtures.ts";
import { codOrder, ownStore, type Own } from "./w3-own-store.ts";

// T-204, lane finance: COD at the courier (S-01).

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

beforeEach(async () => {
  setProviderCheckTransport(new FakeProviderCheck());
  await admin.execute(sql`truncate shipping_area, provider_live_setting`);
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
