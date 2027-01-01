import type { ProductSort } from "@bukalaris/db";
import Link from "next/link";

/** The order the tabs are read in; `default` is the list's own order. */
const sortLabels = (defaultLabel: string): [ProductSort, string][] => [["default", defaultLabel], ["newest", "Terbaru"], ["price_asc", "Harga naik"], ["price_desc", "Harga turun"]];

/** Plain words with a line under the current one; the row scrolls sideways inside itself when the words do not fit (`min-w-0`: a grid around it must not widen). */
export function LinkTabs({ label, items, className = "" }: { label: string; items: { href: string; label: string; current?: boolean }[]; className?: string }) {
  return (
    <nav aria-label={label} className={`-mx-(--sf-gutter) min-w-0 border-b bg-background @2xl:mx-0 ${className}`}>
      <ul className="flex gap-6 overflow-x-auto px-(--sf-gutter) text-sm @2xl:px-0 [scrollbar-width:none]">
        {items.map((t) => (
          <li key={t.href} className="shrink-0">
            <Link
              href={t.href}
              prefetch={false}
              aria-current={t.current ? "page" : undefined}
              className="inline-flex h-11 items-center border-b-2 border-transparent text-muted-foreground outline-none transition-colors hover:text-foreground -outline-offset-2! aria-[current]:border-primary aria-[current]:font-semibold aria-[current]:text-foreground"
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * SF-02/SF-03 sort: one link per order, so it works without JavaScript; `href` builds the address and carries no cursor. On a narrow
 * container the row stays under the sticky store header (`--sf-under` is where it ends, globals.css).
 */
export function SortTabs({ sort, defaultLabel, href }: { sort: ProductSort; defaultLabel: string; href: (sort: ProductSort) => string }) {
  return (
    <LinkTabs
      label="Urutkan"
      items={sortLabels(defaultLabel).map(([s, label]) => ({ href: href(s), label, current: s === sort }))}
      className="sf-sort-tabs sticky top-[calc(var(--sf-under)-1px)] z-10 @2xl:static"
    />
  );
}
