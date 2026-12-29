import { buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { ProductSort } from "@bukalaris/db";
import Link from "next/link";

/** The order the tabs are read in; `default` is the list's own order. */
const sortLabels = (defaultLabel: string): [ProductSort, string][] => [["default", defaultLabel], ["newest", "Terbaru"], ["price_asc", "Harga naik"], ["price_desc", "Harga turun"]];

/** Plain words with a line under the current one; the row scrolls sideways inside itself when the words do not fit. */
export function LinkTabs({ label, items, className = "" }: { label: string; items: { href: string; label: string; current?: boolean }[]; className?: string }) {
  return (
    <nav aria-label={label} className={`-mx-(--sf-gutter) border-b bg-background @2xl:mx-0 ${className}`}>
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
 * SF-02/SF-03 sort in Etalase: one link per order, so it works without JavaScript; `href` builds the address and carries no cursor. On a narrow
 * container the row stays under the sticky store header (`--sf-head` is its height, globals.css).
 */
export function SortTabs({ sort, defaultLabel, href }: { sort: ProductSort; defaultLabel: string; href: (sort: ProductSort) => string }) {
  return (
    <LinkTabs
      label="Urutkan"
      items={sortLabels(defaultLabel).map(([s, label]) => ({ href: href(s), label, current: s === sort }))}
      className="sticky top-[calc(var(--sf-head)-1px)] z-10 @2xl:static"
    />
  );
}

/** The same sort in Butik: a plain GET form (works without JavaScript, the choice stays in the URL); `keep` carries the other query values. */
export function SortForm({ action, sort, defaultLabel, keep = {} }: { action: string; sort: ProductSort; defaultLabel: string; keep?: Record<string, string> }) {
  // A fixed id, not useId(): in a Server Component useId counts per RSC request, so after a client-side navigation (the D-51
  // pager, a collection link) it repeats the header search field's id and the label would name that field. One sort form a page.
  const id = "sf-sort";
  const labels: Record<ProductSort, string> = { default: defaultLabel, price_asc: "Harga terendah", price_desc: "Harga tertinggi", newest: "Terbaru" };
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm max-md:w-full">
      {Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label htmlFor={id} className="shrink-0 text-muted-foreground">Urutkan</label>
      <NativeSelect id={id} name="sort" defaultValue={sort} className="min-w-36 flex-1 max-md:[&_select]:h-11 md:w-44 md:flex-none">
        {(Object.keys(labels) as ProductSort[]).map((s) => <option key={s} value={s}>{labels[s]}</option>)}
      </NativeSelect>
      <button type="submit" className={buttonVariants({ variant: "outline", className: "shrink-0 max-md:h-11" })}>Terapkan</button>
    </form>
  );
}
