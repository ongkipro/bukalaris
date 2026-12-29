import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getOrderForLink, isStoreIssuedLink } from "../src/ops/jobs/notify.ts";
import { auditLog, order, orderFinancials } from "../src/schema.ts";
import { buyerChats, buyerStatusLink, parcelTrouble, waUrl } from "../src/seller/commerce/buyer-contact.ts";
import { addVariant } from "../src/seller/commerce/catalog.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { customerIdOfOrder, getCustomer } from "../src/seller/commerce/customers.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, makeStore, platform } from "./helpers.ts";

// WhatsApp from the seller to the buyer of an order, and the order-status link sent that way.

type Store = Awaited<ReturnType<typeof makeStore>>;
const orderFor = async (s: Store, over: Record<string, unknown> = {}) => (await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 2 }, "add"), buyer(over))).orderId;
const textOf = (url: string) => new URL(url).searchParams.get("text")!;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const issued = (id: number) => platform.select().from(auditLog).where(and(eq(auditLog.action, "order.status_link.issue"), eq(auditLog.subjectId, String(id))));
const billOf = async (id: number) => {
  const [f] = await platform.select().from(orderFinancials).where(eq(orderFinancials.orderId, id));
  return new Intl.NumberFormat("id-ID").format(f!.payableIdr + f!.buyerFeeIdr);
};

describe("WhatsApp to the buyer (S1-01)", () => {
  it("opens the buyer's own number in any spelling, and nothing for a number WhatsApp cannot open", () => {
    for (const typed of ["081234567001", "+62 812-3456-7001", "6281234567001"]) expect(waUrl(typed)).toBe("https://wa.me/6281234567001");
    for (const typed of [null, "", "[dihapus]", "0215551234", "81234567001", "+1 415 555 2671"]) expect(waUrl(typed), String(typed)).toBeNull();
    expect(waUrl("081234567001", "a & b?")).toBe("https://wa.me/6281234567001?text=a%20%26%20b%3F");
  });

  it("names the store, the order, its items and the COD bill; asks for a confirmation only while the order waits for one, and the bill only until it is settled", async () => {
    const s = await makeStore("toko-a", { stock: 50 });
    const id = await orderFor(s, { buyerName: "Rina Wulandari", buyerPhone: "081234567001", shippingAddress: "Jl. Mawar No. 5\n RT 02" });
    const bill = `Total COD Rp ${await billOf(id)}, dibayar ke kurir`;
    const waiting = (await buyerChats(s.owner, [id])).get(id)!;
    expect(waiting.startsWith("https://wa.me/6281234567001?text=")).toBe(true);
    expect(textOf(waiting)).toContain(`Halo Rina, kami dari Toko toko-a, mau konfirmasi pesanan #${id}: Kaos toko-a · M × 2.`);
    expect(textOf(waiting)).toContain(bill);
    const [{ area }] = (await platform.select({ area: order.destinationAreaLabel }).from(order).where(eq(order.id, id))) as [{ area: string }];
    expect(textOf(waiting).endsWith(` Dikirim ke: Jl. Mawar No. 5 RT 02, ${area}. Apakah pesanan dan alamatnya sudah benar?`)).toBe(true);
    await transitionOrder(s.owner, id, "hold", { reason: "tunggu balasan pembeli" });
    expect(textOf((await buyerChats(s.owner, [id])).get(id)!)).toContain("Dikirim ke: Jl. Mawar");
    await transitionOrder(s.owner, id, "confirm");
    const placed = textOf((await buyerChats(s.owner, [id])).get(id)!);
    expect(placed).toContain(`soal pesanan #${id}`);
    expect(placed).toContain(bill);
    expect(placed).not.toContain("Apakah");
    expect(placed).not.toMatch(/Dikirim ke|Mawar/); // the address goes out for the check only
    await transitionOrder(s.owner, id, "cancel", { reason: "stok habis di gudang" });
    expect(textOf((await buyerChats(s.owner, [id])).get(id)!)).not.toContain("COD");
  });

  it("the buyer's page and the message name the same trouble with a parcel", () => {
    const at = (shipmentStatus: string, providerStatus: string | null, status = "shipped") => parcelTrouble({ status, shipmentStatus, providerStatus });
    expect([at("problem", "UNDELIVERED"), at("in_transit", "RETURN IN PROGRESS"), at("in_transit", "ON DELIVERY"), at("in_transit", null), at("problem", "UNDELIVERED", "returned")]).toEqual(["undelivered", "returning", null, null, null]);
  });

  it("counts the lines past the fifth, so the address stays short", async () => {
    const s = await makeStore("toko-a", { stock: 50 });
    let cart = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    for (let i = 1; i <= 6; i++) cart = await setCartLine(s.sf, cart, { variantId: await addVariant(s.owner, s.productId, { title: `V${i}`, price: "1000", weightGrams: "100", trackStock: true, stock: "3" }), quantity: 1 }, "add");
    const { orderId } = await placeOrder(db, cart, buyer());
    const text = textOf((await buyerChats(s.owner, [orderId])).get(orderId)!);
    expect(text).toContain("V4 × 1, dan 2 barang lain.");
    expect(text).not.toContain("V5");
  });
});

describe("a fresh order-status link for the buyer (BUY-01)", () => {
  it("carries number, status and waybill, and opens this order without the buyer's browser", async () => {
    const s = await makeStore("toko-a", { stock: 50 });
    const id = await orderFor(s);
    await transitionOrder(s.owner, id, "confirm");
    await transitionOrder(s.owner, id, "process");
    expect(textOf((await buyerStatusLink(s.owner, id))!.chat)).not.toContain("Resi");
    await transitionOrder(s.owner, id, "ship", { trackingNumber: "JNE-0099" });
    const link = (await buyerStatusLink(s.owner, id))!;
    const text = textOf(link.chat);
    expect(text).toContain(`status pesanan #${id} di Toko toko-a: Dikirim.`);
    expect(text).toContain("JNE-0099.");
    expect(text.endsWith(link.url)).toBe(true);
    const token = link.url.split("/o/")[1]!;
    expect(await getOrderForLink(db, token)).toMatchObject({ id, storeSlug: "toko-a", trackingNumber: "JNE-0099" });
    // Marked as handed out by the store, and each one on record with its member.
    expect(isStoreIssuedLink(token)).toBe(true);
    expect((await issued(id)).map((a) => [a.storeId, a.actorUserId, a.accessLevel])).toEqual([[s.storeId, s.ownerId, "full"], [s.storeId, s.ownerId, "full"]]);
  });

  it("neither chat nor link for another store's order, an erased buyer, an unusable number, or a member without orders.read", async () => {
    const [a, b] = [await makeStore("toko-a", { stock: 50 }), await makeStore("toko-b", { stock: 50 })];
    const own = await orderFor(a);
    const erased = await orderFor(a, { buyerPhone: "081234567002" });
    const landline = await orderFor(a, { buyerPhone: "0215551234" });
    await redactOrders(a.owner, { orderIds: [erased], override: true, reason: "permintaan hapus data pembeli" });
    // The redaction record alone is enough, whatever the snapshot still holds.
    await platform.update(order).set({ buyerPhone: "081234567002", buyerName: "Budi Santoso" }).where(eq(order.id, erased));
    expect([...(await buyerChats(a.owner, [own, erased, landline])).keys()]).toEqual([own]);
    for (const id of [erased, landline, 999_999]) expect(await buyerStatusLink(a.owner, id), String(id)).toBeNull();
    // Under RLS and by the explicit store filter.
    for (const scope of [b.owner, { ...b.owner, exec: platform }]) {
      expect(await buyerStatusLink(scope, own)).toBeNull();
      expect((await buyerChats(scope, [own])).size).toBe(0);
      expect(await customerIdOfOrder(scope, own)).toBeNull();
    }
    const denied = { ...a.owner, role: "viewer" as never };
    expect([await code(buyerStatusLink(denied, own)), await code(buyerChats(denied, [own])), await code(customerIdOfOrder(denied, own))]).toEqual(["forbidden", "forbidden", "forbidden"]);
    for (const id of [own, erased, landline]) expect(await issued(id)).toEqual([]);
  });

  it("every order of a buyer leads to the one customer profile; a test order and an erased one lead to none", async () => {
    const s = await makeStore("toko-a", { stock: 50 });
    const first = await orderFor(s, { buyerPhone: "081234567003" });
    const second = await orderFor(s, { buyerPhone: "+6281234567003" });
    for (const id of [first, second]) expect(await customerIdOfOrder(s.owner, id)).toBe(first);
    expect((await getCustomer(s.owner, first))!.customer.orders).toBe(2);
    await redactOrders(s.owner, { orderIds: [first], override: true, reason: "permintaan hapus data pembeli" });
    expect(await customerIdOfOrder(s.owner, first)).toBeNull();
    expect(await customerIdOfOrder(s.owner, second)).toBe(second);
    await admin.execute(sql`alter table "order" disable trigger order_test_marker_guard`);
    try {
      await admin.execute(sql`update "order" set test_order = true where id = ${second}`);
    } finally {
      await admin.execute(sql`alter table "order" enable trigger order_test_marker_guard`);
    }
    expect(await customerIdOfOrder(s.owner, second)).toBeNull();
  });
});
