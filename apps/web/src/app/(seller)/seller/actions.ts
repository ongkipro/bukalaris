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
  revokeInvitation,
  updateProduct,
  updateVariant,
} from "@bukalaris/db";
import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { sellerScope, STORE_COOKIE } from "@/lib/context";
import { readMedia, unlinkMedia, writeMedia } from "@/lib/media";
import { userError, withError } from "@/lib/errors";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const productFields = (f: FormData) => ({
  title: text(f, "title"),
  description: text(f, "description"),
  ...(f.get("kind") ? { kind: text(f, "kind") } : {}),
  status: text(f, "status"),
  slug: text(f, "slug"),
});
const variantFields = (f: FormData, prefix = "") => ({
  title: text(f, `${prefix}title`),
  sku: text(f, `${prefix}sku`),
  price: text(f, `${prefix}price`),
  weightGrams: text(f, `${prefix}weightGrams`),
  trackStock: f.get(`${prefix}trackStock`) === "on",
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
  await requirePortalCsrf(f, "/seller/products");
  // Only a preference: sellerContext() honours it only with membership.
  (await cookies()).set(STORE_COOKIE, text(f, "storeId"), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
  redirect("/seller/products");
}

export async function createProductAction(f: FormData) {
  await requirePortalCsrf(f, "/seller/products/new");
  const scope = await sellerScope();
  await run("/seller/products/new", (id) => `/seller/products/${id}?saved=1`, () =>
    createProduct(scope, { ...productFields(f), variant: { ...variantFields(f, "variant_"), stock: text(f, "variant_stock") } }),
  );
}

export async function updateProductAction(productId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  await run(back, () => `${back}?saved=1`, () => updateProduct(scope, productId, productFields(f), { expectedUpdatedAt: text(f, "expectedUpdatedAt") || undefined }));
}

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

export async function addVariantAction(productId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  await run(back, () => `${back}?saved=1`, () => addVariant(scope, productId, { ...variantFields(f, "new_"), stock: text(f, "new_stock") }));
}

export async function updateVariantAction(productId: number, variantId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  await run(back, () => `${back}?saved=1`, () => updateVariant(scope, variantId, variantFields(f, `v${variantId}_`)));
}

export async function changeMemberAction(userId: string, f: FormData) {
  await requirePortalCsrf(f, "/seller/members");
  const scope = await sellerScope();
  const role = text(f, "role");
  await run("/seller/members", () => "/seller/members?saved=1", () =>
    changeMember(scope, userId, role === "remove" ? null : (role as "owner" | "staff")),
  );
}

export async function inviteMemberAction(f: FormData) {
  await requirePortalCsrf(f, "/seller/members");
  const scope = await sellerScope();
  const base = surfaceOriginsFromEnv(process.env).appOrigin;
  await run("/seller/members", () => "/seller/members?saved=1", () =>
    createInvitation(scope, dbMailer(db()), { email: text(f, "email"), role: text(f, "role") }, (token) => `${base}/invite/${token}`),
  );
}

export async function revokeInvitationAction(invitationId: number, f: FormData) {
  await requirePortalCsrf(f, "/seller/members");
  const scope = await sellerScope();
  await run("/seller/members", () => "/seller/members?saved=1", () => revokeInvitation(scope, invitationId));
}
