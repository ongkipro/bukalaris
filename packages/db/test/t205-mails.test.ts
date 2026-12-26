import { and, eq, like, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { ORDER_NOTIFY } from "../src/ops/jobs/notify.ts";
import { periodKey } from "../src/ops/jobs/scheduler.ts";
import { SOLD_OUT, SOLD_OUT_CHECK } from "../src/ops/jobs/sold-out.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, confirmBankTransfer, extendBankTransfer, rejectPaymentProof, removeBankAccount, sellerBankTransfer, setBankTransferSettings, uploadPaymentProof } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { withStore } from "../src/platform/tenant.ts";
import { job, mailOutbox, membership, orderNotification, shipment } from "../src/schema.ts";
import { setVariantHidden } from "../src/seller/commerce/catalog.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { SHIPMENT_ALERT, shipmentAlertMail, shipmentAlertOf } from "../src/shipping/alerts.ts";
import { bookShipment, OWN_UNCERTAIN_MESSAGE, PAID_WAITING_MESSAGE, RELEASED_MESSAGE, setBookingAdapter, SHIPMENT_TRACK, type BookingAdapter, type TrackingResult } from "../src/shipping/fulfillment.ts";
import { MengantarError } from "../src/shipping/mengantar/client.ts";
import { createLandingPageFromProduct, getLandingPage, publishLandingPage, unpublishLandingPage } from "../src/storefront/landing.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { addVariant, admin, buyer, db, makeStore, makeUser, platform } from "./helpers.ts";
import { codOrder, ownStore, type Own } from "./w3-own-store.ts";

// T-205: the mails that were missing. Every mail is read from `mail_outbox`; nothing leaves the machine.

type Store = Awaited<ReturnType<typeof makeStore>>;
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const mails = async (subject: string) => platform.select({ to: mailOutbox.toEmail, subject: mailOutbox.subject, text: mailOutbox.textBody, html: mailOutbox.htmlBody }).from(mailOutbox).where(like(mailOutbox.subject, `%${subject}%`)).orderBy(mailOutbox.id);
const drain = async () => { for (let i = 0; i < 8; i++) if ((await runOnce(platform, { workerId: "t205", batch: 50 })).length === 0) return; };
const raw = (q: ReturnType<typeof sql>) => admin.transaction(async (tx) => { await tx.execute(sql`set local session_replication_role = replica`); await tx.execute(q); });
const secondOwner = async (s: Store, name: string) => platform.insert(membership).values({ storeId: s.storeId, userId: await makeUser(name), role: "owner" });

beforeEach(async () => {
  setProviderCheckTransport(new FakeProviderCheck());
  await admin.execute(sql`truncate mail_outbox, shipping_area`);
});
afterEach(() => { setProviderCheckTransport(null); setBookingAdapter(null); });

const account = (s: Own, accountNumber = "1234567890") => issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP).then((proofId) => addBankAccount(s.me, { bankCode: "BCA", accountNumber, holderName: "Budi Pemilik", proofId }));
const settings = async (s: Own, over: Record<string, unknown>) => setBankTransferSettings(s.me, { enabled: true, paymentWindowHours: 24, revision: (await sellerBankTransfer(s.me)).revision, ...over });

describe("N-01 the buyer hears what the store decided on a transfer", () => {
  const transfer = async (slug: string, over: Record<string, unknown> = {}) => {
    const s = await ownStore(slug);
    await account(s);
    await settings(s, { uniqueCode: true });
    const orderId = await codOrder(s, { paymentMethod: "bank_transfer", buyerEmail: "budi@example.com", ...over });
    const [row] = await admin.execute<{ due: string }>(sql`select (o.total + t.unique_code)::text as due from "order" o join order_bank_transfer t on t.order_id = o.id where o.id = ${orderId}`);
    return { s, orderId, due: Number(row!.due).toLocaleString("id-ID"), ref: { storeId: s.storeId, orderId } };
  };
  const send = (ref: { storeId: number; orderId: number }) => uploadPaymentProof(db, ref, [PNG], async () => {});

  it("mails the exact amount once when the transfer is confirmed", async () => {
    const { s, orderId, due } = await transfer("t205-paid");
    await confirmBankTransfer(s.me, { orderId, reason: "cocok di mutasi" });
    expect(await code(confirmBankTransfer(s.me, { orderId, reason: "cocok di mutasi" }))).toBe("already_confirmed");
    await drain();
    const [m, ...rest] = await mails(`Pembayaran pesanan #${orderId}`);
    expect(rest).toEqual([]);
    expect(m).toMatchObject({ to: "budi@example.com" });
    expect(m!.text).toContain(due);
    expect(m!.text).toContain(`/o/${orderId}.`);
    expect(m!.text).not.toContain("Akses produk digital");
    expect(m!.text).not.toContain("1234567890");
  });
  it("says where a digital product opens, never the access link itself", async () => {
    const { s, orderId } = await transfer("t205-digital");
    await raw(sql`update "order" set has_digital = true where id = ${orderId}`);
    await confirmBankTransfer(s.me, { orderId, reason: "cocok di mutasi" });
    await drain();
    expect((await mails(`Pembayaran pesanan #${orderId}`))[0]!.text).toContain("halaman status pesanan, bagian Akses produk digital");
  });
  it("mails each rejected proof once with its reason, the amount and the deadline as extended", async () => {
    const { s, orderId, due, ref } = await transfer("t205-reject");
    const from = (await admin.execute<{ at: Date }>(sql`select expires_at as at from order_bank_transfer where order_id = ${orderId}`))[0]!.at;
    const { expiresAt } = await extendBankTransfer(s.me, { orderId, days: 2, from: new Date(from).toISOString() });
    for (const reason of ["Fotonya <b>buram</b>", "Jumlahnya kurang"]) {
      await rejectPaymentProof(s.me, { orderId, proofId: (await send(ref)).id, reason });
      await drain();
    }
    const sent = await mails(`Bukti transfer pesanan #${orderId}`);
    expect(sent.map((m) => /Alasan dari penjual: (.*)/.exec(m.text)![1])).toEqual(["Fotonya <b>buram</b>", "Jumlahnya kurang"]);
    expect(sent[0]!.html).toContain("&lt;b&gt;buram");
    const until = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(expiresAt);
    for (const m of sent) { expect(m.to).toBe("budi@example.com"); expect(m.text).toContain(due); expect(m.text).toContain(until); }
    // The same jobs again (a lost lease) write nothing more.
    await platform.update(job).set({ status: "pending", nextAttemptAt: new Date(0) }).where(and(eq(job.kind, ORDER_NOTIFY), like(job.key, "%proof_rejected%")));
    await drain();
    expect(await mails(`Bukti transfer pesanan #${orderId}`)).toHaveLength(2);
  });
  it("asks for no new proof when the deadline passed, and says nothing once the order is paid", async () => {
    const a = await transfer("t205-late");
    const proof = await send(a.ref);
    await raw(sql`update order_bank_transfer set created_at = now() - interval '2 days', expires_at = now() - interval '1 minute' where order_id = ${a.orderId}`);
    await rejectPaymentProof(a.s.me, { orderId: a.orderId, proofId: proof.id, reason: "Bukan ke rekening kami" });
    await drain();
    const [m] = await mails(`Bukti transfer pesanan #${a.orderId}`);
    expect(m!.text).toContain("Batas waktu bayar pesanan ini sudah lewat");
    expect(m!.text).not.toContain("Kirim bukti yang baru");
    const b = await transfer("t205-then-paid");
    await rejectPaymentProof(b.s.me, { orderId: b.orderId, proofId: (await send(b.ref)).id, reason: "Belum masuk mutasi" });
    await confirmBankTransfer(b.s.me, { orderId: b.orderId, reason: "ternyata sudah masuk" });
    await drain();
    expect(await mails(`Bukti transfer pesanan #${b.orderId}`)).toEqual([]);
    expect(await mails(`Pembayaran pesanan #${b.orderId}`)).toHaveLength(1);
  });
  it("skips a buyer without an e-mail and a decision that was refused", async () => {
    const { s, orderId, ref } = await transfer("t205-nomail", { buyerEmail: undefined });
    const { id } = await send(ref);
    await rejectPaymentProof(s.me, { orderId, proofId: id, reason: "Fotonya buram" });
    expect(await code(rejectPaymentProof(s.me, { orderId, proofId: id, reason: "Fotonya buram" }))).toBe("proof_unavailable");
    await confirmBankTransfer(s.me, { orderId, reason: "cocok di mutasi" });
    await drain();
    expect(await platform.select().from(job).where(and(eq(job.kind, ORDER_NOTIFY), like(job.key, `notify:${orderId}:%buyer`)))).toEqual([]);
  });
});

describe("R-01 the owners hear that the bank accounts of the store changed", () => {
  it("tells every owner who added and removed which account, with the last four digits only", async () => {
    const s = await ownStore("t205-bank");
    await secondOwner(s, "t205-bank-two");
    const { id } = await account(s, "9988776655");
    await removeBankAccount(s.me, { id, proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
    const sent = [...(await mails("Rekening baru ditambahkan")), ...(await mails("Rekening dihapus"))];
    expect(sent).toHaveLength(4);
    expect(new Set(sent.map((m) => m.to)).size).toBe(2);
    for (const m of sent) {
      expect(m.text).toMatch(/BCA ••••6655 .* oleh \S+@\S+ pada .* WIB/);
      expect(m.text).toContain("Bukan kamu?");
      expect(m.text).not.toContain("9988776655");
    }
  });
  it("mails when the transfer is switched on or off, not for another setting", async () => {
    const s = await ownStore("t205-switch");
    await account(s);
    const count = async () => [(await mails("Transfer bank dinyalakan")).length, (await mails("Transfer bank dimatikan")).length];
    // A store that never saved this form has the transfer on: the first switch off is told, the first save that leaves it on is not.
    expect(await sellerBankTransfer(s.me)).toMatchObject({ enabled: true, revision: 0 });
    await settings(s, { enabled: false });
    expect(await count()).toEqual([0, 1]);
    await settings(s, { enabled: true });
    await settings(s, { enabled: true, paymentWindowHours: 48 });
    expect(await count()).toEqual([1, 1]);
    const other = await ownStore("t205-switch-on");
    await settings(other, { enabled: true });
    expect(await count()).toEqual([1, 1]);
  });
  it("sends nothing for a change that was refused or rolled back", async () => {
    const s = await ownStore("t205-refused");
    expect(await code(addBankAccount(s.me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi", proofId: "00000000-0000-4000-8000-000000000000" }))).toBe("reauth_required");
    expect(await code(settings(s, { revision: 99 }))).toBe("conflict");
    const proofId = await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP);
    await withStore(db, s.storeId, async (tx) => { await addBankAccount({ ...s.me, exec: tx } as never, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi", proofId }); throw new Error("undo"); }).catch((e: Error) => expect(e.message).toBe("undo"));
    expect([...(await mails("Rekening")), ...(await mails("Transfer bank"))]).toEqual([]);
  });
});

describe("N-02 the owners hear about a booking or a parcel that needs them", () => {
  const adapter = (over: Partial<BookingAdapter> = {}): BookingAdapter => ({
    pickupTime: async () => "T", cancelOrder: async () => {}, payUnpaid: async () => {},
    createOrder: async (i) => ({ providerOrderId: `MGT-${i.orderId}`, providerBatchId: `B-${i.orderId}`, trackingNumber: `RESI-${i.orderId}`, paid: true, providerStatus: "PENDING PICKUP" }),
    track: async () => ({ trackingNumber: null, providerStatus: "PENDING PICKUP", paid: null, history: [] }), ...over,
  });
  const refuse = async () => { throw new MengantarError("provider", "refused by Budi Santoso 081234567890"); };
  let phone = 0;
  async function placed(s: Store) {
    const cart = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    const { orderId } = await placeOrder(db, cart, buyer({ paymentMethod: "manual_transfer", buyerEmail: "budi@example.com", buyerPhone: `0819${String(++phone).padStart(8, "0")}` }));
    await transitionOrder(s.owner, orderId, "pay");
    await bookShipment(s.owner, orderId);
    await drain();
    return orderId;
  }
  const alertsDue = () => platform.update(job).set({ nextAttemptAt: new Date(0) }).where(and(eq(job.kind, SHIPMENT_ALERT), eq(job.status, "pending")));
  const tell = async () => { await alertsDue(); await drain(); };
  const read = async (orderId: number, providerStatus: string) => {
    const t: TrackingResult = { trackingNumber: null, providerStatus, paid: null, history: [] };
    setBookingAdapter(adapter({ track: async () => t }));
    await platform.update(job).set({ nextAttemptAt: new Date(0) }).where(and(eq(job.kind, SHIPMENT_TRACK), eq(job.status, "pending"), sql`${job.payload} ->> 'orderId' = ${String(orderId)}`));
    await drain();
  };
  const told = (orderId: number) => platform.select({ event: orderNotification.event }).from(orderNotification).where(and(eq(orderNotification.orderId, orderId), eq(orderNotification.recipient, "seller"), sql`${orderNotification.event} <> 'created'`)).orderBy(orderNotification.id).then((r) => r.map((x) => x.event));

  it("names each state it tells, and none that the store made or that solves itself", () => {
    const of = (status: string, lastError: string | null = null, providerStatus: string | null = null, providerOrderId: string | null = null) => shipmentAlertOf({ status: status as never, lastError, providerStatus, providerOrderId });
    expect([of("failed", "Ditolak"), of("unknown", OWN_UNCERTAIN_MESSAGE), of("awaiting_balance", "Saldo kurang"), of("problem"), of("in_transit", null, "RETURN IN PROGRESS"), of("returned")])
      .toEqual(["booking_failed", "booking_unknown", "awaiting_balance", "parcel_problem", "returning", "returned"]);
    expect([of("failed", `${RELEASED_MESSAGE} Catatan: x`), of("unknown", null, null, "MGT-1"), of("awaiting_balance", PAID_WAITING_MESSAGE), of("in_transit", null, "ON DELIVERY"), of("booked"), of("delivered")]).toEqual(Array(6).fill(null));
  });
  it("tells a failed booking once, without the courier's text, also when it fails again", async () => {
    const s = await makeStore("t205-book");
    setBookingAdapter(adapter({ createOrder: refuse }));
    const orderId = await placed(s);
    expect((await platform.select().from(shipment).where(eq(shipment.orderId, orderId)))[0]).toMatchObject({ status: "failed" });
    expect(await mails("booking kurir")).toEqual([]); // waits for others of the same moment
    await tell();
    const [m, ...rest] = await mails("booking kurir gagal");
    expect(rest).toEqual([]);
    expect(m!.text).toContain(`/seller/orders/${orderId}#shipment`);
    expect(m!.text).not.toMatch(/Santoso|0812/);
    // Another change into the same state.
    await platform.insert(job).values({ kind: SHIPMENT_ALERT, storeId: s.storeId, key: `alert:${orderId}:again`, payload: { orderId } });
    await tell();
    expect(await mails("booking kurir gagal")).toHaveLength(1);
  });
  it("an owner who joined later is told alone, not the others again (T-209)", async () => {
    const s = await makeStore("t209-late");
    setBookingAdapter(adapter({ createOrder: refuse }));
    const orderId = await placed(s);
    await tell();
    const [first, ...none] = await mails("booking kurir gagal");
    expect(none).toEqual([]);
    await secondOwner(s, "t209-late-two");
    const next = await placed(s); // a new one for both, together with the one only the second owner has not read
    await platform.insert(job).values({ kind: SHIPMENT_ALERT, storeId: s.storeId, key: `alert:${orderId}:again`, payload: { orderId } });
    await tell();
    const alone = (await mails("booking kurir gagal")).slice(1);
    expect(alone.map((m) => m.to)).toEqual([first!.to]);
    expect(alone[0]!.text).toContain(`/seller/orders/${next}#shipment`);
    expect(alone[0]!.text).not.toContain(`/seller/orders/${orderId}#shipment`);
    const both = await mails("2 pengiriman perlu dicek");
    expect(both).toHaveLength(1);
    expect(both[0]!.to).not.toBe(first!.to);
    for (const id of [orderId, next]) expect(both[0]!.text).toContain(`/seller/orders/${id}#shipment`);
  });
  it("tells a problem, the way back and the return once each, however often the courier is read", async () => {
    const s = await makeStore("t205-parcel");
    setBookingAdapter(adapter());
    const orderId = await placed(s);
    for (const status of ["ON DELIVERY", "UNDELIVERED", "UNDELIVERED", "ON DELIVERY", "UNDELIVERED", "RETURN IN PROGRESS", "RETURN IN PROGRESS", "RTS"]) { await read(orderId, status); await tell(); }
    expect(await told(orderId)).toEqual(["parcel_problem", "returning", "returned"]);
    expect(await mails(`Pesanan #${orderId}: paket`)).toHaveLength(3);
  });
  it("puts many parcels of one moment in one mail per owner", async () => {
    const s = await makeStore("t205-many", { stock: 50 });
    await secondOwner(s, "t205-many-two");
    setBookingAdapter(adapter({ createOrder: refuse }));
    const orders: number[] = [];
    for (let i = 0; i < 12; i++) orders.push(await placed(s));
    await alertsDue();
    await Promise.all(["A", "B", "C"].map((workerId) => runOnce(platform, { workerId, batch: 4 })));
    await drain();
    const sent = await mails("12 pengiriman perlu dicek");
    expect(sent).toHaveLength(2);
    expect(await mails("booking kurir")).toEqual([]);
    expect(sent[0]!.text.match(/#shipment/g)).toHaveLength(10);
    expect(sent[0]!.text).toContain("Dan 2 pesanan lain");
  });
  it("says nothing about a test order, a demo store, a cancelled order or a state that passed", async () => {
    setBookingAdapter(adapter({ createOrder: refuse }));
    const [a, demo] = [await makeStore("t205-quiet"), await makeStore("demo-t205")];
    const [test, gone, solved] = [await placed(a), await placed(a), await placed(a)];
    await placed(demo);
    await raw(sql`update "order" set test_order = true where id = ${test}`);
    await transitionOrder(a.owner, gone, "cancel", { reason: "pembeli batal" });
    await raw(sql`update shipment set status = 'queued' where order_id = ${solved}`);
    await tell();
    expect([...(await mails("booking kurir")), ...(await mails("perlu dicek"))]).toEqual([]);
  });
  it("writes a mail that stays short", () => {
    expect(shipmentAlertMail("Toko A", [{ orderId: 7, alert: "returned" }]).subject).toBe("[Toko A] Pesanan #7: paket sudah dikembalikan ke toko");
  });
});

describe("R-08 the owners hear that a product on a published landing page sold out", () => {
  const buy = async (s: Store, variantId: number, quantity: number) => placeOrder(db, await setCartLine(s.sf, undefined, { variantId, quantity }, "add"), buyer());
  const publish = async (s: Store) => {
    const id = await createLandingPageFromProduct(s.owner, s.productId);
    await publishLandingPage(s.owner, id, (await getLandingPage(s.owner, id))!.draftRevisionId!);
    return id;
  };
  const restock = (s: Store, n: number) => admin.execute(sql`update variant set stock = ${n} where store_id = ${s.storeId}`);

  it("mails once per product and day, and only for the last piece", async () => {
    const s = await makeStore("t205-sold", { stock: 3 });
    await publish(s);
    await buy(s, s.variantId, 2);
    await drain();
    expect(await mails("Stok habis")).toEqual([]);
    await buy(s, s.variantId, 1);
    await drain();
    const [m] = await mails("Stok habis");
    expect(m!.text).toContain(`/seller/products/${s.productId}`);
    await restock(s, 1);
    await buy(s, s.variantId, 1);
    await drain();
    expect(await mails("Stok habis")).toHaveLength(1);
    // The next day it is told again.
    await platform.update(job).set({ key: sql`replace(${job.key}, ${periodKey("day", new Date())}, 'yesterday')` }).where(eq(job.kind, SOLD_OUT));
    await restock(s, 1);
    await buy(s, s.variantId, 1);
    await drain();
    expect(await mails("Stok habis")).toHaveLength(2);
  });
  it("waits for the last variant", async () => {
    const s = await makeStore("t205-variants", { stock: 1 });
    const other = await addVariant(s.owner, s.productId, { title: "Merah", price: 100_000, stock: 1, weightGrams: 500 } as never);
    await publish(s);
    await buy(s, s.variantId, 1);
    await drain();
    expect(await mails("Stok habis")).toEqual([]);
    const variantId = typeof other === "number" ? other : Number((await admin.execute<{ id: string }>(sql`select id from variant where product_id = ${s.productId} and stock > 0`))[0]!.id);
    await buy(s, variantId, 1);
    await drain();
    expect(await mails("Stok habis")).toHaveLength(1);
  });
  it("does not wait for a hidden variant that still has stock", async () => {
    const s = await makeStore("t205-hidden", { stock: 1 });
    await addVariant(s.owner, s.productId, { title: "Lama", price: 100_000, stock: 5, weightGrams: 500 } as never);
    const [old] = await admin.execute<{ id: string }>(sql`select id from variant where product_id = ${s.productId} and id <> ${s.variantId}`);
    await setVariantHidden(s.owner, Number(old!.id), true);
    await publish(s);
    await buy(s, s.variantId, 1);
    await drain();
    expect(await mails("Stok habis")).toHaveLength(1);
  });
  it("is quiet without a published page and when the order was refused", async () => {
    const s = await makeStore("t205-draft", { stock: 1 });
    const id = await publish(s);
    await unpublishLandingPage(s.owner, id);
    const cart = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    await restock(s, 0);
    expect(await code(placeOrder(db, cart, buyer()))).not.toBe("ok");
    expect(await platform.select().from(job).where(eq(job.kind, SOLD_OUT_CHECK))).toEqual([]);
    await restock(s, 1);
    await placeOrder(db, cart, buyer());
    await drain();
    expect(await platform.select().from(job).where(eq(job.kind, SOLD_OUT_CHECK))).toHaveLength(1);
    expect(await mails("Stok habis")).toEqual([]);
  });
});
