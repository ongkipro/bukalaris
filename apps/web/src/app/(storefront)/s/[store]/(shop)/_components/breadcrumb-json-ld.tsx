import { storefrontHome } from "@/lib/storefront";
import type { StorefrontScope } from "@bukalaris/db";

/** D-121: where a page stands in the store, for search results. `path` is below the store's base; the last step is the page itself. */
export async function BreadcrumbJsonLd({ scope, steps }: { scope: StorefrontScope; steps: { name: string; path: string }[] }) {
  const base = await storefrontHome(scope.storeSlug);
  const data = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [{ name: scope.storeName, path: "" }, ...steps].map((s, i) => ({ "@type": "ListItem", position: i + 1, name: s.name, item: base + s.path })),
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
