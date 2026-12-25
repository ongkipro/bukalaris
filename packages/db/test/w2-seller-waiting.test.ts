import { beforeEach, describe, expect, it } from "vitest";
import { listMemberships } from "../src/affiliate/membership.ts";
import { membership } from "../src/schema.ts";
import { listOrders } from "../src/seller/commerce/orders.ts";
import { ORDERS_TO_ACT, sellerWaiting } from "../src/seller/commerce/waiting.ts";
import { admin, makeStore, makeUser, seller } from "./helpers.ts";
import { billingTestSetup } from "./t50-fixtures.ts";
import { buy, makeAffiliate, member, openStore, resetFixtures } from "./t52-fixtures.ts";

// C24: the counts an open Seller Admin asks for every minute.
billingTestSetup();
beforeEach(resetFixtures);

describe("sellerWaiting", () => {
  it("equals the lists it points to, for this store only", async () => {
    const a = await makeStore("toko-a", { stock: 50 });
    const b = await makeStore("toko-b", { stock: 50 });
    for (const s of [a, b]) await openStore(s);
    expect(await sellerWaiting(a.owner)).toEqual({ orders: 0, affiliates: 0, late: { late: 0, veryLate: 0 } });
    await buy(a);
    await buy(a, { over: { paymentMethod: "manual_transfer" } }); // waits for the buyer, not for the seller
    await buy(b);
    await buy(b);
    await member(await makeAffiliate(), a, "pending");
    await member(await makeAffiliate(), a, "active");
    const mine = await sellerWaiting(a.owner);
    expect(mine).toEqual({ orders: 1, affiliates: 1, late: { late: 0, veryLate: 0 } });
    expect(mine.orders).toBe((await listOrders(a.owner, { status: ORDERS_TO_ACT })).orders.length);
    expect(mine.affiliates).toBe((await listMemberships(a.owner, { status: "pending" })).length);
    expect(await sellerWaiting(b.owner)).toEqual({ orders: 2, affiliates: 0, late: { late: 0, veryLate: 0 } });
  });

  it("leaves out what a staff member cannot act on", async () => {
    const a = await makeStore("toko-a");
    const staff = await makeUser("staf");
    await admin.insert(membership).values({ storeId: a.storeId, userId: staff, role: "staff" });
    expect(await sellerWaiting(await seller(staff, a.storeId))).toEqual({ orders: 0, late: { late: 0, veryLate: 0 } });
  });
});
