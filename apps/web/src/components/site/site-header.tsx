"use client";

import { cn } from "cn";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CloseIcon, MenuIcon } from "./icons";
import { PRIMARY_NAV, SITE } from "./site-config";

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader({ loginUrl }: { loginUrl: string }) {
  const pathname = usePathname() || "/";
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const firstMobileLinkRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const toggleMenu = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        requestAnimationFrame(() => firstMobileLinkRef.current?.focus());
      }
      return next;
    });
  };

  return (
    <header data-shell-bar className="bg-(--shell) text-white">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-8 sm:py-3.5">
        <Link
          href="/"
          aria-current={pathname === "/" ? "page" : undefined}
          onClick={() => setOpen(false)}
          className="inline-flex min-h-11 items-center rounded-md px-1 text-xl leading-none font-bold tracking-tight text-white transition-opacity hover:opacity-90"
        >
          {SITE.name}
        </Link>

        <nav aria-label="Navigasi utama" className="hidden items-center gap-1 md:flex">
          {PRIMARY_NAV.map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-10 items-center rounded-lg px-3.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-white/18 font-semibold text-white"
                    : "text-(--shell-muted) hover:bg-white/10 hover:text-white",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <a
            href={loginUrl}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-white px-4 text-sm font-semibold text-(--shell) transition-colors hover:bg-(--accent) md:min-h-10"
          >
            Masuk
          </a>
          <button
            ref={toggleRef}
            type="button"
            aria-expanded={open}
            aria-controls="site-mobile-nav"
            aria-label={open ? "Tutup menu navigasi" : "Buka menu navigasi"}
            onClick={toggleMenu}
            className="inline-flex size-11 items-center justify-center rounded-lg border border-white/25 text-white transition-colors hover:bg-white/12 md:hidden"
          >
            {open ? <CloseIcon className="size-5" /> : <MenuIcon className="size-5" />}
          </button>
        </div>
      </div>

      {open && (
        <nav
          id="site-mobile-nav"
          aria-label="Menu navigasi seluler"
          className="border-t border-white/15 bg-(--shell) px-4 pt-2 pb-4 md:hidden"
        >
          <ul className="mx-auto grid max-w-6xl gap-1">
            {PRIMARY_NAV.map((item, idx) => {
              const active = isActivePath(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    ref={idx === 0 ? firstMobileLinkRef : undefined}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "flex min-h-11 items-center rounded-lg px-3 text-base font-medium transition-colors",
                      active
                        ? "bg-white/18 font-semibold text-white"
                        : "text-(--shell-muted) hover:bg-white/10 hover:text-white",
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </header>
  );
}
