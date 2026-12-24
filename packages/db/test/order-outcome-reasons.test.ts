import { describe, expect, it } from "vitest";
import { withStore } from "../src/platform/tenant.ts";
import { membership, orderStatusHistory } from "../src/schema.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { applyProviderTransition, orderOutcomeReasons, transitionOrder } from "../src/seller/commerce/orders.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { buyer, db, makeStore, makeUser, platform, seller } from "./helpers.ts";

// Scoped read for `/seller/orders/returns`: returns the latest transition reason into `cancelled` or `returned`.

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));

async function makeCodOrder(s: Awaited<ReturnType<typeof makeStore>>, phone: string) {
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  return (await placeOrder(db, cartId, buyer({ buyerPhone: phone }))).orderId;
}

describe("orderOutcomeReasons", () => {
  it("returns transition reasons for rejected, cancelled, and returned orders while ignoring later same-status notes", async () => {
    const s = await makeStore("reasons-a", { stock: 30 });

    const rejectedId = await makeCodOrder(s, "081210000001");
    await transitionOrder(s.owner, rejectedId, "reject", { reason: "Alamat pembeli tidak ditemukan" });

    const cancelledId = await makeCodOrder(s, "081210000002");
    await transitionOrder(s.owner, cancelledId, "confirm");
    await transitionOrder(s.owner, cancelledId, "cancel", { reason: "Pembeli minta batal lewat WA" });
    // Append a later same-status history entry (such as a recorded seller refund note); it must not shadow the cancel reason.
    await withStore(platform, s.storeId, async (tx) => {
      await tx.insert(orderStatusHistory).values({
        storeId: s.storeId,
        orderId: cancelledId,
        fromStatus: "cancelled",
        toStatus: "cancelled",
        actorUserId: s.ownerId,
        note: "Catatan tambahan setelah batal",
      });
    });

    const returnedId = await makeCodOrder(s, "081210000003");
    await transitionOrder(s.owner, returnedId, "confirm");
    await transitionOrder(s.owner, returnedId, "process");
    await transitionOrder(s.owner, returnedId, "ship", { trackingNumber: "RESI-RTS-1" });
    await withStore(platform, s.storeId, (tx) =>
      applyProviderTransition(tx, s.storeId, returnedId, "returned", { source: "provider", note: "Penerima menolak paket COD" }),
    );

    const openId = await makeCodOrder(s, "081210000004");

    const map = await orderOutcomeReasons(s.owner, [rejectedId, cancelledId, returnedId, openId, rejectedId, -1]);
    expect(map.get(rejectedId)?.note).toBe("Alamat pembeli tidak ditemukan");
    expect(map.get(cancelledId)?.note).toBe("Pembeli minta batal lewat WA");
    expect(map.get(returnedId)?.note).toContain("Penerima menolak paket COD");
    expect(map.has(openId)).toBe(false);
    expect(map.size).toBe(3);

    expect((await orderOutcomeReasons(s.owner, [])).size).toBe(0);
  });

  it("enforces store isolation (RLS and explicit store_id filter) and orders.read capability", async () => {
    const a = await makeStore("reasons-iso-a", { stock: 10 });
    const b = await makeStore("reasons-iso-b", { stock: 10 });

    const idB = await makeCodOrder(b, "081220000001");
    await transitionOrder(b.owner, idB, "reject", { reason: "Rahasia pembatalan toko B" });

    // Store A sees nothing under RLS (`db`) and nothing when RLS is bypassed (`platform`).
    expect((await orderOutcomeReasons(a.owner, [idB])).size).toBe(0);
    expect((await orderOutcomeReasons({ ...a.owner, exec: platform }, [idB])).size).toBe(0);

    // Staff of store B can read (including while billing is read-only).
    const staffId = await makeUser("reasons-staff");
    await platform.insert(membership).values({ storeId: b.storeId, userId: staffId, role: "staff" });
    const staffB = await seller(staffId, b.storeId);
    const staffRead = await orderOutcomeReasons({ ...staffB, billing: { ...staffB.billing, writable: false } }, [idB]);
    expect(staffRead.get(idB)?.note).toBe("Rahasia pembatalan toko B");

    // Role without `orders.read` is rejected before touching the database.
    expect(await code(orderOutcomeReasons({ ...b.owner, role: "viewer" as never }, [idB]))).toBe("forbidden");
  });
});
