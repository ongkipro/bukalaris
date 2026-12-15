import { buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { ProductSort } from "@bukalaris/db";

/** SF-03/SF-04 sort: a plain GET form (works without JavaScript, the choice stays in the URL); `keep` carries the other query values. */
export function SortForm({ action, sort, defaultLabel, keep = {} }: { action: string; sort: ProductSort; defaultLabel: string; keep?: Record<string, string> }) {
  // A fixed id, not useId(): in a Server Component useId counts per RSC request, so after a client-side navigation (the D-51
  // pager, a collection link) it repeats the header search field's id and the label would name that field. One sort form a page.
  const id = "sf-sort";
  const labels: Record<ProductSort, string> = { default: defaultLabel, price_asc: "Harga terendah", price_desc: "Harga tertinggi", newest: "Terbaru" };
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm">
      {Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label htmlFor={id} className="text-muted-foreground">Urutkan</label>
      <NativeSelect id={id} name="sort" defaultValue={sort} className="w-44">
        {(Object.keys(labels) as ProductSort[]).map((s) => <option key={s} value={s}>{labels[s]}</option>)}
      </NativeSelect>
      <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>Terapkan</button>
    </form>
  );
}
