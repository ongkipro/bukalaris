import { ConsoleNav, ShellMenuButton, ShellNav, type ConsoleNavGroup } from "@/components/console-nav";
import { NavLink } from "@/components/nav-link";
import { cn } from "cn";
import { LogOutIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export type NavItem = { href: string; label: string };

/**
 * Shared operator shell for Seller Admin and the Affiliate portal (`tone="seller"`) and the Owner console (`tone="platform"`:
 * dark top bar, cooler canvas and an ink location marker, so an operator always knows they act on every store). D-55, UI-7:
 * skip link → top bar (menu button below 64rem, brand, store/platform context, tools, account) → sidebar navigation (a
 * drawer below 64rem) + main. `.admin-ui` switches the admin tokens on (globals.css); nothing outside this shell gets them.
 * Seller Admin and the Owner console pass permission-filtered `groups` (UX-22); the Affiliate portal a flat `nav`.
 */
export function AdminShell({
  tone,
  brand,
  home,
  nav,
  groups,
  navLabel,
  actions,
  context,
  email,
  signOut,
  children,
}: {
  tone: "seller" | "platform";
  brand: string;
  home: string;
  nav?: NavItem[];
  /** Grouped navigation, already filtered by the viewer's capabilities. */
  groups?: ConsoleNavGroup[];
  navLabel?: string;
  /** Text-labelled tools that sit before the account controls (for example "Lapor masalah"). */
  actions?: ReactNode;
  /** Persistent scope indicator (store name + role, or the platform label), plus the switcher when there is one. */
  context?: ReactNode;
  email: string;
  signOut: (f: FormData) => Promise<void>;
  children: ReactNode;
}) {
  const platform = tone === "platform";
  const items = nav ?? [];
  const hasGroups = (groups?.length ?? 0) > 0;
  const hasNav = items.length > 0 || hasGroups;
  return (
    <div className="admin-ui flex flex-1 flex-col" data-tone={tone}>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Lewati ke konten utama
      </a>
      <header data-shell-bar className="z-30 border-b bg-shell text-shell-foreground lg:sticky lg:top-0">
        <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 lg:h-16 lg:flex-nowrap lg:px-6 lg:py-0">
          {hasNav && <ShellMenuButton />}
          <Link href={home} className="flex min-w-0 shrink-0 items-baseline gap-1.5 rounded-sm text-base font-bold tracking-tight">
            Bukalaris
            {platform && <span className="font-normal text-shell-muted">·</span>}
            <span className="truncate text-sm font-medium text-shell-muted">{brand}</span>
          </Link>
          {context && (
            <div className="order-last flex min-w-0 basis-full flex-wrap items-center gap-x-3 gap-y-1 pb-1 text-sm lg:order-none lg:basis-auto lg:border-l lg:border-current/20 lg:pb-0 lg:pl-3">
              {context}
            </div>
          )}
          <div className="ml-auto flex min-w-0 items-center gap-1.5 text-sm">
            {actions}
            <span className="truncate pl-1.5 text-shell-muted max-md:hidden">{email}</span>
            <form action={signOut}>
              <button type="submit" className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-shell-muted transition-colors hover:bg-current/10 hover:text-shell-foreground">
                <LogOutIcon className="size-4" aria-hidden />
                <span className="max-sm:sr-only">Keluar</span>
              </button>
            </form>
          </div>
        </div>
      </header>
      <div className="flex flex-1 flex-col lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
        {hasNav && (
          <div className="lg:border-r lg:bg-canvas">
            <div className="lg:sticky lg:top-16 lg:max-h-[calc(100dvh-4rem)] lg:overflow-y-auto lg:px-3 lg:py-4">
            <ShellNav label={navLabel ?? (platform ? "Owner console" : "Seller")}>
              {hasGroups ? (
                <ConsoleNav groups={groups!} />
              ) : (
                <ul className="grid gap-0.5">
                  {items.map((item) => (
                    <li key={item.href}>
                      <NavLink href={item.href}>{item.label}</NavLink>
                    </li>
                  ))}
                </ul>
              )}
            </ShellNav>
            </div>
          </div>
        )}
        {/* Tables may use the width; forms and prose keep their own measure (D-55). */}
        <main id="main" tabIndex={-1} className={cn("w-full min-w-0 flex-1 px-4 py-6 outline-none sm:py-8 lg:px-8", !hasNav && "lg:col-span-2")}>
          <div className="mx-auto w-full max-w-[96rem]">{children}</div>
        </main>
      </div>
    </div>
  );
}

/** Denial/blocked panel rendered by a layout when the shell has no scope to show pages for. */
export function ShellNotice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="alert" className="mx-auto max-w-xl rounded-lg border bg-card p-6">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}
