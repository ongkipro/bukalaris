"use client";

import Link from "next/link";
import { CurrentInView } from "@/components/current-in-view";
import { LinkPending } from "@/components/link-pending";
import { angka } from "@/lib/format";

/**
 * One look for every URL-addressed filter: a labelled strip of links, so it works without JavaScript and can be shared or bookmarked.
 * The current tab is the raised white one. A strip that is too long runs to the edge of the work area and fades there, so it reads as something to scroll. Counts stand on every tab or on none.
 * The left and right arrows move the focus from tab to tab; Enter opens.
 */
export function FilterTabs<T extends string>({ label, items, current }: { label: string; items: readonly { value: T; label: string; href: string; count?: number }[]; current: T }) {
  const counted = items.every((t) => t.count !== undefined);
  return (
    <nav
      aria-label={label}
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
        const tabs = [...e.currentTarget.querySelectorAll("a")];
        const next = tabs[tabs.indexOf(e.target as HTMLAnchorElement) + step];
        if (!next) return;
        e.preventDefault();
        next.focus();
      }}
      className="-mx-4 w-fit max-w-[calc(100%+2rem)] overflow-x-auto scroll-px-6 px-4 text-sm [scrollbar-width:none] [mask-image:linear-gradient(to_right,transparent,#000_1rem,#000_calc(100%-1rem),transparent)]"
    >
      <div className="flex w-max gap-x-0.5 rounded-lg bg-foreground/[0.06] p-1">
      {items.map((t) => (
        <Link
          key={t.value}
          href={t.href}
          aria-current={t.value === current ? "page" : undefined}
          className="group/tab inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 font-medium whitespace-nowrap text-muted-foreground transition-colors -outline-offset-2! hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-xs max-sm:min-h-11 max-sm:px-3"
        >
          {t.label}
          {counted && <span className="text-xs font-normal tabular-nums group-aria-[current=page]/tab:text-primary">{angka(t.count!)}</span>}
          <LinkPending />
        </Link>
      ))}
      </div>
      <CurrentInView current={current} />
    </nav>
  );
}
