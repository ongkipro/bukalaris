import { RowMenu, type RowAction } from "@/components/row-menu";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { ArrowLeftIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

const step = buttonVariants({ variant: "ghost", size: "sm", className: "text-muted-foreground max-sm:size-11 max-sm:p-0" });

/**
 * Page header for the admin surfaces (D-55, D-88): optional back link, one h1 (24 px; 20 px on narrow screens) without an icon, an optional inline badge,
 * at most one line of description and the page's one primary action (a default `Button`; one more beside it is `outline`). Everything else goes in `more`,
 * the "Lainnya" menu after it. On narrow screens the action drops under a title that leaves no room beside it.
 * `back`: the list this page was opened from; build its address with `listReturn(sp.back, list, known)` so it keeps the filter and never leads elsewhere.
 * `neighbours`: the records before and after this one in the same list; an end has no link.
 * `width="form"`: the header and everything after it in the same parent is 56rem wide, for settings; a list or report uses the whole page.
 */
export function PageHeader({
  title,
  badge,
  description,
  action,
  more = [],
  back,
  neighbours,
  width = "full",
}: {
  title: ReactNode;
  badge?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  more?: readonly (RowAction | false | null | undefined)[];
  back?: { href: string; label: string };
  neighbours?: { previous?: string | undefined; next?: string | undefined };
  width?: "full" | "form";
}) {
  const others = more.some(Boolean);
  const beside = neighbours && (neighbours.previous || neighbours.next) ? neighbours : undefined;
  return (
    <header className={cn("grid gap-1", width === "form" && "max-w-4xl [&~*]:max-w-4xl")}>
      {(back || beside) && (
        <div className="flex items-center justify-between gap-3">
          {back && (
            <Link href={back.href} className="group/back inline-flex min-h-6 w-fit min-w-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground max-sm:min-h-11">
              <ArrowLeftIcon className="size-3.5 shrink-0 transition-transform group-hover/back:-translate-x-0.5 motion-reduce:transition-none" aria-hidden />
              <span className="truncate">{back.label}</span>
            </Link>
          )}
          {beside && (
            <nav aria-label="Sebelum dan sesudah" className="ml-auto flex shrink-0 gap-1">
              {beside.previous && <Link href={beside.previous} rel="prev" className={step}><ChevronLeftIcon data-icon="inline-start" aria-hidden /><span className="max-sm:sr-only">Sebelumnya</span></Link>}
              {beside.next && <Link href={beside.next} rel="next" className={step}><span className="max-sm:sr-only">Berikutnya</span><ChevronRightIcon data-icon="inline-end" aria-hidden /></Link>}
            </nav>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 sm:flex-nowrap">
        <div className="grid min-w-0 gap-1">
          <div data-page-title className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="min-w-0 text-xl font-bold tracking-[-0.02em] text-balance [overflow-wrap:anywhere] sm:text-2xl">{title}</h1>
            {badge}
          </div>
          {/* Descriptions carry URLs and ids: let any token break rather than widen the page at 320 px. */}
          {description && <p className="max-w-prose text-sm text-muted-foreground text-pretty [overflow-wrap:anywhere]">{description}</p>}
        </div>
        {(action || others) && <div className="flex max-w-full flex-wrap gap-2 sm:shrink-0">{action}{others && <RowMenu label="Lainnya" text="Lainnya" items={more} />}</div>}
      </div>
    </header>
  );
}
