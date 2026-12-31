import type { Template } from "@bukalaris/db";
import type { ReactNode } from "react";
import type { ProductParts } from "../_components/product-parts";
import { customA } from "./custom-a";
import { customB } from "./custom-b";
import { etalase } from "./etalase";
import { galeri } from "./galeri";
import { minimalis } from "./minimalis";
import { SHARED, type HomeParts, type HomeProps } from "./parts";

/**
 * D-116: one theme. `home`: the parts of the home page it draws its own way, over the shared ones (`parts.tsx`). `Product`: how it arranges the parts
 * of a product page (`_components/product-parts.tsx`). Everything else about it is CSS. What a theme offers the seller is in packages/db `theme.ts`.
 */
export type StoreTheme = { home: HomeParts; Product: (parts: ProductParts) => ReactNode };

const THEME: Record<Template, StoreTheme> = { etalase, minimalis, galeri, "custom-a": customA, "custom-b": customB };

/** SF-01 body, shared by the home page and the seller's preview (D-56): the parts in the seller's order. A later page of the list is the list alone. */
export function HomeView(props: HomeProps) {
  const { page, storeName, view } = props;
  const parts = { ...SHARED, ...THEME[view.template].home };
  return (
    <div data-home className="grid grid-cols-[minmax(0,1fr)] gap-(--sf-section)">
      {!page.cursor && <h1 className="sr-only">{storeName}</h1>}
      {(page.cursor ? (["produk"] as const) : view.look.parts).map((name) => {
        const Part = parts[name];
        return Part && <Part key={name} {...props} />;
      })}
    </div>
  );
}

export const ProductView = (parts: ProductParts) => THEME[parts.view.template].Product(parts);
