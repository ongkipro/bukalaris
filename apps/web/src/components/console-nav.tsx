"use client";

import { CurrentInView } from "@/components/current-in-view";
import { LinkPending } from "@/components/link-pending";
import { cn } from "cn";
import { ChevronRightIcon, MenuIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

/** Work waiting behind a row; hidden at zero. `what` completes the sentence a screen reader hears: "3 pesanan perlu tindakan". */
export type NavBadge = { count: number; what: string };
export type ConsoleNavItem = { href: string; label: string; badge?: NavBadge };
/**
 * `icon` is a rendered element (a component cannot cross from a server layout into this client component). `block` is the heading of the part of
 * the menu the section belongs to; a change of `block` starts a new part, and an empty one is separated by space alone. `foot` keeps a section at
 * the foot of the sidebar, always in view.
 */
export type ConsoleNavGroup = { label: string; icon?: ReactNode; items: ConsoleNavItem[]; block?: string; foot?: boolean };

export const SHELL_NAV_ID = "shell-nav";

/** One sidebar row (D-55): 32 px on wide screens, 44 px in the narrow drawer (touch). */
const navItem =
  "relative flex min-h-8 min-w-0 flex-1 items-center rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground max-lg:min-h-11";
/** The current page: tinted row and weight, never colour alone (UI-7). */
const navCurrent =
  "bg-nav-current font-semibold text-nav-current-foreground hover:bg-nav-current hover:text-nav-current-foreground";

// Browsers without the Popover API show the navigation as a plain block under the top bar: there is nothing to close.
function hide(el: HTMLElement | null) {
  if (el && typeof el.hidePopover === "function" && el.matches(":popover-open")) el.hidePopover();
}

/**
 * The shell navigation (UI-7). Wide: an always-visible sidebar. Narrow: the same element is a `popover` drawer opened by the
 * labelled menu button in the top bar; the browser closes it on Escape (and on a click outside) and returns focus to the
 * button, with or without JavaScript. With JavaScript it also closes when a link inside it is followed.
 */
export function ShellNav({ label, children }: { label: string; children: ReactNode }) {
  const pathname = usePathname();
  const ref = useRef<HTMLElement>(null);
  const shown = useRef(pathname);
  // Back/forward while the drawer is open. Never on the first run: the browser may have opened the drawer before the script was ready.
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    hide(ref.current);
  }, [pathname]);
  return (
    <nav
      ref={ref}
      id={SHELL_NAV_ID}
      popover="auto"
      aria-label={label}
      onClick={(e) => {
        if ((e.target as Element).closest("a")) hide(ref.current);
      }}
      className="admin-drawer" // geometry in globals.css: an always-visible sidebar on wide screens, the drawer below 64rem
    >
      <div className="flex items-center justify-between gap-2 p-3 pb-2 pl-6 lg:hidden">
        <span className="text-sm font-semibold">Menu</span>
        <button type="button" popoverTarget={SHELL_NAV_ID} popoverTargetAction="hide" className="inline-flex size-11 items-center justify-center rounded-md hover:bg-foreground/[0.06]">
          <XIcon className="size-5" aria-hidden />
          <span className="sr-only">Tutup menu</span>
        </button>
      </div>
      {children}
    </nav>
  );
}

/** The narrow-screen opener; hidden where the sidebar is always visible. */
export function ShellMenuButton() {
  return (
    <button
      type="button"
      popoverTarget={SHELL_NAV_ID}
      className="-ml-1 inline-flex h-10 shrink-0 max-sm:h-11 items-center gap-2 rounded-md px-2 text-sm font-medium hover:bg-current/10 lg:hidden"
    >
      <MenuIcon className="size-5" aria-hidden />
      Menu
    </button>
  );
}

/** Beside the link, not inside it, so the link keeps its plain name; the click still reaches the link underneath. */
function Badge({ badge, current, className }: { badge: NavBadge; current: boolean; className?: string }) {
  if (badge.count <= 0) return null;
  return (
    <span data-nav-badge className={cn("pointer-events-none absolute grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums", current ? "bg-nav-marker text-background" : "bg-nav-current text-nav-current-foreground", className)}>
      <span aria-hidden>{badge.count > 99 ? "99+" : badge.count}</span>
      <span className="sr-only">{`${badge.count} ${badge.what}`}</span>
    </span>
  );
}

/** `from` answers `{ store, counts: { [href]: number } }` for the rows that have a badge; the count of the row `title`, when given, also stands in the page title. The whole answer is also sent on as a `LIVE_ANSWER` event, for what stands outside the menu. An answer for another store than the `store` on screen (switched in another tab) is ignored. */
export type LiveCounts = { from: string; title?: string; store: number };
const LIVE_MS = 60_000;
export const LIVE_ANSWER = "console:live-answer";

/** The groups with counts no older than a minute, asked only while the tab is visible. A menu the server renders again brings its own counts. */
function useLiveCounts(groups: ConsoleNavGroup[], from: string | undefined, store: number | undefined): ConsoleNavGroup[] {
  const [answer, setAnswer] = useState<{ groups: ConsoleNavGroup[]; counts: Record<string, number> }>();
  useEffect(() => {
    if (!from) return;
    const stop = new AbortController();
    let last = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const plan = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible" && !stop.signal.aborted) timer = setTimeout(ask, Math.max(0, last + LIVE_MS - Date.now()));
    };
    const ask = async () => {
      last = Date.now();
      try {
        const res = await fetch(from, { signal: stop.signal, headers: { accept: "application/json" } });
        if (res.status === 401 || res.status === 403) return stop.abort(); // signed out or the store closed: the next page says so
        if (res.ok) {
          const body = (await res.json()) as { store: number; counts: Record<string, number> };
          if (body.store === store) {
            setAnswer({ groups, counts: body.counts });
            window.dispatchEvent(new CustomEvent(LIVE_ANSWER, { detail: body }));
          }
        }
      } catch {
        // offline: the counts stay as they were until the next turn
      }
      plan();
    };
    plan();
    document.addEventListener("visibilitychange", plan);
    return () => {
      stop.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", plan);
    };
  }, [groups, from, store]);
  return useMemo(() => {
    if (answer?.groups !== groups) return groups;
    return groups.map((g) => ({ ...g, items: g.items.map((i) => (i.badge && i.href in answer.counts ? { ...i, badge: { ...i.badge, count: answer.counts[i.href]! } } : i)) }));
  }, [groups, answer]);
}

/** "(3) Pesanan": also after the next page has written its own title. */
function useTitleCount(count: number) {
  useEffect(() => {
    const show = (n: number) => {
      const own = document.title.replace(/^\(\d+\+?\) /, "");
      const title = n > 0 ? `(${n > 99 ? "99+" : n}) ${own}` : own;
      if (own && document.title !== title) document.title = title;
    };
    show(count);
    if (count <= 0) return;
    const watch = new MutationObserver(() => show(count));
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
      show(0);
    };
  }, [count]);
}

/** The menu row the current page belongs to: the longest address that contains it. The console's home matches only itself. */
function locate(groups: ConsoleNavGroup[], pathname: string) {
  return groups
    .flatMap((group) => group.items.map((item) => ({ group, item })))
    .filter(({ item }) => pathname === item.href || (item.href.split("/").length > 2 && pathname.startsWith(`${item.href}/`)))
    .sort((a, b) => b.item.href.length - a.item.href.length)[0];
}

/**
 * UX-22 grouped navigation inside the sidebar (D-76, D-88): each section is a link to its first page, with an icon, the work waiting behind it, and
 * its own open/close button. A section with a single page is a plain link. The section you are in opens by itself; any other can be opened without leaving the page. The server passes only
 * groups that have at least one item the viewer may open, so an empty group can never render. A first page named like its section is the section
 * link itself and is not listed twice. Exactly one row carries the location marker. `status` is the state of the account, at the foot.
 */
export function ConsoleNav({ groups: rendered, live, status }: { groups: ConsoleNavGroup[]; live?: LiveCounts; status?: ReactNode }) {
  const groups = useLiveCounts(rendered, live?.from, live?.store);
  const pathname = usePathname();
  // A sheet to print carries no count: its title becomes the name of the saved PDF.
  const sheet = /\/(receipt|cetak|orders\/print)$/.test(pathname);
  useTitleCount(sheet ? 0 : (groups.flatMap((g) => g.items).find((i) => live?.title && i.href === live.title)?.badge?.count ?? 0));
  const uid = useId();
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const best = locate(groups, pathname);

  const blocks: { heading: string | undefined; groups: ConsoleNavGroup[] }[] = [];
  const foot = groups.filter((g) => g.foot);
  for (const g of groups) {
    if (g.foot) continue;
    if (blocks.length === 0 || blocks.at(-1)!.heading !== g.block) blocks.push({ heading: g.block, groups: [] });
    blocks.at(-1)!.groups.push(g);
  }

  const section = (g: ConsoleNavGroup) => {
    const active = g === best?.group;
    const first = g.items[0]!;
    const pages = g.items.length === 1 ? [] : first.label === g.label ? g.items.slice(1) : g.items;
    const expanded = pages.length > 0 && (toggled[g.label] ?? active);
    const isFirst = active && best?.item.href === first.href;
    // The marker sits on the page row when that row is visible, otherwise on the section.
    const marked = active && (!expanded || (isFirst && !pages.includes(first)));
    // Closed, a section also carries what waits on its pages; open, every page shows its own.
    const own = pages.includes(first) ? undefined : first.badge;
    const inside = expanded ? [] : pages.flatMap((p) => (p.badge && p.badge.count > 0 ? [p.badge] : []));
    const waiting = [...(own && own.count > 0 ? [own] : []), ...inside];
    const listId = `${uid}-${g.label.replace(/\W+/g, "-")}`;
    return (
      <li key={g.label} className="grid gap-0.5">
        <div className="relative flex items-center">
          <Link
            href={first.href}
            data-nav-section
            aria-current={isFirst ? "page" : undefined}
            data-group-active={active ? "true" : undefined}
            className={cn(navItem, "micon-host gap-2.5", pages.length > 0 && "pr-10", active && "font-semibold text-foreground", marked && navCurrent)}
          >
            {g.icon && <span aria-hidden className={cn("shrink-0 [&_svg]:size-[1.125rem]", active ? "text-nav-marker" : "text-muted-foreground")}>{g.icon}</span>}
            {g.label}
            <LinkPending className={waiting.length > 0 ? "mr-7 ml-auto" : "ml-auto"} />
          </Link>
          {waiting.length > 0 && (
            <Badge current={marked} badge={{ count: waiting.reduce((n, w) => n + w.count, 0), what: waiting.length === 1 ? waiting[0]!.what : "hal perlu tindakan" }} className={pages.length > 0 ? "right-10" : "right-2"} />
          )}
          {pages.length > 0 && (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={listId}
              aria-label={`${expanded ? "Tutup" : "Buka"} menu ${g.label}`}
              onClick={() => setToggled((t) => ({ ...t, [g.label]: !expanded }))}
              className="absolute right-1 grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.08] hover:text-foreground max-lg:right-0 max-lg:size-11"
            >
              <ChevronRightIcon aria-hidden className={cn("size-4 transition-transform motion-reduce:transition-none", expanded && "rotate-90")} />
            </button>
          )}
        </div>
        {expanded && (
          <ul id={listId} aria-label={`Menu ${g.label}`} className="mb-1 grid gap-0.5">
            {pages.map((item) => {
              const current = best?.item.href === item.href;
              return (
                <li key={item.href} className="relative flex items-center">
                  <Link href={item.href} aria-current={current ? "page" : undefined} className={cn(navItem, "text-[0.8125rem] max-lg:text-sm", g.icon && "pl-10", current && navCurrent)}>
                    {item.label}
                    <LinkPending className={item.badge ? "mr-7 ml-auto" : "ml-auto"} />
                  </Link>
                  {item.badge && <Badge badge={item.badge} current={current} className="right-2" />}
                </li>
              );
            })}
          </ul>
        )}
      </li>
    );
  };

  return (
    <>
      <div data-nav-scroll className="grid content-start gap-4 px-3 pt-1 pb-6">
        {blocks.map((block, b) => (
          <div key={b} className="grid gap-1">
            {block.heading && <p id={`${uid}-block-${b}`} className="px-3 text-xs font-medium text-muted-foreground">{block.heading}</p>}
            <ul className="grid gap-0.5" aria-labelledby={block.heading ? `${uid}-block-${b}` : undefined}>{block.groups.map(section)}</ul>
          </div>
        ))}
        <CurrentInView current={pathname} />
      </div>
      {(status || foot.length > 0) && (
        <div className="grid gap-0.5 px-3 pt-2 max-lg:pb-3">
          {status}
          {foot.length > 0 && <ul className="grid gap-0.5">{foot.map(section)}</ul>}
        </div>
      )}
    </>
  );
}
