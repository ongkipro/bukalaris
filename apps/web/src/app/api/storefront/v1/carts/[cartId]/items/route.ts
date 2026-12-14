import { DomainError, getCart, ownsOpenCart, setCartLine } from "@bukalaris/db";
import { apiError, cartItemInput, cartJson, replayable, withChannel } from "../../../_lib";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** addCartItem: adds quantity to a variant line (capped at 99 per line). */
export function POST(req: Request, ctx: RouteContext<"/api/storefront/v1/carts/[cartId]/items">) {
  return withChannel(req, async (auth) => {
    const raw = (await ctx.params).cartId;
    if (!UUID_RE.test(raw)) return apiError(req, 404, "cart_not_found", "Keranjang tidak ditemukan.");
    const cartId = raw.toLowerCase(); // one spelling per cart, so one key can never apply the same add twice
    // The cart id is part of the operation, so one key can never replay another cart's result.
    return replayable(req, auth, `addCartItem:${cartId}`, async (scope, body) => {
      if (!(await ownsOpenCart(scope, cartId))) throw new DomainError("cart_not_found", "Keranjang tidak ditemukan.");
      const item = cartItemInput.parse(body);
      await setCartLine(scope, cartId, { variantId: item.variant_id, quantity: item.quantity }, "add");
      return { status: 200, body: cartJson(await getCart(scope, cartId)) };
    });
  });
}
