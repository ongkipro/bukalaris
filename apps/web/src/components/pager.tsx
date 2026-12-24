import { buttonVariants } from "@/components/ui/button";
import { angka } from "@/lib/format";
import { PAGE_SIZE, pageNumbers } from "@/lib/paging";
import { cn } from "cn";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Page numbers under a work list (D-91): where you are, how many rows there are, and plain links, so it works without JavaScript. `href` keeps the
 * tab, search and filters of the list and leaves page one out of the address. Nothing is shown for a single page.
 */
export function Pager({ page, pages, total, size = PAGE_SIZE, noun, href, name = noun }: { page: number; pages: number; total: number; size?: number; noun: string; href: (page: number) => string; /** Names the navigation when a page has more than one list. */ name?: string }) {
  if (pages <= 1) return null;
  const step = "max-sm:size-11 max-sm:p-0";
  return (
    <nav aria-label={`Halaman ${name}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 text-sm">
      <p className="text-muted-foreground tabular-nums">
        {angka((page - 1) * size + 1)}–{angka(Math.min(page * size, total))} dari {angka(total)} {noun}
      </p>
      <ul className="flex items-center gap-1 max-sm:w-full max-sm:justify-between">
        <li>
          {page > 1 && (
            <Link href={href(page - 1)} rel="prev" className={buttonVariants({ variant: "outline", className: step })}>
              <ChevronLeftIcon data-icon="inline-start" aria-hidden />
              <span className="max-sm:sr-only">Sebelumnya</span>
            </Link>
          )}
        </li>
        {pageNumbers(page, pages).map((n, i) =>
          n === 0 ? (
            <li key={`gap-${i}`} aria-hidden className="px-1 text-muted-foreground max-sm:hidden">…</li>
          ) : (
            <li key={n} className="max-sm:hidden">
              <Link href={href(n)} aria-label={`Halaman ${n}`} aria-current={n === page ? "page" : undefined} className={cn(buttonVariants({ variant: n === page ? "secondary" : "ghost" }), "min-w-9 tabular-nums", n === page && "font-semibold")}>
                {angka(n)}
              </Link>
            </li>
          ),
        )}
        <li className="text-muted-foreground tabular-nums sm:hidden">Halaman {angka(page)} dari {angka(pages)}</li>
        <li>
          {page < pages && (
            <Link href={href(page + 1)} rel="next" className={buttonVariants({ variant: "outline", className: step })}>
              <span className="max-sm:sr-only">Berikutnya</span>
              <ChevronRightIcon data-icon="inline-end" aria-hidden />
            </Link>
          )}
        </li>
      </ul>
    </nav>
  );
}

/** Under a history that only grows (D-91): older rows by cursor, and the way back to the newest. It knows no total, so it shows none. */
export function OlderPager({ newest, older, noun, labels }: { /** Link to the start; only on a later page. */ newest?: string | undefined; older?: string | undefined; noun: string; /** Other words for "back" and "on", for a list that does not run from new to old. */ labels?: readonly [back: string, on: string] }) {
  if (!newest && !older) return null;
  return (
    <nav aria-label={`Halaman ${noun}`} className="flex flex-wrap items-center justify-between gap-2">
      {newest && (
        <Link href={newest} className={buttonVariants({ variant: "outline", className: "max-sm:h-11" })}>
          <ChevronLeftIcon data-icon="inline-start" aria-hidden />{labels?.[0] ?? "Kembali ke terbaru"}
        </Link>
      )}
      {older && (
        <Link href={older} rel="next" className={buttonVariants({ variant: "outline", className: "ml-auto max-sm:h-11" })}>
          <span className="first-letter:uppercase">{labels?.[1] ?? `${noun} lebih lama`}</span>
          <ChevronRightIcon data-icon="inline-end" aria-hidden />
        </Link>
      )}
    </nav>
  );
}

/** Under a short list that stops at `cap` rows (D-91): says so when it did, and where the rest is. */
export function Capped({ shown, cap, children }: { shown: number; cap: number; /** Where the rest is, for example "sisanya di halaman Kasus". */ children?: ReactNode }) {
  if (shown < cap) return null;
  return <p className="text-xs text-muted-foreground">Hanya {angka(cap)} terbaru yang tampil di sini{children ? <>; {children}</> : null}.</p>;
}
