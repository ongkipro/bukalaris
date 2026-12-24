import { mediaWidths, type Cover, type StoreMedia } from "@bukalaris/db";

/** The smallest copy of a product's cover. Drafts have no public image address, so this is the seller's own media route. */
export const coverThumb = (productId: number, cover: Pick<Cover, "id" | "width"> | undefined) => (cover ? `/seller/products/${productId}/media/${cover.id}?w=${mediaWidths(cover.width)[0]}` : null);

/** The copy of a product's cover that is at least `width` pixels wide, or the widest there is. */
export const coverSrc = (productId: number, cover: Pick<Cover, "id" | "width"> | null, width: number) => (cover ? `/seller/products/${productId}/media/${cover.id}?w=${mediaWidths(cover.width).find((w) => w >= width) ?? mediaWidths(cover.width).at(-1)}` : null);

/** One choice of the image picker. `product` is null for an image of the store itself. */
export type PickerImage = { id: number; label: string; product: string | null; src: string };
export const pickerImage = (m: Pick<StoreMedia, "id" | "alt" | "width" | "productTitle">): PickerImage => ({
  id: m.id,
  label: m.alt || m.productTitle || `Gambar ${m.id}`,
  product: m.productTitle,
  src: `/seller/media/${m.id}?w=${mediaWidths(m.width)[0]}`,
});
