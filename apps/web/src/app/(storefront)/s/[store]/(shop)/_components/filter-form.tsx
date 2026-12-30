import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { rupiah } from "@/lib/format";
import type { ProductFilter } from "@bukalaris/db";
import { XIcon } from "lucide-react";
import Link from "next/link";

/**
 * C39: narrows a collection or a search by the price a card shows and by stock. A plain GET form that opens under its word, so it works without
 * JavaScript and starts at page one. `keep` carries the other query values; `href` is the same list with another filter.
 */
export function FilterForm({ action, filter, keep, href }: { action: string; filter: ProductFilter; keep: Record<string, string>; href: (filter: ProductFilter) => string }) {
  const { min, max, available } = filter;
  const active = [
    min && { label: `Mulai ${rupiah(min)}`, without: { max, available } },
    max && { label: `Sampai ${rupiah(max)}`, without: { min, available } },
    available && { label: "Yang tersedia", without: { min, max } },
  ].filter((a) => !!a);
  const price = "h-11 w-32 tabular-nums";
  return (
    <div className="-my-2 flex flex-wrap items-center gap-x-5 text-sm" data-testid="product-filter">
      {/* Keyed by the filter: after a word is removed the fields start from what is left. */}
      <details key={active.map((a) => a.label).join()} className="open:w-full">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-sm font-medium underline underline-offset-4 [&::-webkit-details-marker]:hidden">Filter</summary>
        <form action={action} className="flex flex-wrap items-end gap-x-4 gap-y-3 pt-1 pb-3">
          {Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <div className="grid gap-1.5">
            <label htmlFor="sf-filter-min" className="inline-flex min-h-6 items-center">Harga terendah</label>
            <Input id="sf-filter-min" name="min" inputMode="numeric" maxLength={15} autoComplete="off" defaultValue={min} className={price} />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="sf-filter-max" className="inline-flex min-h-6 items-center">Harga tertinggi</label>
            <Input id="sf-filter-max" name="maks" inputMode="numeric" maxLength={15} autoComplete="off" defaultValue={max} className={price} />
          </div>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
            <input type="checkbox" name="tersedia" value="1" defaultChecked={available} className="h-6 w-4 accent-primary" />
            Hanya yang tersedia
          </label>
          <button type="submit" className={buttonVariants({ variant: "outline", className: "h-11 px-5" })}>Terapkan</button>
        </form>
      </details>
      {active.map((a) => (
        <Link key={a.label} href={href(a.without)} prefetch={false} className="inline-flex min-h-11 items-center gap-1 rounded-sm tabular-nums underline-offset-4 hover:underline">
          <span className="sr-only">Hapus filter </span>{a.label}<XIcon className="size-4 text-muted-foreground" aria-hidden />
        </Link>
      ))}
    </div>
  );
}
