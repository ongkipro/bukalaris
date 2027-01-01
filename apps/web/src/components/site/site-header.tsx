"use client";

import { Logo } from "@/components/brand/logo";
import { cn } from "cn";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CloseIcon, MenuIcon } from "./icons";
import { PRIMARY_NAV } from "./site-config";

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader({ loginUrl }: { loginUrl: string }) {
  const pathname = usePathname() || "/";
  const isHome = pathname === "/";
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const firstMobileLinkRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 32);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    firstMobileLinkRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const overDarkHero = isHome && !scrolled && !open;

  return (
    <header
      data-shell-bar
      data-header-mode={overDarkHero ? "hero" : "surface"}
      className={cn(
        "fixed inset-x-0 top-0 z-40 transition-[padding] duration-200",
        overDarkHero ? "px-0 pt-0" : "px-2.5 pt-2 sm:px-5",
      )}
    >
      <div
        className={cn(
          "mx-auto flex w-full max-w-6xl items-center justify-between gap-2 transition-[background-color,box-shadow,border-color,border-radius] duration-200 sm:gap-3",
          overDarkHero
            ? "h-16 bg-transparent px-4 text-white sm:px-8 md:h-[4.25rem]"
            : "h-14 rounded-2xl bg-white/95 px-3.5 text-slate-900 shadow-sm ring-1 ring-slate-900/8 backdrop-blur-[6px] sm:px-6 md:h-[3.75rem]",
        )}
      >
        <Link
          href="/"
          aria-current={pathname === "/" ? "page" : undefined}
          onClick={() => setOpen(false)}
          className={cn(
            "inline-flex min-h-11 items-center rounded-md px-1 transition-opacity hover:opacity-90",
            overDarkHero ? "text-white" : "text-primary",
          )}
        >
          <Logo />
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
                  "inline-flex min-h-10 items-center rounded-lg px-3.5 text-sm font-medium transition-colors duration-200",
                  overDarkHero
                    ? active
                      ? "bg-white/18 font-semibold text-white"
                      : "text-(--shell-muted) hover:bg-white/10 hover:text-white"
                    : active
                      ? "bg-(--accent) font-semibold text-(--accent-foreground)"
                      : "text-slate-700 hover:bg-slate-100 hover:text-slate-950",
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
            className={cn(
              "inline-flex min-h-10 items-center justify-center rounded-lg px-3.5 text-sm font-semibold transition-colors duration-200 sm:px-4",
              overDarkHero
                ? "bg-white text-(--site-deep) hover:bg-(--accent)"
                : "bg-primary text-white hover:bg-(--primary-hover)",
            )}
          >
            Masuk
          </a>
          <button
            ref={toggleRef}
            type="button"
            aria-expanded={open}
            aria-controls="site-mobile-nav"
            aria-label={open ? "Tutup menu navigasi" : "Buka menu navigasi"}
            onClick={() => setOpen(!open)}
            className={cn(
              "inline-flex size-11 items-center justify-center rounded-lg border transition-colors duration-200 md:hidden",
              overDarkHero
                ? "border-white/25 text-white hover:bg-white/12"
                : "border-border text-slate-800 hover:bg-slate-100",
            )}
          >
            {open ? <CloseIcon className="size-5" /> : <MenuIcon className="size-5" />}
          </button>
        </div>
      </div>

      {open && (
        <nav
          id="site-mobile-nav"
          aria-label="Menu navigasi seluler"
          className="mx-auto mt-1.5 max-w-6xl rounded-2xl bg-white p-3 shadow-lg ring-1 ring-slate-900/10 md:hidden"
        >
          <ul className="grid gap-1">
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
                      "flex min-h-11 items-center rounded-lg px-3.5 text-base font-medium transition-colors duration-200",
                      active
                        ? "bg-(--accent) font-semibold text-(--accent-foreground)"
                        : "text-slate-800 hover:bg-slate-100 hover:text-slate-950",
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
