import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { order, shipment } from "../src/schema.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { shipQueue, shipQueueNeighbours } from "../src/seller/commerce/ship-queue.ts";
import { advanceOrders } from "../src/shipping/batch.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { buyer, db, makeStore, platform } from "./helpers.ts";

// T-192, lane orders: previous and next in the shipping queue, what a ticked row can follow, and a pasted phone number.

/** A module of the web app, outside this package's type check. */
const web = (path: string) => import(/* @vite-ignore */ new URL(`../../../apps/web/src/app/(seller)/seller/orders/${path}`, import.meta.url).href);
let seq = 0;
type Store = Awaited<ReturnType<typeof makeStore>>;
async function placed(s: Store, confirm = true) {
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  const { orderId } = await placeOrder(db, cartId, buyer({ buyerPhone: `0815${String(++seq).padStart(8, "0")}` }));
  if (confirm) await transitionOrder(s.owner, orderId, "confirm");
  return orderId;
}
const DAY = 86_400_000;
const parcel = async (s: Store, orderId: number, values: Partial<typeof shipment.$inferInsert>) => {
  await platform.insert(shipment).values({ storeId: s.storeId, orderId, requestedBy: s.ownerId, courierCode: "JNE", originAreaId: "a".repeat(24), destinationAreaId: "b".repeat(24), weightKg: 1, codAmount: 1000, status: "queued", ...values });
};

describe("shipping queue neighbours", () => {
  it("follow the order of the tab, also for a parcel that just left it, inside the filter and the store", async () => {
    const [s, other] = [await makeStore("t192-a"), await makeStore("t192-b")];
    const ids = [await placed(s), await placed(s), await placed(s), await placed(s)] as const;
    // The day of the order decides, not its number: the last one entered is the oldest.
    for (const [i, id] of ids.entries()) await platform.update(order).set({ createdAt: new Date(Date.now() - (i === 3 ? 9 : 4 - i) * DAY) }).where(eq(order.id, id));
    const foreign = await placed(other);
    const [a, b, c, first] = ids;
    const rows = (await shipQueue(s.owner, { state: "needs_booking" })).rows.map((r) => r.orderId);
    expect(rows).toEqual([first, a, b, c]);
    const beside = (id: number, opts: Parameters<typeof shipQueueNeighbours>[2] = { state: "needs_booking" }) => shipQueueNeighbours(s.owner, id, opts);
    for (const [i, id] of rows.entries()) expect(await beside(id)).toEqual({ previous: rows[i - 1] ?? null, next: rows[i + 1] ?? null });

    await parcel(s, a, { status: "queued" }); // booked: it left the tab, the next one is still offered
    expect(await beside(a)).toEqual({ previous: first, next: b });
    expect(await beside(b)).toEqual({ previous: first, next: c });
    expect(await beside(b, {})).toEqual({ previous: a, next: c });
    expect(await beside(b, { state: "needs_booking", courier: "SiCepat" })).toEqual({ previous: null, next: null });
    expect(await beside(foreign)).toEqual({ previous: null, next: null });
    expect(await beside(999_999_999)).toEqual({ previous: null, next: null });
    await expect(shipQueueNeighbours(s.owner, a, { state: "x" as never })).rejects.toThrow();
  });

  it("the tabs on the way go by the courier's last word, an unknown time last", async () => {
    const s = await makeStore("t192-c");
    const [a, b, c] = [await placed(s), await placed(s), await placed(s)];
    const at = (days: number) => new Date(Date.now() - days * DAY);
    await parcel(s, a, { status: "problem", providerOrderId: "P-a", trackingNumber: "RESI-T192A", bookedAt: at(6), paid: true, providerStatus: "UNDELIVERED", providerStatusAt: at(1) });
    await parcel(s, b, { status: "failed" });
    await parcel(s, c, { status: "problem", providerOrderId: "P-c", trackingNumber: "RESI-T192C", bookedAt: at(6), paid: true, providerStatus: "UNDELIVERED", providerStatusAt: at(5) });
    const rows = (await shipQueue(s.owner, { state: "problem" })).rows.map((r) => r.orderId);
    expect(rows).toEqual([c, a, b]);
    for (const [i, id] of rows.entries()) expect(await shipQueueNeighbours(s.owner, id, { state: "problem" })).toEqual({ previous: rows[i - 1] ?? null, next: rows[i + 1] ?? null });
  });
});

describe("bulk jobs", () => {
  it("a row names only what it can follow", async () => {
    const { jobsOf } = await web("jobs.ts");
    const at = (shipmentStatus: string | null, ownAccount = true) => ({ selectable: true, ownAccount, shipmentStatus });
    expect(jobsOf("awaiting_confirmation", { ...at(null), selectable: false }, "confirm")).toEqual(["confirm"]);
    expect(jobsOf("placed", at(null), "process")).toEqual(["process", "book", "slips"]);
    expect(jobsOf("processing", at("failed"))).toEqual(["slips"]); // booked again from its own page
    expect(jobsOf("shipped", at("booked"))).toEqual(["labels", "slips"]);
    expect(jobsOf("shipped", at("booked", false))).toEqual(["slips"]);
    expect(jobsOf("shipped", at("in_transit"))).toEqual(["slips"]);
    expect(jobsOf("completed", undefined)).toEqual([]);
  });

  it("the server still refuses a row that cannot follow and takes the others", async () => {
    const s = await makeStore("t192-d");
    const [waiting, done] = [await placed(s, false), await placed(s)];
    const results = await advanceOrders(s.owner, { orderIds: [waiting, done], step: "confirm" });
    expect(results.map((r) => [r.orderId, r.outcome])).toEqual([[waiting, "done"], [done, "refused"]]);
  });
});

it("a pasted phone number loses only separators and invisible marks", async () => {
  const { cleanPhone } = await web("new/items.ts");
  expect(cleanPhone("0812-3456-7890")).toBe("081234567890");
  expect(cleanPhone("\u202a+62 812\u20113456\u00a07890\u202c")).toBe("+6281234567890");
  expect(cleanPhone("(0812) 3456.7890")).toBe("081234567890");
  expect(cleanPhone("0812x")).toBe("0812x");
});

it("a pasted chat message fills name, phone and address (FEAT-5)", async () => {
  const { pastedBuyer } = await web("new/items.ts");
  const rina = { buyerName: "Rina Wulandari", buyerPhone: "081234567890" };
  const cases: [string, object][] = [
    ["Nama: Rina Wulandari\nNo. HP/WA : 0812-3456-7890\nAlamat lengkap: Jl. Mawar No. 5\nRT 02/RW 03\nKecamatan: Menteng\nPesanan: kaos M 2", { ...rina, shippingAddress: "Jl. Mawar No. 5, RT 02/RW 03, Kecamatan: Menteng" }],
    ["*Rina Wulandari*\n+62 812 3456 7890\nJl. Mawar No. 5, Menteng 10310", { buyerName: "Rina Wulandari", buyerPhone: "+6281234567890", shippingAddress: "Jl. Mawar No. 5, Menteng 10310" }],
    ["Rina Wulandari, 081234567890, Jl. Mawar No. 5, Menteng", { ...rina, shippingAddress: "Jl. Mawar No. 5, Menteng" }],
    ["Jl. Mawar No. 5\nWA 081234567890", { buyerPhone: "081234567890", shippingAddress: "Jl. Mawar No. 5" }],
    ["Rina Wulandari\n0812 3456 7890 10310", { ...rina, shippingAddress: "10310" }],
    ["Alamat: Jl. Melati 8\nNama: Rina Wulandari", { buyerName: "Rina Wulandari", shippingAddress: "Jl. Melati 8" }],
    ["", {}],
    ["no resi 123456789012345", { shippingAddress: "no resi 123456789012345" }],
  ];
  for (const [text, found] of cases) expect(pastedBuyer(text), text).toEqual(found);
});
