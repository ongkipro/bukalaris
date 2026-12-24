"use client";

import type { ConsoleNavGroup } from "@/components/console-nav";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuLinkItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MotionIcon } from "@/components/motion-icon";
import { Autocomplete } from "@base-ui/react/autocomplete";
import { Dialog } from "@base-ui/react/dialog";
import { cn } from "cn";
import { CornerDownLeftIcon, FlagIcon, FolderOpenIcon, HistoryIcon, PackageIcon, ReceiptTextIcon, SearchIcon, Settings2Icon, ShoppingBagIcon, StoreIcon, UsersIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

/** `create` is the short name under "Buat"; an action without one is offered by the search only. */
export type PaletteAction = { href: string; label: string; icon?: ReactNode; create?: string };
/** One setting, found by its name, its page (`note`) or other words for it. */
export type PaletteSetting = { href: string; label: string; note: string; words?: string | undefined };
/** One found record, from the page's own search route: never more than a list page already shows. */
export type PaletteHit = { kind: "order" | "customer" | "product" | "case" | "invoice" | "issue" | "store"; href: string; label: string; note?: string; amount?: string };
type Entry = { value: string; href: string; label: string; note?: string; amount?: string; icon?: ReactNode };
type EntryGroup = { value: string; items: Entry[] };

const HIT: Record<PaletteHit["kind"], { title: string; icon: ReactNode }> = { order: { title: "Pesanan", icon: <ShoppingBagIcon /> }, customer: { title: "Pelanggan", icon: <UsersIcon /> }, product: { title: "Produk", icon: <PackageIcon /> }, case: { title: "Kasus", icon: <FolderOpenIcon /> }, invoice: { title: "Tagihan", icon: <ReceiptTextIcon /> }, issue: { title: "Laporan masalah", icon: <FlagIcon /> }, store: { title: "Toko", icon: <StoreIcon /> } };
const MIN_QUERY = 2;

/** Records by address; the number is all that is kept of them. */
const RECORD: readonly (readonly [address: RegExp, kind: string])[] = [
  [/^\/seller\/orders\/(\d+)$/, "Pesanan"], [/^\/seller\/products\/(\d+)$/, "Produk"], [/^\/seller\/customers\/(\d+)$/, "Pelanggan"], [/^\/seller\/collections\/(\d+)$/, "Koleksi"], [/^\/seller\/affiliates\/(\d+)$/, "Afiliator"],
  [/^\/admin\/stores\/(\d+)$/, "Toko"], [/^\/admin\/cases\/(\d+)$/, "Kasus"], [/^\/admin\/affiliates\/(\d+)$/, "Akun afiliator"], [/^\/admin\/issues\/(\d+)$/, "Laporan masalah"],
];
type Recent = { kind: string; number: string; href: string };
const RECENT = "bl-recent-";
const RECENT_MAX = 5;
/** "Terakhir dibuka" of this tab: kind, number and address only, never a name or a phone number (ADMIN-UI section 8). */
function readRecent(key: string): Recent[] {
  try {
    const list: unknown = JSON.parse(sessionStorage.getItem(RECENT + key) ?? "[]");
    return Array.isArray(list) ? (list as Recent[]) : [];
  } catch {
    return []; // storage switched off: the search works without it
  }
}
function remember(key: string, pathname: string) {
  const [match, kind] = RECORD.map(([address, k]) => [address.exec(pathname), k] as const).find(([m]) => m) ?? [];
  if (!match || !kind) return;
  try {
    sessionStorage.setItem(RECENT + key, JSON.stringify([{ kind, number: match[1]!, href: pathname }, ...readRecent(key).filter((r) => r.href !== pathname)].slice(0, RECENT_MAX)));
  } catch {
    // storage switched off
  }
}
/** On the way out: the next person at this tab starts without it. */
export function forgetRecent() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(RECENT)) sessionStorage.removeItem(key);
  } catch {
    // storage switched off
  }
}

/** One dialog, several openers (the sidebar field, the top-bar icon, Ctrl/⌘ K); focus returns to the opener that was used. */
const palette = Dialog.createHandle<undefined>();
const useMac = () => useSyncExternalStore(() => () => {}, () => /Mac|iPhone|iPad/i.test(navigator.userAgent), () => false);

/** Anything open over the page, the native `<dialog>` of "Lapor masalah" included: a shortcut of the page waits until it is closed. */
export const OPEN_POPUP = "dialog[open],[role=dialog],[role=alertdialog],[role=menu],[role=listbox]";
const Key = ({ children }: { children: ReactNode }) => <kbd aria-hidden className="rounded-sm bg-muted px-1.5 py-0.5 font-sans text-xs font-medium text-muted-foreground">{children}</kbd>;

/**
 * The one place to start something new: the console's own actions, already filtered by what the viewer may do. The narrowest phones keep the room for
 * the store name; the search and the home shortcuts offer the same actions there. No single letter opens it (WCAG 2.1.4).
 */
export function CreateMenu({ actions }: { actions: PaletteAction[] }) {
  const items = actions.filter((a) => a.create);
  const look = "micon-host inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md bg-shell-foreground pr-3.5 pl-2.5 text-sm font-semibold text-shell transition-colors hover:bg-shell-foreground/90 max-sm:size-11 max-sm:px-0 max-[22.5rem]:hidden";
  const [only] = items;
  if (!only) return null;
  if (items.length === 1) {
    return (
      <Link href={only.href} className={look}>
        <MotionIcon name="plus" className="size-4.5" />
        <span className="max-sm:sr-only">Buat<span className="sr-only"> {only.create!.toLowerCase()}</span></span>
      </Link>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={look}>
        <MotionIcon name="plus" className="size-4.5" />
        <span className="max-sm:sr-only">Buat</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2">Buat baru</DropdownMenuLabel>
          {items.map((a) => (
            <DropdownMenuLinkItem key={a.href} className="gap-2.5" render={<Link href={a.href} />}>
              {a.icon}
              {a.create}
            </DropdownMenuLinkItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The field at the top of the sidebar: it holds no search of its own, it opens the palette. */
export function SearchField({ label }: { label: string }) {
  const mac = useMac();
  return (
    <Dialog.Trigger handle={palette} aria-label={label} aria-keyshortcuts="Control+K Meta+K" className="flex h-9 w-full items-center gap-2 rounded-md bg-background px-2.5 text-sm text-muted-foreground ring-1 ring-(--button-border) transition-shadow hover:text-foreground hover:ring-input">
      <SearchIcon aria-hidden className="size-4 shrink-0" />
      <span className="flex-1 text-left">Cari…</span>
      <Key>{mac ? "⌘ K" : "Ctrl K"}</Key>
    </Dialog.Trigger>
  );
}

/** The same opener as an icon in the narrow top bar. */
export function SearchIconButton({ label }: { label: string }) {
  return (
    <Dialog.Trigger handle={palette} aria-label={label} className="inline-flex size-10 shrink-0 items-center justify-center rounded-md hover:bg-current/10 max-sm:size-11 lg:hidden">
      <SearchIcon aria-hidden className="size-5" />
    </Dialog.Trigger>
  );
}

const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);

/**
 * D-88: jump to any page of the menu, a frequent action, or a record found by the console's own search route (`searchHref`, tenant-scoped on the
 * server). Built on Base UI's Autocomplete inside its Dialog, so arrows, Enter, Escape and the announcements are the library's.
 */
export function CommandPalette({ groups, actions = [], settings = [], recentKey, searchHref, placeholder, hint, tip = "Coba nama halaman lain." }: { groups: ConsoleNavGroup[]; actions?: PaletteAction[]; settings?: PaletteSetting[]; /** Keeps "Terakhir dibuka" of one console and store apart from another. */ recentKey: string; searchHref?: string; placeholder: string; hint?: string; tip?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [recent, setRecent] = useState<Recent[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; hits: PaletteHit[]; failed?: boolean }>({ q: "", hits: [] });
  const [tries, setTries] = useState(0);
  const query = q.trim();
  const remote = !!searchHref && query.length >= MIN_QUERY;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      if (palette.isOpen) palette.close();
      else palette.open(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    // After the page: one that was not found is not worth coming back to.
    const timer = setTimeout(() => { if (!document.querySelector("[data-not-found]")) remember(recentKey, pathname); }, 1000);
    return () => clearTimeout(timer);
  }, [recentKey, pathname]);

  useEffect(() => {
    if (!remote) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`${searchHref}?q=${encodeURIComponent(query)}`, { signal: stop.signal, headers: { accept: "application/json" } });
        if (!res.ok) throw new Error(String(res.status));
        setFound({ q: query, hits: ((await res.json()) as { hits: PaletteHit[] }).hits });
      } catch {
        if (!stop.signal.aborted) setFound({ q: query, hits: [], failed: true }); // offline, signed out: the pages of the menu stay usable
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [query, remote, searchHref, tries]);

  const pages = useMemo<Entry[]>(() => groups.flatMap((g) => g.items.map((i) => ({ value: `page:${i.href}`, href: i.href, label: i.label, note: i.label === g.label ? undefined : g.label, icon: g.icon }))), [groups]);
  const view = useMemo<EntryGroup[]>(() => {
    const wanted = words(query);
    const matches = (e: Entry) => wanted.every((w) => `${e.label} ${e.note ?? ""}`.toLowerCase().includes(w));
    const quick = actions.map((a) => ({ value: `action:${a.href}`, ...a })).filter(matches);
    // The last answer stays while the next one is on its way, as long as the text only grew; anything else would show results of another search.
    const hits = remote && found.q && query.startsWith(found.q) ? found.hits : [];
    const records = (Object.keys(HIT) as PaletteHit["kind"][]).map((kind) => ({ value: HIT[kind].title, items: hits.filter((h) => h.kind === kind).map((h) => ({ value: `${kind}:${h.href}`, icon: HIT[kind].icon, ...h })) }));
    const seen = query ? [] : recent.filter((r) => r.href !== pathname).map((r) => ({ value: `recent:${r.href}`, href: r.href, label: `${r.kind} #${r.number}`, icon: <HistoryIcon /> }));
    // Settings appear once something is typed: the whole list would push the pages out of sight.
    const set = query ? settings.filter((s) => wanted.every((w) => `${s.label} ${s.note} ${s.words ?? ""}`.toLowerCase().includes(w))).map((s) => ({ value: `set:${s.href}`, href: s.href, label: s.label, note: s.note, icon: <Settings2Icon /> })) : [];
    return [...records, { value: "Terakhir dibuka", items: seen }, { value: "Aksi cepat", items: quick }, { value: "Halaman", items: pages.filter(matches) }, { value: "Setelan", items: set }].filter((g) => g.items.length > 0);
  }, [query, remote, found, pages, actions, settings, recent, pathname]);
  const waiting = remote && found.q !== query;
  const failed = remote && !waiting && !!found.failed;
  const total = view.reduce((n, g) => n + g.items.length, 0);

  return (
    <Dialog.Root handle={palette} onOpenChange={(open) => { if (open) setRecent(readRecent(recentKey)); }} onOpenChangeComplete={(open) => { if (!open) setQ(""); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-foreground/25 transition-opacity duration-(--motion-fast) ease-(--ease-in-view) data-ending-style:ease-(--ease-out-view) data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          initialFocus={input}
          className="fixed top-[6dvh] left-1/2 z-50 flex max-h-[88dvh] w-[calc(100vw-1.5rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-2xl ring-1 ring-foreground/10 transition-[opacity,scale] duration-(--motion-fast) ease-(--ease-in-view) data-ending-style:ease-(--ease-out-view) outline-none data-ending-style:scale-98 data-ending-style:opacity-0 data-starting-style:scale-98 data-starting-style:opacity-0 sm:top-[14dvh]"
        >
          <Dialog.Title className="sr-only">Pencarian</Dialog.Title>
          <Autocomplete.Root
            open
            inline
            mode="none"
            items={view}
            autoHighlight="always"
            keepHighlight
            value={q}
            onValueChange={(value, details) => { if (details.reason !== "item-press") setQ(value); }}
            itemToStringValue={(e: Entry) => e.label}
          >
            <div className="flex items-center gap-2.5 border-b pr-2 pl-4">
              <SearchIcon aria-hidden className={cn("size-4 shrink-0 text-muted-foreground", waiting && "motion-safe:animate-pulse")} />
              <Autocomplete.Input ref={input} aria-label={placeholder} placeholder={placeholder} enterKeyHint="go" className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none! placeholder:text-muted-foreground md:text-sm" />
              <Dialog.Close className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground max-sm:size-11">
                <XIcon aria-hidden className="size-4" />
                <span className="sr-only">Tutup pencarian</span>
              </Dialog.Close>
            </div>
            <Autocomplete.Status className="sr-only">{waiting ? "Mencari…" : query && !failed ? `${total} hasil` : ""}</Autocomplete.Status>
            {failed && (
              <div role="alert" className="flex items-center justify-between gap-3 px-4 pt-2 text-sm">
                Gagal mencari data.
                <Button variant="ghost" size="sm" className="text-primary max-sm:h-11" onClick={() => { input.current?.focus(); setFound({ q: "", hits: [] }); setTries((n) => n + 1); }}>Coba lagi</Button>
              </div>
            )}
            <Autocomplete.Empty className="empty:hidden">
              {total === 0 && !failed && (
                <span className="block px-4 py-10 text-center text-sm text-muted-foreground">
                  {waiting ? "Mencari…" : <>Tidak ada hasil untuk “{query}”.<br />{tip}</>}
                </span>
              )}
            </Autocomplete.Empty>
            <Autocomplete.List className="min-h-0 scroll-py-2 overflow-y-auto overscroll-contain p-2 outline-none! data-empty:p-0 sm:max-h-[26rem]">
              {(group: EntryGroup) => (
                <Autocomplete.Group key={group.value} items={group.items} className="not-first:mt-2">
                  <Autocomplete.GroupLabel className="px-2 py-1.5 text-xs font-medium text-muted-foreground select-none">{group.value}</Autocomplete.GroupLabel>
                  <Autocomplete.Collection>
                    {(e: Entry) => (
                      <Autocomplete.Item
                        key={e.value}
                        value={e}
                        onClick={() => {
                          palette.close();
                          router.push(e.href);
                        }}
                        className="group/hit flex min-h-10 cursor-default items-center gap-3 rounded-md px-2 py-1.5 text-sm outline-none! select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground pointer-coarse:min-h-11"
                      >
                        <span aria-hidden className="shrink-0 text-muted-foreground group-data-highlighted/hit:text-accent-foreground [&_svg]:size-4">{e.icon}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{e.label}</span>
                          {e.note && <span className="block truncate text-xs text-muted-foreground">{e.note}</span>}
                        </span>
                        {e.amount && <span className="shrink-0 text-xs font-medium tabular-nums">{e.amount}</span>}
                        <CornerDownLeftIcon aria-hidden className="size-3.5 shrink-0 opacity-0 group-data-highlighted/hit:opacity-60 max-sm:hidden" />
                      </Autocomplete.Item>
                    )}
                  </Autocomplete.Collection>
                </Autocomplete.Group>
              )}
            </Autocomplete.List>
          </Autocomplete.Root>
          {hint && <p className="border-t px-4 py-2.5 text-xs text-muted-foreground max-lg:hidden">{hint}</p>}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
