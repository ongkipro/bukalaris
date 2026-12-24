"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";

/** A path inside the store, the same whether the store is named by the host or by `/s/<slug>`. */
export const inStore = (path: string) => path.replace(/^\/s\/[^/]+/, "").replace(/\/+$/, "");

/** One link of a store menu (T-170): a web address leaves the store, everything else opens under the store's own base. The page you are on is marked. */
export function MenuLink({ base, href, className, children }: { base: string; href: string; className: string; children: ReactNode }) {
  const pathname = usePathname();
  if (href.startsWith("https://")) return <a href={href} rel="noopener noreferrer" className={className}>{children}</a>;
  const target = href.startsWith("/") ? `${base}${href}` : `${base || "/"}${href}`;
  const current = !/[?#]/.test(target) && inStore(target) === inStore(pathname);
  return <Link href={target} aria-current={current ? "page" : undefined} className={className}>{children}</Link>;
}

/**
 * Closes the store menu's open sub-menu (T-170). The sub-menu is a native `<details>` that opens and closes without this script; the script adds what
 * the element lacks: Escape (focus returns to its name), a press or focus elsewhere, and a followed link, because the header stays while the page changes.
 * In the narrow drawer, itself a native popover, a sub-menu stays open until it is closed: closing it on a press would move the row under the finger.
 */
export function SubmenuCloser() {
  useEffect(() => {
    const listeners = new AbortController();
    const whileOpen = <E extends "keydown" | "pointerdown" | "focusin" | "click">(type: E, fn: (e: DocumentEventMap[E], menu: HTMLDetailsElement) => void) =>
      document.addEventListener(type, (e) => document.querySelectorAll<HTMLDetailsElement>('details[name="menu-toko"][open]').forEach((menu) => fn(e, menu)), { signal: listeners.signal });
    const inDrawer = (el: Element) => typeof HTMLElement.prototype.showPopover === "function" && el.closest<HTMLElement>("[popover]:popover-open");
    const leave = (e: Event, menu: HTMLDetailsElement) => {
      if (!inDrawer(menu) && !menu.contains(e.target as Node)) menu.open = false;
    };
    whileOpen("pointerdown", leave);
    whileOpen("focusin", leave);
    whileOpen("keydown", (e, menu) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); // the first Escape closes the sub-menu, the next one the drawer
      menu.open = false;
      menu.querySelector("summary")?.focus();
    });
    whileOpen("click", (e, menu) => {
      const link = (e.target as Element).closest("a");
      if (link && menu.contains(link)) menu.open = false;
    });
    document.addEventListener("click", (e) => {
      const link = (e.target as Element).closest("a");
      if (link) (inDrawer(link) || undefined)?.hidePopover();
    }, { signal: listeners.signal });
    // A turned phone can be wide enough for the menu line; the open drawer would lie over the page as a loose strip.
    window.addEventListener("resize", () => {
      const nav = document.querySelector<HTMLElement>(".sf-nav");
      if (nav && inDrawer(nav) && getComputedStyle(nav).position !== "fixed") nav.hidePopover();
    }, { signal: listeners.signal });
    return () => listeners.abort();
  }, []);
  return null;
}
