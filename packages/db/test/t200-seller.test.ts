import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, confirmBankTransfer, expireBankTransferOrders, rejectPaymentProof, removeBankAccount, sellerBankTransferOrder, uploadPaymentProof } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { acceptInvitation, createInvitation, dbMailer, listInvitations, listOutbox, previewInvitation, resendInvitation, revokeInvitation } from "../src/platform/accounts.ts";
import type { SellerScope } from "../src/platform/scoped.ts";
import { saveVoucher } from "../src/promotions/manage.ts";
import { auditLog, discount, mailOutbox, membership, order, orderFinancials, orderStatusHistory, stockAdjustment, storeInvitation, variant } from "../src/schema.ts";
import { buyerChats } from "../src/seller/commerce/buyer-contact.ts";
import { addVariant, createProduct, updateProduct } from "../src/seller/commerce/catalog.ts";
import { chatOrderChoices, chatOrderFrom, placeChatOrder } from "../src/seller/commerce/chat-order.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { addAccessLink } from "../src/seller/commerce/digital.ts";
import { saveVariantCosts } from "../src/seller/commerce/cost.ts";
import { inventoryCsv } from "../src/seller/commerce/inventory-export.ts";
import { inventoryPage, transitionOrder } from "../src/seller/commerce/orders.ts";
import { BATCH_MAX, stopOrders } from "../src/shipping/batch.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { codOrder, ownStore, type Own } from "./w3-own-store.ts";

// T-200: a voucher on a chat order, stopping several orders, the transfer reminder, an invitation sent again and the stock list as a file.

beforeEach(async () => {
  setProviderCheckTransport(new FakeProviderCheck());
  await admin.execute("truncate mail_outbox restart identity"); // no foreign key to the tables the shared helper empties
});
afterEach(() => setProviderCheckTransport(null));

type Store = Awaited<ReturnType<typeof makeStore>>;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { name?: string; code?: string }) => e.code ?? e.name ?? String(e));
let phones = 0;
const phone = () => `0819${String(++phones).padStart(8, "0")}`;
const { paymentChannel: _online, ...details } = buyer();
const chat = (s: Store, over: Record<string, unknown> = {}) => ({ ...details, idempotencyKey: randomUUID(), buyerPhone: phone(), items: [{ variantId: s.variantId, quantity: 2 }], ...over });
const window = () => ({ startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) });
const voucher = (s: Store, codeText: string, over: Record<string, unknown> = {}) => saveVoucher(s.owner, { kind: "percent", scope: "all", value: 1_000, code: codeText, ...window(), ...over });
const statusOf = async (id: number) => (await platform.select({ s: order.status }).from(order).where(eq(order.id, id)))[0]!.s;
const stockOf = async (id: number) => (await platform.select({ n: variant.stock }).from(variant).where(eq(variant.id, id)))[0]!.n;
const audits = (storeId: number, action: string) => platform.select().from(auditLog).where(and(eq(auditLog.storeId, storeId), eq(auditLog.action, action)));
async function staffOf(s: Store) {
  const id = await makeUser("staf");
  await platform.insert(membership).values({ storeId: s.storeId, userId: id, role: "staff" });
  return seller(id, s.storeId);
}
async function bankStore(slug: string) {
  const s = await ownStore(slug);
  const { id } = await addBank(s, "BCA", "1234567890");
  return { ...s, bankId: id };
}
const addBank = async (s: Own, bankCode: string, accountNumber: string) => addBankAccount(s.me, { bankCode, accountNumber, holderName: "Budi Pemilik", proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
const transfer = (s: Own, over: Record<string, unknown> = {}) => codOrder(s, { paymentMethod: "bank_transfer", ...over });
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const sendProof = (s: Store, orderId: number) => uploadPaymentProof(db, { storeId: s.storeId, orderId }, [PNG], async () => {});

describe("B2: a voucher on a chat order", () => {
  it("takes off what the checkout takes off for the same buyer basket, and counts as one use", async () => {
    const s = await makeStore("toko-a", { stock: 20 });
    const v = await voucher(s, "HEMAT10");
    const web = await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 2 }, "add"), buyer({ buyerPhone: phone(), voucherCode: "HEMAT10" }), fakeProviders);
    const byChat = await placeChatOrder(s.owner, chat(s, { voucherCode: " hemat10 " }), fakeProviders);
    const money = async (id: number) => { const [f] = await platform.select().from(orderFinancials).where(eq(orderFinancials.orderId, id)); return [f!.goodsDiscountIdr, f!.shippingDiscountIdr, f!.payableIdr, f!.buyerFeeIdr]; };
    expect(await money(byChat.orderId)).toEqual(await money(web.orderId));
    expect((await money(byChat.orderId))[0]).toBe(20_000);
    expect((await platform.select().from(discount).where(eq(discount.id, v.id)))[0]!.usedCount).toBe(2);
  });

  it("another store's, an expired, a used-up and an unmet voucher are refused; no order is made, no stock and no use is taken", async () => {
    const [a, b] = [await makeStore("toko-a", { stock: 20 }), await makeStore("toko-b")];
    await voucher(b, "TETANGGA");
    await voucher(a, "LEWAT1", { startsAt: new Date(Date.now() - 7_200_000), endsAt: new Date(Date.now() - 3_600_000) });
    const once = await voucher(a, "SEKALI1", { usageLimit: 1 });
    await voucher(a, "BESAR1", { minPurchaseIdr: 1_000_000 });
    const own = await createProduct(a.owner, { title: "Topi", status: "draft", variant: { title: "M", price: 10_000, stock: 1, weightGrams: 100 } });
    await voucher(a, "TOPI1", { scope: "product", productId: own });
    await expect(placeChatOrder(a.owner, chat(a, { voucherCode: "TOPI1" }), fakeProviders)).rejects.toMatchObject({ code: "voucher_scope", message: "Voucher tidak berlaku untuk isi pesanan ini." }); // a member has no cart
    await placeChatOrder(a.owner, chat(a, { voucherCode: "SEKALI1" }), fakeProviders);
    const before = await stockOf(a.variantId);
    for (const [voucherCode, refusal] of [["TETANGGA", "voucher_unavailable"], ["LEWAT1", "voucher_unavailable"], ["SEKALI1", "voucher_unavailable"], ["BESAR1", "voucher_minimum"]] as const)
      expect([voucherCode, await code(placeChatOrder(a.owner, chat(a, { voucherCode }), fakeProviders))]).toEqual([voucherCode, refusal]);
    expect(await platform.select({ id: order.id }).from(order)).toHaveLength(1);
    expect(await stockOf(a.variantId)).toBe(before);
    expect((await platform.select().from(discount).where(eq(discount.id, once.id)))[0]!.usedCount).toBe(1);
  });
});

describe("B3: stopping several orders with one reason", () => {
  it("rejects each order that waits for a confirmation, puts its stock back once, and says per order what happened", async () => {
    const [s, other] = [await makeStore("toko-a", { stock: 20 }), await makeStore("toko-b", { stock: 20 })];
    const place = async (x: Store) => (await placeOrder(db, await setCartLine(x.sf, undefined, { variantId: x.variantId, quantity: 2 }, "add"), buyer({ buyerPhone: phone() }))).orderId;
    const [one, confirmed, held, two, foreign] = [await place(s), await place(s), await place(s), await place(s), await place(other)];
    await transitionOrder(s.owner, confirmed, "confirm");
    await transitionOrder(s.owner, held, "hold", { reason: "tunggu balasan pembeli" });
    const input = { orderIds: [one, confirmed, held, foreign, two, one].map(String), step: "reject", reason: "Tidak bisa dihubungi" };
    const staff = await staffOf(s);
    expect((await stopOrders(staff, input)).map((r) => [r.orderId, r.outcome])).toEqual([[one, "done"], [confirmed, "refused"], [held, "refused"], [foreign, "refused"], [two, "done"]]);
    expect(await Promise.all([one, confirmed, held, foreign, two].map(statusOf))).toEqual(["cancelled", "placed", "on_hold", "awaiting_confirmation", "cancelled"]);
    expect([await stockOf(s.variantId), await stockOf(other.variantId)]).toEqual([20 - 4, 20 - 2]);
    expect((await stopOrders(staff, input)).map((r) => r.outcome)).toEqual(Array(5).fill("refused")); // a second run changes nothing
    expect(await stockOf(s.variantId)).toBe(20 - 4);
    const [h] = await platform.select().from(orderStatusHistory).where(and(eq(orderStatusHistory.orderId, one), eq(orderStatusHistory.toStatus, "cancelled")));
    expect(h).toMatchObject({ actorUserId: staff.userId, note: "Tidak bisa dihubungi" });
  });

  it("cancels only what is still unpaid: an order whose buyer sent a proof, a paid one and a COD order stay as they are", async () => {
    const s = await bankStore("t200-batal");
    const [open, proof, paid, cod, refusedProof] = [await transfer(s), await transfer(s), await transfer(s), await codOrder(s), await transfer(s)];
    for (const id of [proof, refusedProof]) await sendProof(s, id);
    const [{ id: proofId }] = (await admin.execute(sql`select id from payment_proof where order_id = ${refusedProof}`)) as unknown as [{ id: string }];
    await rejectPaymentProof(s.me, { orderId: refusedProof, proofId, reason: "Bukan bukti transfer" });
    await confirmBankTransfer(s.me, { orderId: paid, reason: "Dana masuk di mutasi" });
    const before = await stockOf(s.variantId);
    const results = await stopOrders(s.owner, { orderIds: [open, proof, paid, cod, refusedProof], step: "cancel", reason: "Stok habis" });
    expect(results.map((r) => r.outcome)).toEqual(["done", "refused", "refused", "refused", "done"]);
    expect(results[1]!.message).toContain("bukti transfer");
    expect(await Promise.all([open, proof, paid, cod, refusedProof].map(statusOf))).toEqual(["cancelled", "awaiting_payment", "placed", "awaiting_confirmation", "cancelled"]);
    expect(await stockOf(s.variantId)).toBe(before + 2);
    expect(await platform.select().from(stockAdjustment).where(eq(stockAdjustment.orderId, open))).toHaveLength(1);
    expect(await transitionOrder(s.owner, proof, "cancel", { reason: "Pembeli minta batal" })).toBe("cancelled"); // looked at, one at a time, it still can be
  });

  it("staff cannot cancel an unpaid order whose buyer sent a proof, alone or in a run, and are told who looks at it; the owner still can (ROLE-1)", async () => {
    const s = await bankStore("t218-staf");
    const staff = await staffOf(s);
    const [open, proof, looked, paid] = [await transfer(s), await transfer(s), await transfer(s), await transfer(s)];
    for (const id of [proof, looked]) await sendProof(s, id);
    // The mail about the proof is the owner's and opens the order (FEAT-7).
    const mail = (await platform.select().from(mailOutbox)).filter((m) => m.subject === `Bukti transfer untuk pesanan #${proof}`);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.textBody).toMatch(new RegExp(`Buka pesanannya: https?://\\S+/seller/orders/${proof}$`));
    await confirmBankTransfer(s.me, { orderId: paid, reason: "Dana masuk di mutasi" });
    const before = await stockOf(s.variantId);
    const reason = { reason: "Pembeli tidak bayar" };
    await expect(transitionOrder(staff, proof, "cancel", reason)).rejects.toMatchObject({ code: "proof_waiting", message: "Pembeli sudah kirim bukti transfer. Pemilik toko yang mengeceknya." });
    expect((await stopOrders(staff, { orderIds: [proof], step: "cancel", reason: "Pembeli tidak bayar" }))[0]).toMatchObject({ outcome: "refused", message: "Pembeli sudah kirim bukti transfer. Pemilik toko yang mengeceknya." });
    expect([await statusOf(proof), await stockOf(s.variantId)]).toEqual(["awaiting_payment", before]);
    // The page tells staff that a proof waits, and nothing else about it.
    expect(await sellerBankTransferOrder(staff, proof)).toMatchObject({ proofs: null, proofWaiting: true });
    expect(await sellerBankTransferOrder(staff, open)).toMatchObject({ proofs: null, proofWaiting: false });
    // Without a proof that waits staff cancel as before, a paid order too.
    for (const id of [open, paid]) expect(await transitionOrder(staff, id, "cancel", reason)).toBe("cancelled");
    expect(await transitionOrder(s.me, looked, "cancel", reason)).toBe("cancelled");
    expect(await sellerBankTransferOrder(s.me, looked)).toMatchObject({ proofWaiting: false });
  });

  it("refuses a missing reason, another step, too many orders and a member who may not fulfil, before touching an order", async () => {
    const s = await makeStore("toko-a");
    const { orderId } = await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer());
    const ok = { orderIds: [orderId], step: "reject", reason: "Pesanan ganda" };
    for (const bad of [{ ...ok, reason: "" }, { ...ok, reason: "abc" }, { ...ok, step: "confirm" }, { ...ok, step: "hold" }, { ...ok, orderIds: [] }, { ...ok, orderIds: Array.from({ length: BATCH_MAX + 1 }, (_, i) => orderId + i) }])
      expect(await code(stopOrders(s.owner, bad)), JSON.stringify(bad)).toBe("ZodError");
    expect(await code(stopOrders({ ...s.owner, role: "viewer" as never }, ok))).toBe("forbidden");
    expect(await statusOf(orderId)).toBe("awaiting_confirmation");
  });
});

describe("FEAT-2: money that came in after the deadline", () => {
  it("is confirmed on a new order made from the cancelled one, which stays closed: stock is taken once and one payment counts", async () => {
    const s = await bankStore("t218-telat");
    const start = await stockOf(s.variantId);
    const late = await transfer(s);
    const taken = start - (await stockOf(s.variantId));
    expect(taken).toBeGreaterThan(0);
    await admin.execute(sql`alter table order_bank_transfer disable trigger user`);
    await admin.execute(sql`update order_bank_transfer set created_at = now() - interval '2 days', expires_at = now() - interval '1 minute' where order_id = ${late}`);
    await admin.execute(sql`alter table order_bank_transfer enable trigger user`);
    expect(await expireBankTransferOrders(platform)).toBe(1);
    expect([await statusOf(late), await stockOf(s.variantId)]).toEqual(["cancelled", start]);
    // The closed order takes no money, whoever asks.
    expect(await code(confirmBankTransfer(s.me, { orderId: late, reason: "Dana masuk di mutasi" }))).toBe("not_awaiting");
    const from = (await chatOrderFrom(s.me, late))!;
    expect(from.items).toEqual([{ variantId: s.variantId, quantity: taken }]);
    const again = await transfer(s);
    await confirmBankTransfer(s.me, { orderId: again, reason: "Dana masuk di mutasi" });
    expect(await code(confirmBankTransfer(s.me, { orderId: again, reason: "Dana masuk di mutasi" }))).toBe("already_confirmed");
    expect([await statusOf(late), await statusOf(again), await stockOf(s.variantId)]).toEqual(["cancelled", "placed", start - taken]);
    const paid = await platform.select({ id: order.id, paidAt: order.paidAt }).from(order).where(eq(order.storeId, s.storeId));
    expect(paid.filter((o) => o.paidAt).map((o) => o.id)).toEqual([again]);
  });
});

describe("B4: reminding a buyer of a bank transfer", () => {
  const textOf = (url: string | undefined) => new URL(url!).searchParams.get("text")!;
  const one = async (scope: SellerScope, id: number) => textOf((await buyerChats(scope, [id])).get(id));

  it("names the bill, the deadline and the account the order was placed with, also after the store changed its account", async () => {
    const s = await bankStore("t200-ingat");
    const id = await transfer(s);
    await removeBankAccount(s.me, { id: s.bankId, proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
    await addBank(s, "MANDIRI", "9876543210987");
    const [f] = await platform.select().from(orderFinancials).where(eq(orderFinancials.orderId, id));
    const text = await one(s.owner, id);
    expect(text).toContain(`Pesanan #${id} belum dibayar`);
    expect(text).toContain(`transfer Rp ${new Intl.NumberFormat("id-ID").format(f!.payableIdr + f!.buyerFeeIdr)} ke BCA 1234567890 a.n. Budi Pemilik sebelum`);
    expect(text).toContain("WIB");
    expect(text.endsWith("Kalau sudah transfer, kirim buktinya sebelum batas waktu, supaya pesanan tidak batal otomatis.")).toBe(true);
    expect(text).not.toContain("9876543210987");
    expect(await one(s.owner, await transfer(s))).toContain("MANDIRI 9876543210987");
  });

  it("asks for no money once a proof waits, after the deadline, for a paid or cancelled order, and never for another store", async () => {
    const [s, other] = [await bankStore("t200-diam"), await makeStore("toko-b")];
    const [proof, late, paid, gone] = [await transfer(s), await transfer(s), await transfer(s), await transfer(s)];
    await sendProof(s, proof);
    await admin.execute(sql`alter table order_bank_transfer disable trigger user`);
    await admin.execute(sql`update order_bank_transfer set created_at = now() - interval '2 days', expires_at = now() - interval '1 minute' where order_id = ${late}`);
    await admin.execute(sql`alter table order_bank_transfer enable trigger user`);
    await confirmBankTransfer(s.me, { orderId: paid, reason: "Dana masuk di mutasi" });
    await transitionOrder(s.owner, gone, "cancel", { reason: "Pembeli minta batal" });
    for (const id of [proof, late, paid, gone]) {
      const text = await one(s.owner, id);
      expect(text).toContain(`soal pesanan #${id}`);
      expect(text).not.toContain("1234567890");
    }
    expect((await buyerChats(other.owner, [proof, late])).size).toBe(0);
  });

  it("asks for no money when the voucher covers the whole bill", async () => {
    const s = await bankStore("t200-gratis");
    const id = await createProduct(s.me, { title: "Kursus", kind: "digital", status: "draft", variant: { title: "Akses", price: 50_000, stock: 0 } });
    await addAccessLink(s.me, id, { url: "https://materi.example/kursus", label: "Materi" });
    await updateProduct(s.me, id, { title: "Kursus", description: "", kind: "digital", status: "active", slug: null });
    await voucher({ ...s, owner: s.me }, "PENUH1", { value: 10_000 });
    const items = [{ variantId: (await chatOrderChoices(s.me, "Kursus"))[0]!.variantId, quantity: 1 }];
    const { orderId } = await placeChatOrder(s.me, { idempotencyKey: randomUUID(), buyerName: "Budi", buyerPhone: phone(), buyerEmail: "budi@example.test", paymentMethod: "bank_transfer", voucherCode: "PENUH1", items }, fakeProviders);
    const text = await one(s.me, orderId);
    expect(text).toContain(`soal pesanan #${orderId}`);
    expect(text).not.toContain("transfer Rp");
  });
});

describe("B7: an invitation sent again", () => {
  const acceptUrl = (token: string) => `http://localhost:3000/invite/${token}`;
  const lastToken = async () => /\/invite\/([A-Za-z0-9_-]+)/.exec((await listOutbox(platform, 1))[0]!.textBody)![1]!;
  const invite = (s: Store, email: string) => createInvitation(s.owner, dbMailer(db), { email, role: "staff" }, acceptUrl);

  it("mails a new link with the same address and role and ends the old one; a second click on the old row sends nothing", async () => {
    const s = await makeStore("toko-a");
    const id = await invite(s, "baru@example.com");
    const old = await lastToken();
    const results = await Promise.allSettled([resendInvitation(s.owner, id, acceptUrl), resendInvitation(s.owner, id, acceptUrl)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await platform.select().from(mailOutbox)).toHaveLength(2);
    const fresh = await lastToken();
    expect(await previewInvitation(db, old)).toMatchObject({ status: "revoked" });
    expect(await previewInvitation(db, fresh)).toMatchObject({ status: "pending", email: "baru@example.com", role: "staff" });
    expect(await listInvitations(s.owner)).toMatchObject([{ email: "baru@example.com", role: "staff", status: "pending", mail: "waiting" }]);
    expect(await audits(s.storeId, `invite.create:${(await listInvitations(s.owner))[0]!.id}:staff`)).toHaveLength(1);
  });

  it("sent again while the same address is invited anew leaves one working link", async () => {
    const s = await makeStore("toko-a");
    for (let i = 0; i < 6; i++) {
      const email = `bareng${i}@example.com`;
      const id = await invite(s, email);
      await Promise.allSettled([invite(s, email), resendInvitation(s.owner, id, acceptUrl)]);
      expect((await listInvitations(s.owner)).filter((x) => x.email === email)).toHaveLength(1);
    }
  });

  it("an expired one can be sent again; an accepted or revoked one, another store's, a present member and a staff account are refused without a mail", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const expired = await invite(a, "telat@example.com");
    await platform.update(storeInvitation).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(storeInvitation.id, expired));
    const again = await resendInvitation(a.owner, expired, acceptUrl);
    const used = await lastToken();
    await acceptInvitation(db, used, { kind: "new", name: "Telat", passwordHash: "x" });
    const gone = await invite(a, "batal@example.com");
    await revokeInvitation(a.owner, gone);
    const open = await invite(a, "buka@example.com");
    const joined = await invite(a, "sudah@example.com");
    const userId = await makeUser("sudah");
    await admin.execute(sql`update "user" set email = 'Sudah@example.com' where id = ${userId}`);
    await platform.insert(membership).values({ storeId: a.storeId, userId, role: "staff" });
    const mails = (await platform.select().from(mailOutbox)).length;
    expect(await code(resendInvitation(a.owner, again, acceptUrl))).toBe("not_found");
    expect(await code(resendInvitation(a.owner, gone, acceptUrl))).toBe("not_found");
    expect(await code(resendInvitation(b.owner, open, acceptUrl))).toBe("not_found");
    expect(await code(resendInvitation(a.owner, joined, acceptUrl))).toBe("already_member");
    expect(await code(resendInvitation(await staffOf(a), open, acceptUrl))).toBe("forbidden");
    expect(await platform.select().from(mailOutbox)).toHaveLength(mails);
    expect((await listInvitations(a.owner)).map((i) => i.id)).toEqual([joined, open]);
  });

  it("shows where each mail stands, by its own invitation only", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    await invite(a, "satu@example.com");
    await invite(a, "dua@example.com");
    await invite(a, "tiga@example.com");
    await invite(b, "satu@example.com");
    const set = (email: string, state: "accepted" | "bounced") => platform.update(mailOutbox).set({ deliveryStatus: state }).where(and(eq(mailOutbox.toEmail, email), eq(mailOutbox.expiresAt, sql`(select expires_at from store_invitation where email = ${email} and store_id = ${a.storeId})`)));
    await set("satu@example.com", "accepted");
    await set("dua@example.com", "bounced");
    expect((await listInvitations(a.owner)).map((i) => [i.email, i.mail])).toEqual([["tiga@example.com", "waiting"], ["dua@example.com", "failed"], ["satu@example.com", "sent"]]);
    expect((await listInvitations(b.owner)).map((i) => i.mail)).toEqual(["waiting"]);
  });
});

describe("B8: the stock list as a file", () => {
  const parse = (csv: string) => csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!.replaceAll('""', '"')));
  const table = (csv: string) => { const [head, ...rows] = parse(csv); return rows.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i]!]))); };

  it("holds the rows of the page under the same filter, in the same order, and nothing of another store", async () => {
    const [s, other] = [await makeStore("toko-a", { stock: 9 }), await makeStore("toko-b")];
    await addVariant(s.owner, s.productId, { title: "Habis", sku: "SKU-0", price: 50_000, stock: 0, weightGrams: 500 });
    await addVariant(s.owner, s.productId, { title: "Bebas", price: 60_000, trackStock: false, weightGrams: 500 });
    await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 2 }, "add"), buyer());
    for (const filter of [{}, { level: "out" as const }, { q: "sku-0" }, { sort: "price" as const, dir: "desc" as const }]) {
      const [out, page] = [await inventoryCsv(s.owner, filter), await inventoryPage(s.owner, filter)];
      expect([out.rows, out.truncated]).toEqual([page.total, false]);
      expect(table(out.csv).map((r) => [r.variant, r.price_idr, r.stock, r.reserved])).toEqual(page.rows.map((r) => [r.variantTitle, String(r.price), r.trackStock ? String(r.stock) : "", String(r.reserved)]));
    }
    expect(table((await inventoryCsv(s.owner)).csv).find((r) => r.variant === "M")).toMatchObject({ product: "Kaos toko-a", stock: "7", reserved: "2" });
    expect((await inventoryCsv(other.owner)).csv).not.toContain("toko-a");
  });

  it("gives the cost to the owner only: for staff the column does not exist", async () => {
    const s = await makeStore("toko-a");
    await saveVariantCosts(s.owner, s.productId, [{ variantId: s.variantId, cost: "43210" }]);
    expect(table((await inventoryCsv(s.owner)).csv)[0]).toMatchObject({ cost_idr: "43210" });
    const { csv } = await inventoryCsv(await staffOf(s));
    expect(parse(csv)[0]).not.toContain("cost_idr");
    expect(csv).not.toContain("43210");
    expect(await code(inventoryCsv({ ...s.owner, role: "viewer" as never }))).toBe("forbidden");
  });

  it("neutralises formula cells and leaves an audit entry with the filter, never the typed text", async () => {
    const s = await makeStore("toko-a");
    await createProduct(s.owner, { title: '=HYPERLINK("http://x")', status: "draft", variant: { title: "+1", sku: "@SUM(A1)", price: 1_000, stock: 1, weightGrams: 100 } });
    const out = await inventoryCsv(s.owner, { q: "hyperlink", status: "draft" });
    expect(table(out.csv)).toMatchObject([{ product: `'=HYPERLINK("http://x")`, variant: "'+1", sku: "'@SUM(A1)" }]);
    const [entry] = await audits(s.storeId, "inventory.export");
    expect(entry).toMatchObject({ actorUserId: s.ownerId, actorCapability: "catalog.read", accessLevel: "export", outcome: "allowed" });
    expect(entry!.reason).toMatch(/^rows:1 status:draft cost:yes q:sha256-[0-9a-f]{16}$/);
  });
});
