"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { readUndo, userError, withError, withSaved } from "@/lib/errors";
import type { Undo } from "@/lib/notice-token.mts";
import { DomainError, restoreToCollection, setPromotionStatus, setReviewStatus, unarchiveProducts, type ReviewStatus, type SellerScope } from "@bukalaris/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

/** What can be taken back in Seller Admin. Each calls the service the seller would have used, so store, capability and rules are checked again there. */
const UNDO: Record<string, (scope: SellerScope, undo: Undo) => Promise<unknown>> = {
  /** `former`: the history rows the archiving wrote. Each product goes back on its own; one that was changed since is named. */
  "product.archive": async (scope, u) => {
    const results = await unarchiveProducts(scope, JSON.parse(u.former));
    const refused = results.filter((r) => r.refused);
    if (!refused.length) return;
    const back = results.length - refused.length;
    const names = refused.slice(0, 3).map((r) => `${Array.from(r.title).slice(0, 60).join("")} (${r.refused!.replace(/\.$/, "")})`);
    throw new DomainError("undo_refused", `${back ? `${back} produk dikembalikan. ` : ""}Tidak diurungkan: ${names.join(", ")}${refused.length > 3 ? `, dan ${refused.length - 3} lainnya` : ""}.`);
  },
  "voucher.stop": async (scope, u) => {
    await setPromotionStatus(scope, "voucher", u.target, "active", "disabled");
    revalidatePath(`/s/${scope.storeSlug}/promo`);
  },
  "flash.stop": async (scope, u) => {
    await setPromotionStatus(scope, "flash", u.target, "active", "disabled");
    revalidatePath(`/s/${scope.storeSlug}/promo`);
  },
  "collection.products": (scope, u) => restoreToCollection(scope, u.target, JSON.parse(u.former)),
  "review.status": (scope, u) => setReviewStatus(scope, u.target, u.former as ReviewStatus, { from: u.left as ReviewStatus }),
};

/** "Urungkan" of a notice (F-15). Target and former state come from the sealed token only; one that was changed, has expired or is of another store does nothing. */
export async function undoAction(f: FormData) {
  await requirePortalCsrf(f, "/seller");
  const scope = await sellerScope();
  const undo = readUndo(f.get("undo"), scope.storeId);
  const take = undo && UNDO[undo.kind];
  if (!undo || !take) redirect(withError("/seller", "Tidak bisa diurungkan lagi. Ubah langsung di halamannya."));
  let error: string | undefined;
  try {
    await take(scope, undo);
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(undo.back, error) : withSaved(undo.back, "urung"));
}
