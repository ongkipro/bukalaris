"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import {
  addVariant,
  changeMember,
  createInvitation,
  createProduct,
  DomainError,
  duplicateProduct,
  db,
  dbMailer,
  replacingDefault,
  resendInvitation, revokeInvitation,
  setProductStatus,
  setProductStatuses,
  saveProduct,
  setVariantHidden,
  updateVariant,
  type ProductStatusResult,
} from "@bukalaris/db";
import type { KeepFormState } from "@/components/keep-form";
import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { sellerScope, STORE_COOKIE } from "@/lib/context";
import { listPath } from "@/lib/list-path.mts";
import { listReturn } from "@/lib/paging";
import { readMedia, unlinkMedia, writeMedia } from "@/lib/media";
import { savedAt, userError, withError, withUndo } from "@/lib/errors";
import { addedNote, keep } from "./_run";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const productFields = (f: FormData) => ({
  title: text(f, "title"),
  description: text(f, "description"),
  ...(f.get("kind") ? { kind: text(f, "kind") } : {}),
  ...(f.get("status") ? { status: text(f, "status") } : {}), // the editor has none: its header menu changes it
  slug: text(f, "slug"),
});
const variantFields = (f: FormData, prefix = "") => ({
  title: text(f, `${prefix}title`),
  sku: text(f, `${prefix}sku`),
  price: text(f, `${prefix}price`),
  weightGrams: text(f, `${prefix}weightGrams`),
  trackStock: f.get(`${prefix}trackStock`) === "on",
  // T-213: absent where a form has no quantity price; the stored one stays.
  ...(f.has(`${prefix}bulkPrice`) ? { bulkMinQuantity: text(f, `${prefix}bulkMinQuantity`), bulkPrice: text(f, `${prefix}bulkPrice`) } : {}),
  // T-44: only physical variant forms carry colour and size; an absent field keeps the stored value.
  ...(f.has(`${prefix}color`) ? { color: text(f, `${prefix}color`), size: text(f, `${prefix}size`) } : {}),
});

/** Run a mutation; on an expected failure go back with a message, otherwise to `done`. */
async function run(back: string, done: (result: unknown) => string, op: () => Promise<unknown>) {
  let result: unknown;
  let error: string | undefined;
  try {
    result = await op();
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back, error) : done(result));
}

export async function switchStore(f: FormData) {
  const to = listPath(f.get("from"));
  await requirePortalCsrf(f, to);
  // Only a preference: sellerContext() honours it only with membership.
  (await cookies()).set(STORE_COOKIE, text(f, "storeId"), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
  redirect(to);
}

export type NewProductState = { error?: string; typed?: Record<string, string> };

/** A refusal comes back with everything that was typed (P-06). */
export async function createProductAction(_prev: NewProductState, f: FormData): Promise<NewProductState> {
  await requirePortalCsrf(f, "/seller/products/new");
  let id: number;
  try {
    const variant = variantFields(f, "variant_");
    id = await createProduct(await sellerScope(), { ...productFields(f), variant: { ...variant, title: variant.title.trim() || "Default", stock: text(f, "variant_stock") } });
  } catch (err) {
    return { error: userError(err), typed: Object.fromEntries([...f.entries()].filter((e): e is [string, string] => typeof e[1] === "string" && !/^[_$]/.test(e[0]))) };
  }
  redirect(`/seller/products/${id}?saved=1#gambar`);
}

/** The whole editor at once; a refusal is answered in place, so nothing typed is lost. */
export async function updateProductAction(productId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  const back = `/seller/products/${productId}`;
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  // Only the owner's page has these fields; the service refuses them from anyone else.
  const costs = [...f.keys()].flatMap((k) => { const id = /^cost_(\d{1,15})$/.exec(k)?.[1]; return id ? [{ variantId: Number(id), cost: text(f, k) }] : []; });
  try {
    await saveProduct(
      scope,
      productId,
      {
        product: productFields(f),
        ...(f.has("brand") && { attributes: Object.fromEntries(["googleCategoryId", "brand", "gtin", "mpn", "gender", "ageGroup"].map((k) => [k, text(f, k)])) }),
        ...(f.has("note") && { note: text(f, "note") }),
        ...(costs.length > 0 && { costs }),
      },
      { expectedUpdatedAt: text(f, "expectedUpdatedAt") || undefined },
    );
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(`${back}?saved=1`);
}

async function changeProductStatus(productId: number, status: "active" | "draft" | "archived", back: string, f: FormData) {
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, () => `${back}${back.includes("?") ? "&" : "?"}saved=${status}`, () => setProductStatus(scope, productId, status));
}

/** From the product list (D-88): only the status changes; the same rules as the editor decide whether the product may go live. */
export async function productStatusAction(productId: number, status: "active" | "draft" | "archived", back: string, f: FormData) {
  const list = listReturn(back, "/seller/products");
  await (status === "archived" ? archiveProduct(productId, list, f) : changeProductStatus(productId, status, list, f));
}

/** From the product detail menu (D-88): same status transition, returning to the product detail page. */
export async function productDetailStatusAction(productId: number, status: "active" | "draft" | "archived", f: FormData) {
  const back = `/seller/products/${productId}`;
  await (status === "archived" ? archiveProduct(productId, back, f) : changeProductStatus(productId, status, back, f));
}

/** Archiving comes back with "Urungkan" (P-17). */
async function archiveProduct(productId: number, back: string, f: FormData) {
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, (result) => archivedHref(scope.storeId, result as ProductStatusResult, back), async () => {
    const [result] = await setProductStatuses(scope, { ids: [productId], status: "archived" });
    if (result!.refused) throw new DomainError("refused", result!.refused);
    return result;
  });
}
const archivedHref = (store: number, { id, title, change }: ProductStatusResult, back: string) =>
  change === null // it was archived already
    ? `${back}${back.includes("?") ? "&" : "?"}saved=archived`
    : withUndo({ message: `${Array.from(title).slice(0, 60).join("")} diarsipkan.`, kind: "product.archive", target: id, former: JSON.stringify([change]), left: "archived", store, back });

/** T-3 SC-03: a draft copy with variants and images; image files are copied inside the insert transaction and removed again if it fails. */
export async function duplicateProductAction(productId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const written: string[] = [];
  await run(`/seller/products/${productId}`, (id) => `/seller/products/${id}?saved=duplicate`, async () => {
    try {
      return await duplicateProduct(scope, productId, async (from, to) => {
        const bytes = await readMedia(from);
        if (!bytes) throw new DomainError("media_missing", "Salah satu gambar produk asli tidak ditemukan. Hapus gambar itu dari produk asli, lalu duplikat lagi.");
        await writeMedia(to, bytes);
        written.push(to);
      });
    } catch (err) {
      await Promise.all(written.map(unlinkMedia));
      throw err;
    }
  });
}

export async function addVariantAction(productId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  const fields = variantFields(f, "new_");
  const looks = [fields.color, fields.size].map((v) => v?.trim()).filter(Boolean).join(" / ");
  return keep((first) => savedAt(back, "varian", addedNote(first) ?? undefined), () => replacingDefault(scope, productId, async () => {
    const title = fields.title.trim() || looks.slice(0, 120);
    if (!title) throw new DomainError("invalid_input", "Isi nama varian, warna, atau ukurannya.");
    await addVariant(scope, productId, { ...fields, title, stock: text(f, "new_stock") }, text(f, "new_cost"));
    return looks !== "";
  }));
}

export async function updateVariantAction(productId: number, variantId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  return keep(() => savedAt(back, "varian"), () => updateVariant(scope, variantId, variantFields(f, `v${variantId}_`)));
}

/** N-16: from the menu of a variant row; the service refuses the last variant that shows and one in a running flash sale. */
export async function hideVariantAction(productId: number, variantId: number, hidden: boolean, f: FormData) {
  const back = `/seller/products/${productId}`;
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, () => savedAt(back, "varian", hidden ? "varian-sembunyi" : "varian-tampil"), () => setVariantHidden(scope, variantId, hidden));
}

export async function changeMemberAction(userId: string, f: FormData) {
  await requirePortalCsrf(f, "/seller/members");
  const scope = await sellerScope();
  const role = text(f, "role");
  await run("/seller/members", () => savedAt("/seller/members", "anggota"), () =>
    changeMember(scope, userId, role === "remove" ? null : (role as "owner" | "staff")),
  );
}

/** A refusal stays in the panel with what was typed. */
export async function inviteMemberAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, "/seller/members");
  const scope = await sellerScope();
  const base = surfaceOriginsFromEnv(process.env).appOrigin;
  try {
    await createInvitation(scope, dbMailer(db()), { email: text(f, "email"), role: text(f, "role") }, (token) => `${base}/invite/${token}`);
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt("/seller/members", "undangan"));
}

export async function resendInvitationAction(invitationId: number, f: FormData) {
  await requirePortalCsrf(f, "/seller/members");
  const scope = await sellerScope();
  const base = surfaceOriginsFromEnv(process.env).appOrigin;
  await run("/seller/members", () => savedAt("/seller/members", "undangan"), () => resendInvitation(scope, invitationId, (token) => `${base}/invite/${token}`));
}

export async function revokeInvitationAction(invitationId: number, f: FormData) {
  await requirePortalCsrf(f, "/seller/members");
  const scope = await sellerScope();
  await run("/seller/members", () => savedAt("/seller/members", "undangan"), () => revokeInvitation(scope, invitationId));
}
