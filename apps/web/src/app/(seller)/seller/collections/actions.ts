"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { withUndo } from "@/lib/errors";
import { COLLECTION_UNDO_MAX, createCollection, DomainError, getCollection, updateCollection } from "@bukalaris/db";
import type { KeepFormState } from "@/components/keep-form";
import { keep, run, text } from "../_run";

const LIST = "/seller/collections";

/** The products in their order, with the one change a button without JavaScript stands for. */
function productIds(f: FormData): string[] {
  const ids = text(f, "productIds").split(",").filter(Boolean);
  const add = text(f, "add");
  if (add && !ids.includes(add)) ids.push(add);
  const [change, id] = text(f, "change").split(":");
  const at = id ? ids.indexOf(id) : -1;
  if (at < 0) return ids;
  if (change === "out") return ids.filter((i) => i !== id);
  const to = change === "up" ? at - 1 : at + 1;
  if (ids[to] !== undefined) [ids[at], ids[to]] = [ids[to], ids[at]!];
  return ids;
}
const fields = (f: FormData) => ({ title: text(f, "title"), slug: text(f, "slug"), description: text(f, "description"), status: text(f, "status"), productIds: productIds(f) });

export async function createCollectionAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, "/seller/collections/new");
  const scope = await sellerScope();
  return keep((id) => `/seller/collections/${id}?saved=1`, () => createCollection(scope, fields(f)));
}

export async function updateCollectionAction(collectionId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, `/seller/collections/${collectionId}`);
  const scope = await sellerScope();
  const back = `/seller/collections/${collectionId}`;
  const input = fields(f);
  const former = (await getCollection(scope, collectionId))?.productIds ?? [];
  const removed = former.flatMap((id, at) => (input.productIds.includes(String(id)) ? [] : [[id, at]]));
  const done = removed.length > 0 && removed.length <= COLLECTION_UNDO_MAX
    ? withUndo({ message: `Tersimpan. ${removed.length} produk dikeluarkan.`, kind: "collection.products", target: collectionId, former: JSON.stringify(removed), left: "", store: scope.storeId, back })
    : `${back}?saved=1`;
  return keep(() => done, () => updateCollection(scope, collectionId, input));
}

/** From the collection list (D-88): switch draft/published without opening the editor, keeping the current filter query. */
export async function collectionStatusAction(collectionId: number, status: "draft" | "published", back: string, f: FormData) {
  const query = new URLSearchParams(typeof back === "string" && back.startsWith(`${LIST}?`) ? back.slice(LIST.length + 1) : "");
  for (const key of ["saved", "error"]) query.delete(key);
  const here = query.size ? `${LIST}?${query}` : LIST;
  await requirePortalCsrf(f, here);
  const scope = await sellerScope();
  await run(here, () => `${here}${query.size ? "&" : "?"}saved=${status}`, async () => {
    const c = await getCollection(scope, collectionId);
    if (!c) throw new DomainError("not_found", "Koleksi tidak ditemukan.");
    await updateCollection(scope, c.id, { title: c.title, slug: c.slug, description: c.description, status, productIds: c.productIds });
  });
}
