"use server";

import { sellerScope } from "@/lib/context";
import { searchTaxonomy, type TaxonomyHit } from "@bukalaris/db";

// T-44: Google category picker search (read only) of SC-03.

export async function searchTaxonomyAction(query: string): Promise<TaxonomyHit[]> {
  const scope = await sellerScope();
  return searchTaxonomy(scope, typeof query === "string" ? query : "");
}
