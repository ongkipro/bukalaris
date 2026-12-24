import { createEmptyCart, getCart, setCartLine } from "@bukalaris/db";
import { z } from "zod";
import { cartItemInput, cartJson, replayable, withChannel } from "../_lib";

const cartCreate = z.strictObject({ items: z.array(cartItemInput).max(50).default([]), source: z.string().max(40).optional() });

/** createCart: a new cart bound to the channel's store, optionally with first items and the source of the visit (T-180; an unknown word is kept as not known). */
export function POST(req: Request) {
  return withChannel(req, (auth) =>
    replayable(req, auth, "createCart", async (scope, body) => {
      const { items, source } = cartCreate.parse(body);
      let cartId = await createEmptyCart(scope, source);
      for (const i of items) cartId = await setCartLine(scope, cartId, { variantId: i.variant_id, quantity: i.quantity }, "add");
      return { status: 201, body: { cart: cartJson(await getCart(scope, cartId)) } };
    }),
  );
}
