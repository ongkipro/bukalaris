"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { savedAt, userError } from "@/lib/errors";
import { unlinkMedia, writeMedia } from "@/lib/media";
import { pickerImage, type PickerImage } from "@/lib/media-thumb";
import { addStoreImage, removeStoreImage, updateMediaAlt, type SellerScope } from "@bukalaris/db";
import { run, text } from "../_run";

const BACK = "/seller/media";
const done = () => savedAt(BACK, "gambar");

/** The stored widths are written inside the insert transaction and removed again if it fails, like a product photo. */
async function store(scope: SellerScope, f: FormData): Promise<PickerImage> {
  const file = f.get("file");
  const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(0);
  const alt = text(f, "alt").trim();
  const written: string[] = [];
  try {
    const { id, width } = await addStoreImage(scope, bytes, alt, async (files) => {
      for (const file of files) {
        written.push(file.key); // before the write: a half-written file is removed too
        await writeMedia(file.key, file.bytes);
      }
    });
    return pickerImage({ id, alt, width, productTitle: null });
  } catch (err) {
    await Promise.all(written.map(unlinkMedia));
    throw err;
  }
}

export async function uploadImageAction(f: FormData) {
  await requirePortalCsrf(f, BACK);
  const scope = await sellerScope();
  await run(BACK, done, () => store(scope, f));
}

/** From a picker inside another form: answers with the new image instead of moving on, so nothing typed there is lost. */
export async function uploadPickedImageAction(f: FormData): Promise<{ image: PickerImage } | { error: string }> {
  try {
    await requirePortalCsrf(f);
    return { image: await store(await sellerScope(), f) };
  } catch (err) {
    return { error: userError(err) };
  }
}

export async function updateImageAltAction(id: number, f: FormData) {
  await requirePortalCsrf(f, BACK);
  const scope = await sellerScope();
  await run(BACK, done, () => updateMediaAlt(scope, id, text(f, "alt")));
}

export async function removeImageAction(id: number, f: FormData) {
  await requirePortalCsrf(f, BACK);
  const scope = await sellerScope();
  await run(BACK, done, async () => {
    await Promise.all((await removeStoreImage(scope, id)).map(unlinkMedia));
  });
}
