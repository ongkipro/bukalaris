import type { StoreTheme } from ".";
import { etalase } from "./etalase";

/** D-116: a wall of photos in their own height; its CSS is galeri.css. */
export const galeri: StoreTheme = {
  home: { produk: etalase.home.produk },
  Product: etalase.Product,
};
