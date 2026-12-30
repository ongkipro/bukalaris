"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { savedAt, undoToken, userError } from "@/lib/errors";
import { listReturn } from "@/lib/paging";
import { addVariants, DomainError, replacingDefault, IMPORT_MAX_BYTES, importProducts, previewProductImport, setProductStatuses, type ImportPreview, type ProductStatusResult } from "@bukalaris/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addedNote, text } from "../_run";

export type StatusState = { error?: string; results?: ProductStatusResult[]; /** The sealed "Urungkan" after archiving. */ undo?: string };
/** The ticked products of the list; the answer names every product that was left as it is. */
export async function productStatusesAction(back: string, f: FormData): Promise<StatusState> {
  try {
    await requirePortalCsrf(f);
    const scope = await sellerScope();
    const results = await setProductStatuses(scope, { ids: f.getAll("productId").map(String), status: text(f, "status") });
    revalidatePath("/seller/products");
    const changes = text(f, "status") === "archived" ? results.flatMap((r) => r.change ?? []) : [];
    if (!changes.length) return { results };
    return { results, undo: undoToken({ message: `${changes.length} produk diarsipkan.`, kind: "product.archive", target: 0, former: JSON.stringify(changes), left: "archived", store: scope.storeId, back: listReturn(back, "/seller/products") }) };
  } catch (err) {
    return { error: userError(err) };
  }
}

/** All rows or none; a refusal is answered in the panel, so the rows stay as they were typed. */
export async function addVariantsAction(productId: number, _prev: { error?: string }, f: FormData): Promise<{ error?: string }> {
  let saved: string;
  try {
    await requirePortalCsrf(f);
    const scope = await sellerScope();
    let rows: unknown;
    try {
      rows = JSON.parse(text(f, "rows"));
    } catch {
      throw new DomainError("invalid_input", "Daftar varian tidak terbaca. Muat ulang halaman, lalu coba lagi.");
    }
    saved = addedNote(await replacingDefault(scope, productId, async () => (await addVariants(scope, productId, rows, text(f, "cost"))).created > 0)) ?? "varian-banyak";
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt(`/seller/products/${productId}`, "varian", saved));
}

export type ImportState = { error?: string; csv?: string; preview?: ImportPreview };
/** First the file, which only gives a preview; then the text of that preview, read again and saved. */
export async function importProductsAction(_prev: ImportState, f: FormData): Promise<ImportState> {
  const csv = f.has("csv") ? text(f, "csv") : null;
  try {
    await requirePortalCsrf(f);
    const scope = await sellerScope();
    if (csv === null) {
      const file = f.get("file");
      if (!(file instanceof File) || file.size === 0) throw new DomainError("import_file", "Pilih file CSV dulu.");
      if (file.size > IMPORT_MAX_BYTES) throw new DomainError("import_file", `File maksimal ${IMPORT_MAX_BYTES / 1024} KB.`);
      const read = await file.text();
      const preview = await previewProductImport(scope, read);
      return preview.error ? { error: preview.error } : { csv: read, preview };
    }
    await importProducts(scope, csv);
  } catch (err) {
    return { error: userError(err) };
  }
  redirect("/seller/products?tab=draft&saved=impor");
}
