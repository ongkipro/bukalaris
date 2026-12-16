"use client";

import { cn } from "cn";
import { XIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

export type ConsoleNavItem = { href: string; label: string };
export type ConsoleNavGroup = { label: string; items: ConsoleNavItem[] };

export const SHELL_NAV_ID = "shell-nav";

/** One sidebar row (D-55): 36 px on wide screens, 44 px in the narrow drawer (touch). */
export const navItem =
  "relative flex min-h-9 items-center rounded-md px-3 text-sm text-foreground/80 transition-colors hover:bg-foreground/[0.06] hover:text-foreground max-lg:min-h-11";
/** The current page: tinted row, location marker and weight, never colour alone (UI-7). */
export const navCurrent =
  "bg-nav-current font-semibold text-nav-current-foreground hover:bg-nav-current hover:text-nav-current-foreground before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-nav-marker";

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
  useEffect(() => hide(ref.current), [pathname]); // back/forward while the drawer is open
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
      <div className="mb-2 flex items-center justify-between gap-2 pl-3 lg:hidden">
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
      className="-ml-1 inline-flex h-10 items-center gap-2 rounded-md px-2 text-sm font-medium hover:bg-current/10 lg:hidden"
    >
      <svg viewBox="0 0 24 24" aria-hidden className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
      Menu
    </button>
  );
}

/**
 * UX-22 grouped navigation inside the sidebar. The server passes only groups that have at least one item the operator may
 * open, so an empty group can never render. The first list holds the groups; the active group (the one whose item is the
 * longest match of the pathname) lists its pages below it, so the DOM and keyboard order stay "sections, then pages".
 */
export function ConsoleNav({ groups }: { groups: ConsoleNavGroup[] }) {
  const pathname = usePathname();
  const matches = groups.flatMap((g) => g.items.map((item) => ({ group: g, item })).filter(({ item }) => pathname === item.href || (item.href.split("/").length > 2 && pathname.startsWith(`${item.href}/`))));
  const best = matches.sort((a, b) => b.item.href.length - a.item.href.length)[0];
  const activeGroup = best?.group ?? null;
  return (
    <>
      <ul className="grid gap-0.5">
        {groups.map((g) => {
          const active = g === activeGroup;
          return (
            <li key={g.label}>
              <Link href={g.items[0]!.href} aria-current={active && best?.item.href === g.items[0]!.href ? "page" : undefined} data-group-active={active ? "true" : undefined} className={cn(navItem, active && "bg-foreground/[0.06] font-semibold text-foreground")}>
                {g.label}
              </Link>
            </li>
          );
        })}
      </ul>
      {activeGroup && (
        <div className="mt-4 border-t pt-3">
          <p aria-hidden className="px-3 pb-1 text-xs font-medium text-muted-foreground">{activeGroup.label}</p>
          <ul aria-label={`Menu ${activeGroup.label}`} className="grid gap-0.5">
            {activeGroup.items.map((item) => {
              const current = best?.item.href === item.href;
              return (
                <li key={item.href}>
                  <Link href={item.href} aria-current={current ? "page" : undefined} className={cn(navItem, current && navCurrent)}>
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}
