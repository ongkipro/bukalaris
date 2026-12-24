import { buttonVariants } from "@/components/ui/button";
import { SearchIcon } from "lucide-react";

/**
 * Plain GET form: works without JavaScript and keeps the query in the URL (SF-03). The header and a page may both render it,
 * so each placement passes its own fixed `id` for the label: `useId()` in a Server Component counts per RSC request and repeats
 * the header's id after a client navigation (D-51).
 */
export function SearchForm({ id, base, q = "", className = "", autoFocus = false, showSubmit = false }: { id: string; base: string; q?: string; className?: string; autoFocus?: boolean; showSubmit?: boolean }) {
  return (
    <form role="search" action={`${base}/search`} className={`flex items-center gap-2 ${className}`}>
      <div className="relative min-w-0 flex-1">
        <label htmlFor={id} className="sr-only">Cari produk</label>
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          id={id}
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Cari produk"
          maxLength={100}
          autoFocus={autoFocus}
          className="h-11 w-full rounded-full border border-input bg-background pr-4 pl-10 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
        />
      </div>
      {showSubmit && (
        <button type="submit" className={buttonVariants({ className: "h-11 shrink-0 rounded-full px-5" })}>
          Cari
        </button>
      )}
    </form>
  );
}
