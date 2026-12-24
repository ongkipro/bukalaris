import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { product } from "../src/schema.ts";
import { getCart, setCartLine } from "../src/storefront/storefront.ts";
import { makeStore, platform } from "./helpers.ts";

const setStatus = (productId: number, status: "active" | "draft" | "archived") => platform.update(product).set({ status }).where(eq(product.id, productId));

describe("T-157: a cart line whose product is no longer published", () => {
  it.each(["archived", "draft"] as const)("%s: the line can be removed, never added, raised or lowered", async (status) => {
    const s = await makeStore("toko-a");
    const line = { variantId: s.variantId };
    const cartId = await setCartLine(s.sf, undefined, { ...line, quantity: 2 }, "add");
    expect((await getCart(s.sf, cartId)).lines).toMatchObject([{ ...line, quantity: 2, available: true }]);
    await setStatus(s.productId, status);

    for (const [quantity, mode] of [[1, "add"], [3, "set"], [1, "set"]] as const) {
      await expect(setCartLine(s.sf, cartId, { ...line, quantity }, mode)).rejects.toMatchObject({ code: "not_found" });
    }
    await expect(setCartLine(s.sf, undefined, { ...line, quantity: 1 }, "add")).rejects.toMatchObject({ code: "not_found" });
    expect((await getCart(s.sf, cartId)).lines).toMatchObject([{ ...line, quantity: 2, available: false }]);

    expect(await setCartLine(s.sf, cartId, { ...line, quantity: 0 }, "set")).toBe(cartId);
    expect((await getCart(s.sf, cartId)).lines).toEqual([]);
    await expect(setCartLine(s.sf, cartId, { ...line, quantity: 1 }, "add"), "removed means gone").rejects.toMatchObject({ code: "not_found" });
  });

  it("removing reaches only this cart of this store", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    const mine = await setCartLine(a.sf, undefined, { variantId: a.variantId, quantity: 1 }, "add");
    const other = await setCartLine(a.sf, undefined, { variantId: a.variantId, quantity: 2 }, "add");
    await setStatus(a.productId, "archived");

    // Another store's scope with this cart's id, and this store's scope without a cart.
    await expect(setCartLine(b.sf, mine, { variantId: a.variantId, quantity: 0 }, "set")).rejects.toMatchObject({ code: "not_found" });
    await expect(setCartLine(a.sf, undefined, { variantId: a.variantId, quantity: 0 }, "set")).rejects.toMatchObject({ code: "not_found" });
    expect((await getCart(a.sf, mine)).lines).toHaveLength(1);

    await setCartLine(a.sf, mine, { variantId: a.variantId, quantity: 0 }, "set");
    expect((await getCart(a.sf, mine)).lines).toEqual([]);
    expect((await getCart(a.sf, other)).lines).toMatchObject([{ variantId: a.variantId, quantity: 2 }]);
  });
});
