import "server-only";
import { pickerImage } from "@/lib/media-thumb";
import { listPages, listStoreImages, type SellerScope } from "@bukalaris/db";

/** What an article may choose from: the store's library and the categories it already uses. */
export async function postChoices(scope: SellerScope, upload: boolean) {
  const [images, posts] = await Promise.all([listStoreImages(scope), listPages(scope, "post")]);
  return { upload, images: images.map((m) => pickerImage({ ...m, productTitle: null })), categories: [...new Set(posts.flatMap((p) => p.category ?? []))].sort((a, b) => a.localeCompare(b, "id")) };
}
