"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { sellerScope } from "@/lib/context";
import { unlinkMedia, writeMedia } from "@/lib/media";
import { addProductMedia, moveMediaUp, removeProductMedia, updateMediaAlt } from "@bukalaris/db";
import { run, text } from "../_run";

/** Upload: bytes are sniffed and rendered in packages/db; the stored widths are written inside the insert transaction and removed again if it fails. */
export async function uploadMediaAction(productId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  const written: string[] = [];
  await run(back, () => `${back}?saved=1#gambar`, async () => {
    const file = f.get("file");
    const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(0);
    try {
      await addProductMedia(scope, productId, bytes, text(f, "alt"), async (files) => {
        for (const file of files) {
          written.push(file.key); // before the write: a half-written file is removed too (unlinkMedia ignores ENOENT)
          await writeMedia(file.key, file.bytes);
        }
      });
    } catch (err) {
      await Promise.all(written.map(unlinkMedia));
      throw err;
    }
  });
}

export async function updateMediaAltAction(productId: number, mediaId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  await run(back, () => `${back}?saved=1#gambar`, () => updateMediaAlt(scope, mediaId, text(f, `alt_${mediaId}`)));
}

export async function moveMediaUpAction(productId: number, mediaId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  await run(back, () => `${back}?saved=1#gambar`, () => moveMediaUp(scope, mediaId));
}

export async function removeMediaAction(productId: number, mediaId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  const back = `/seller/products/${productId}`;
  await run(back, () => `${back}?saved=1#gambar`, async () => {
    const keys = await removeProductMedia(scope, mediaId);
    await Promise.all(keys.map(unlinkMedia));
  });
}
