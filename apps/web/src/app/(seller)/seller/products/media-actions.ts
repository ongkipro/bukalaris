"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { sellerScope } from "@/lib/context";
import { savedAt, userError } from "@/lib/errors";
import { unlinkMedia, writeMedia } from "@/lib/media";
import { addProductMedia, DomainError, moveMediaUp, removeProductMedia, updateMediaAlt, type SellerScope } from "@bukalaris/db";
import { revalidatePath } from "next/cache";
import { run, text } from "../_run";

/** Bytes are sniffed and rendered in packages/db; the stored widths are written inside the insert transaction and removed again if it fails. */
async function store(scope: SellerScope, productId: number, file: FormDataEntryValue | null) {
  const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(0);
  const written: string[] = [];
  try {
    await addProductMedia(scope, productId, bytes, "", async (files) => {
      for (const file of files) {
        written.push(file.key); // before the write: a half-written file is removed too (unlinkMedia ignores ENOENT)
        await writeMedia(file.key, file.bytes);
      }
    });
  } catch (err) {
    await Promise.all(written.map(unlinkMedia));
    throw err;
  }
}

/** One photo of several: the browser sends them one by one. */
export async function uploadPhotoAction(productId: number, f: FormData): Promise<{ error?: string }> {
  try {
    await requirePortalCsrf(f);
    await store(await sellerScope(), productId, f.get("file"));
  } catch (err) {
    return { error: userError(err) };
  }
  revalidatePath(`/seller/products/${productId}`);
  return {};
}

/** The plain form, without JavaScript. A refused file is named; the others stay. */
export async function uploadMediaAction(productId: number, f: FormData) {
  const back = `/seller/products/${productId}`;
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, () => savedAt(back, "gambar"), async () => {
    const refused: string[] = [];
    for (const file of f.getAll("file")) {
      try {
        await store(scope, productId, file);
      } catch (err) {
        refused.push(`${file instanceof File && file.name ? `${file.name}: ` : ""}${userError(err)}`);
      }
    }
    if (refused.length) throw new DomainError("media_refused", refused.join(" "));
  });
}

export async function updateMediaAltAction(productId: number, mediaId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  await run(back, () => savedAt(back, "gambar"), () => updateMediaAlt(scope, mediaId, text(f, `alt_${mediaId}`)));
}

export async function moveMediaUpAction(productId: number, mediaId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  await run(back, () => savedAt(back, "gambar"), () => moveMediaUp(scope, mediaId));
}

export async function removeMediaAction(productId: number, mediaId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  await run(back, () => savedAt(back, "gambar"), async () => {
    const keys = await removeProductMedia(scope, mediaId);
    await Promise.all(keys.map(unlinkMedia));
  });
}
