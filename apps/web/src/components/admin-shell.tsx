import { AccountMenu, type AccountLink } from "@/components/account-menu";
import { Logo } from "@/components/brand/logo";
import { CommandPalette, CreateMenu, SearchField, SearchIconButton, type PaletteAction, type PaletteSetting } from "@/components/command-palette";
import { ConsoleNav, ShellMenuButton, ShellNav, type ConsoleNavGroup, type LiveCounts } from "@/components/console-nav";
import { MotionIcon } from "@/components/motion-icon";
import type { ReportIssueSubmit } from "@/components/report-issue";
import { RowLinks } from "@/components/row-links";
import { cn } from "cn";
import { ExternalLinkIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Shared operator shell for Seller Admin and the Affiliate portal (`tone="seller"`) and the Owner console (`tone="platform"`:
 * ink top bar instead of the brand blue and an ink location marker, so an operator always knows they act on every store). D-55, D-88, UI-7:
 * skip link → top bar (menu button below 64rem, brand, store context, "Buat", account menu) → sidebar with search,
 * navigation and the account's state (a drawer below 64rem) + main. `.admin-ui` switches the admin tokens on (globals.css); nothing outside this shell gets them.
 * `groups` are already filtered by what the viewer may open (UX-22).
 */
export function AdminShell({
  tone,
  brand,
  home,
  groups,
  live,
  navLabel,
  search,
  context,
  report,
  status,
  visit,
  account,
  children,
}: {
  tone: "seller" | "platform";
  brand: string;
  home: string;
  groups: ConsoleNavGroup[];
  navLabel: string;
  /** Keeps the counts of the menu current while the tab is visible (`ConsoleNav`). */
  live?: LiveCounts;
  /** Turns the search field, Ctrl/⌘ K and the "Buat" menu on; `href` is the console's own record search, without it only pages and actions are found. */
  search?: { placeholder: string; href?: string; actions?: PaletteAction[]; /** Single settings, found by name. */ settings?: PaletteSetting[]; /** One line at the foot of the search: keys that work elsewhere in this console. */ hint?: string; /** What to try when nothing was found. */ tip?: string };
  /** Persistent scope indicator: the store name and role with its switcher. */
  context?: ReactNode;
  /** Sends a report: turns "Lapor masalah" in the account menu on. */
  report?: ReportIssueSubmit | undefined;
  /** The state of the account (its subscription), at the foot of the sidebar. */
  status?: ReactNode;
  /** The public address of the store: "Lihat toko" under the sidebar, in the top bar on tablets, in the account menu everywhere. */
  visit?: string;
  account: { email: string; role?: string; links?: AccountLink[]; signOut: (f: FormData) => Promise<void> };
  children: ReactNode;
}) {
  const hasNav = groups.length > 0;
  return (
    <div className="admin-ui flex flex-1 flex-col" data-tone={tone}>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Lewati ke konten utama
      </a>
      <header data-shell-bar className="z-30 bg-shell text-shell-foreground lg:sticky lg:top-0 print:hidden">
        <div className="flex h-14 items-center gap-1 px-3 text-sm sm:gap-2 sm:px-4 lg:h-16 lg:gap-0 lg:pr-6 lg:pl-0">
          {hasNav && <ShellMenuButton />}
          <Link href={home} className={cn("flex min-w-0 shrink-0 items-baseline gap-1.5 rounded-sm text-lg font-bold tracking-tight max-lg:min-h-11 max-lg:items-center max-[25rem]:flex-col max-[25rem]:items-start max-[25rem]:justify-center max-[25rem]:gap-0 max-[25rem]:leading-tight lg:min-h-9 lg:w-64 lg:items-center lg:px-6", context && hasNav && "max-lg:hidden")}>
            <Logo className="h-4" />
            <span className="truncate text-sm font-medium text-shell-muted max-[25rem]:text-xs">{brand}</span>
          </Link>
          {context && <div className="flex min-w-0 items-center gap-x-2 lg:pl-8">{context}</div>}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {visit && (
              <a href={visit} target="_blank" rel="noopener" className="inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 font-medium transition-colors hover:bg-current/10 max-sm:hidden lg:hidden">
                Lihat toko
                <ExternalLinkIcon aria-hidden className="size-3.5 opacity-70" />
              </a>
            )}
            {search && hasNav && <SearchIconButton label={search.placeholder} />}
            {search?.actions && hasNav && <CreateMenu actions={search.actions} />}
            <AccountMenu {...account} report={report} keys={hasNav} />
          </div>
        </div>
      </header>
      <div className="flex flex-1 flex-col bg-canvas print:block lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
        {hasNav && (
          <div className="bg-card print:hidden">
            <div className={cn("lg:sticky lg:top-16 lg:flex lg:h-[calc(100dvh-4rem)] lg:flex-col", !search && "lg:pt-3")}>
              {search && <div className="px-3 pt-4 pb-2 max-lg:hidden"><SearchField label={search.placeholder} /></div>}
              <ShellNav label={navLabel}>
                <ConsoleNav groups={groups} live={live} status={status} />
              </ShellNav>
              {/* Outside the navigation: it leaves the console. */}
              <div className="px-3 pt-0.5 pb-3 max-lg:hidden">
                {visit && (
                  <a href={visit} target="_blank" rel="noopener" className="micon-host flex min-h-8 items-center gap-2.5 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground">
                    <MotionIcon name="store" className="size-[1.125rem] shrink-0 text-muted-foreground" />
                    Lihat toko
                    <ExternalLinkIcon aria-hidden className="ml-auto size-3.5 text-muted-foreground" />
                  </a>
                )}
              </div>
            </div>
          </div>
        )}
        {/* The tinted page with white panels on it, one level deep (D-92). Tables may use the width; forms and prose keep their own measure (D-55). */}
        <main id="main" tabIndex={-1} className={cn("w-full min-w-0 flex-1 px-4 pt-6 pb-16 outline-none print:p-0 sm:px-6 lg:px-8", !hasNav && "lg:col-span-2")}>
          <div className="mx-auto w-full max-w-[90rem]">{children}</div>
        </main>
      </div>
      <RowLinks />
      {search && hasNav && <CommandPalette groups={groups} actions={search.actions} settings={search.settings} recentKey={`${home}-${live?.store ?? 0}`} searchHref={search.href} placeholder={search.placeholder} hint={search.hint} tip={search.tip} />}
    </div>
  );
}

/** Denial/blocked panel rendered by a layout when the shell has no scope to show pages for. */
export function ShellNotice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="alert" className="mx-auto max-w-xl py-12 text-center">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}
