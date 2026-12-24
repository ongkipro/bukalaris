"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { savedAt, userError, withError } from "@/lib/errors";
import { searchTaxonomy, updateProductFeedAttributes, type TaxonomyHit } from "@bukalaris/db";
import { redirect } from "next/navigation";

// T-44: Google category picker search (read only) and the feed attribute form of SC-03.

export async function searchTaxonomyAction(query: string): Promise<TaxonomyHit[]> {
  const scope = await sellerScope();
  return searchTaxonomy(scope, typeof query === "string" ? query : "");
}

export async function updateFeedAttributesAction(productId: number, f: FormData) {
  const back = `/seller/products/${productId}`;
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  const field = (k: string) => String(f.get(k) ?? "");
  let error: string | undefined;
  try {
    await updateProductFeedAttributes(scope, productId, {
      googleCategoryId: field("googleCategoryId"),
      brand: field("brand"),
      gtin: field("gtin"),
      mpn: field("mpn"),
      gender: field("gender"),
      ageGroup: field("ageGroup"),
    });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(`${back}?open=atribut#atribut-katalog`, error) : savedAt(back, "atribut-katalog", "atribut"));
}
