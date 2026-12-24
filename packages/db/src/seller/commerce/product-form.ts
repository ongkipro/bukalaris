import type { SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { updateProduct } from "./catalog.ts";
import { saveVariantCosts } from "./cost.ts";
import { getProductAccessContent, saveAccessNote } from "./digital.ts";
import { updateProductFeedAttributes } from "./taxonomy.ts";

/** The product editor's one form: the product with its catalog attributes, access note and costs, all or none. A part the form did not show is left out. */
export function saveProduct(
  scope: SellerScope,
  productId: number,
  { product, attributes, note, costs }: { product: unknown; attributes?: unknown; note?: string | undefined; /** Rows of `saveVariantCosts`; the owner's form only. */ costs?: unknown },
  opts: { expectedUpdatedAt?: string } = {},
): Promise<void> {
  return inStore(scope, async (own) => {
    await updateProduct(own, productId, product, opts);
    if (attributes) await updateProductFeedAttributes(own, productId, attributes);
    if (costs) await saveVariantCosts(own, productId, costs);
    if (note === undefined) return;
    const access = await getProductAccessContent(own, productId); // null once the product is no longer digital
    if (access && access.note !== note.trim()) await saveAccessNote(own, productId, { note });
  });
}
