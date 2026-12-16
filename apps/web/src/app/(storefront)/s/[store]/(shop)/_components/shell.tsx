import { LOGO_CLASS, type LogoImage } from "@/lib/media";
import { MessageCircleIcon, ShoppingBagIcon } from "lucide-react";
import Link from "next/link";
import { waLink } from "../_lib";
import { SearchForm } from "./search-form";

export type ShellData = {
  storeName: string;
  base: string;
  whatsapp: string | null;
  collections: { id: number; slug: string; title: string }[];
  pages: { id: number; slug: string; title: string }[];
  promo: unknown;
  /** T-136: drawn in place of the name in the header, with the name as its text; the footer keeps the name. */
  logo: LogoImage | null;
};

/** Header (store name, search, cart, navigation) of the storefront shell; shared by the `(shop)` layout and the seller theme preview (D-56). */
export function ShellHeader({ storeName, base, collections, pages, promo, logo }: ShellData) {
  const home = base || "/";
  const nav = [
    ...(promo ? [{ href: `${base}/promo`, label: "Promo" }] : []),
    ...collections.map((c) => ({ href: `${base}/collections/${c.slug}`, label: c.title })),
    ...pages.map((p) => ({ href: `${base}/pages/${p.slug}`, label: p.title })),
  ];
  return (
  <header className="sf-header sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
    <div className="sf-wrap flex items-center gap-3 py-3">
      <Link href={home} className="min-w-0 truncate rounded-md text-lg font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- widths are rendered at upload (D-54); the optimizer is off
          <img {...logo} alt={storeName} className={LOGO_CLASS} decoding="async" fetchPriority="high" data-testid="store-logo" />
        ) : (
          storeName
        )}
      </Link>
      <div className="flex flex-1 justify-end">
        <SearchForm id="sf-search-header" base={base} className="sf-search-top w-full max-w-xs" />
      </div>
      <Link
        href={`${base}/cart`}
        className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ShoppingBagIcon className="size-4" aria-hidden />
        Keranjang
      </Link>
    </div>
    {nav.length > 0 && (
      <nav aria-label="Navigasi toko" className="sf-wrap -mt-1 overflow-x-auto pt-1 pb-2 [scrollbar-width:none]">
        <ul className="flex gap-1 text-sm">
          {nav.map((item) => (
            <li key={item.href} className="shrink-0">
              <Link href={item.href} className="inline-block rounded-full px-3 py-1.5 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    )}
  </header>
  );
}

/** Footer of the storefront shell; shared like {@link ShellHeader}. */
export function ShellFooter({ storeName, base, whatsapp, pages }: ShellData) {
  return (
  <footer className="border-t bg-muted/30">
    <div className="sf-wrap grid gap-4 py-6 text-sm text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-medium text-foreground">{storeName}</p>
        {whatsapp && (
          <a
            href={waLink(whatsapp, storeName)}
            rel="noopener noreferrer"
            target="_blank"
            className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1.5 text-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <MessageCircleIcon className="size-4" aria-hidden />
            Tanya via WhatsApp
          </a>
        )}
      </div>
      {pages.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {pages.map((p) => (
            <li key={p.id}>
              <Link href={`${base}/pages/${p.slug}`} className="inline-flex min-h-6 items-center rounded-sm py-1 underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{p.title}</Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs">Ditenagai Bukalaris</p>
    </div>
  </footer>
  );
}
