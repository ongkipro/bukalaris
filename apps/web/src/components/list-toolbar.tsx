"use client";

import { DropdownMenu, DropdownMenuContent, DropdownMenuLinkItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { angka } from "@/lib/format";
import { cn } from "cn";
import { CheckIcon, ChevronDownIcon, ListFilterIcon, LoaderCircleIcon, SearchIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";

export type ListFilter = { name: string; label: string; icon: ReactNode; value: string; options: readonly { value: string; label: string; /** Only a number the page has already read. */ count?: number }[] };

/**
 * One toolbar above a list (D-88): a search that filters while you type, and filters as menus that print what they hold, each with its own X. Everything
 * lives in the address, so a filtered list can be linked and survives a reload. `keep` holds the parameters of the current view (the tab). On phones it is
 * one line: the search and "Filter (2)", which opens the filters and `children` (sorting, view) in a sheet, with what is chosen as chips below it; `found` names what its button will show.
 * Without JavaScript the search and the filters are two GET forms.
 * `refuse`: text that must never enter the address (a contact). `pattern` is a regex source for the whole text, `title` the browser's own message when
 * such a form is submitted, `hint` what stands under the search meanwhile (`shown`: the server refused the text already).
 */
export function ListToolbar({ action, search, keep = {}, filters: given = [], found, children }: { action: string; search?: { name?: string; value: string; label: string; placeholder: string; /** For a search that takes a pasted list; 100 otherwise. */ maxLength?: number; refuse?: { pattern: string; title: string; hint: ReactNode; shown?: boolean } }; keep?: Record<string, string | undefined>; filters?: readonly ListFilter[]; /** The rows of the list now; leave it out when the page knows no total. */ found?: { count: number; noun: string }; children?: ReactNode }) {
  const router = useRouter();
  const [searching, start] = useTransition();
  const [open, setOpen] = useState(false);
  // What was just chosen in the sheet stands at once, so a second choice made before the list has answered keeps the first.
  const [picked, pick] = useOptimistic<Record<string, string>, Record<string, string>>({}, (now, change) => ({ ...now, ...change }));
  const filters = given.map((f) => ({ ...f, value: picked[f.name] ?? f.value }));
  const id = useId();
  const field = search?.name ?? "q";
  const [text, setText] = useState(search?.value ?? "");
  const [sent, setSent] = useState(search?.value ?? "");
  // The address changed from outside (the back button, "Hapus pencarian" under an empty list): the field follows, unless something newer is being typed.
  const [seen, setSeen] = useState(sent);
  const now = search?.value ?? "";
  if (now !== seen && !searching) {
    setSeen(now);
    if (now !== sent) {
      setSent(now);
      if (text.trim() === sent) setText(now);
    }
  }
  const filterButton = useRef<HTMLButtonElement>(null);
  const kept = Object.entries(keep).filter((e): e is [string, string] => !!e[1]);
  const chosen = filters.filter((f) => f.value);
  /** The list with some parameters changed; paging always starts again. */
  const to = (over: Record<string, string>) => {
    const params = new URLSearchParams(kept);
    for (const f of chosen) params.set(f.name, f.value);
    if (sent) params.set(field, sent);
    for (const [k, v] of Object.entries(over)) {
      if (v) params.set(k, v);
      else params.delete(k);
    }
    const query = params.toString();
    return query ? `${action}?${query}` : action;
  };
  const max = search?.maxLength ?? 100;
  const refuse = search?.refuse;
  const refused = (value: string) => !!refuse && new RegExp(`^(?:${refuse.pattern})$`).test(value);
  const go = (value: string) => {
    if (refused(value)) return;
    setSent(value);
    start(() => router.replace(to({ [field]: value }), { scroll: false }));
  };
  const goLatest = useRef(go);
  useEffect(() => { goLatest.current = go; });
  useEffect(() => {
    const value = text.trim();
    if (value === sent) return;
    const timer = setTimeout(() => goLatest.current(value), 300);
    // A row opened right after typing: the search still waiting must not take the reader back to the list.
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (a && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && a.target !== "_blank" && a.pathname !== location.pathname) clearTimeout(timer);
    };
    document.addEventListener("click", onClick, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", onClick, true);
    };
  }, [text, sent]);
  const clear = () => { setText(""); go(""); };
  const withoutFilters = to(Object.fromEntries(chosen.map((f) => [f.name, ""])));
  const hiddenInputs = (fields: readonly (readonly [string, string])[]) => fields.map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  const select = (f: ListFilter, props: React.ComponentProps<typeof NativeSelect>) => (
    <NativeSelect name={f.name} {...props}>
      <option value="">Semua</option>
      {f.options.filter((o) => o.value).map((o) => <option key={o.value} value={o.value}>{o.label}{o.count !== undefined && ` (${angka(o.count)})`}</option>)}
    </NativeSelect>
  );

  return (
    <div className="flex flex-wrap items-center gap-2" data-list-toolbar>
      {search && (
        <form
          action={action}
          role="search"
          className="min-w-0 flex-[1_1_11rem] sm:max-w-80"
          onSubmit={(e) => {
            e.preventDefault();
            go(text.trim());
          }}
        >
          {hiddenInputs([...kept, ...chosen.map((f) => [f.name, f.value] as const)])}
          <div className="relative">
            {searching ? <LoaderCircleIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground motion-safe:animate-spin" /> : <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />}
            <Input name={field} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && text) { e.preventDefault(); clear(); } }} aria-label={search.label} placeholder={search.placeholder} maxLength={max} onPaste={(e) => {
              // A browser joins pasted lines into one word; here every line stays a part of its own.
              const lines = e.clipboardData.getData("text").trim();
              if (!lines.includes("\n")) return;
              e.preventDefault();
              const { selectionStart, selectionEnd } = e.currentTarget;
              setText((text.slice(0, selectionStart ?? text.length) + lines.replace(/\s*\n\s*/g, ", ") + text.slice(selectionEnd ?? text.length)).slice(0, max));
            }} enterKeyHint="search" autoComplete="off" {...(refuse && { pattern: `(?!(?:${refuse.pattern})$).*`, title: refuse.title })} className="border-(--button-border) pr-9 pl-8.5 text-ellipsis max-sm:pr-11" />
            {text && (
              <button type="button" onClick={clear} className="absolute top-1/2 right-1.5 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground max-sm:right-0 max-sm:size-11">
                <XIcon aria-hidden className="size-4" />
                <span className="sr-only">Hapus pencarian</span>
              </button>
            )}
          </div>
          {/* Not a <noscript>: a side panel repeats its content in one, and a browser cannot nest them. */}
          <button className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-2 hidden noscript:inline-flex")}>Cari</button>
        </form>
      )}
      {refuse && <div role="status" className="order-last w-full text-sm empty:-mt-2 sm:order-none">{(refuse.shown || refused(text.trim())) && refuse.hint}</div>}
      {filters.length > 0 && (
        <>
          <Button ref={filterButton} variant="outline" aria-haspopup="dialog" onClick={() => setOpen(true)} className={cn("shrink-0 sm:hidden noscript:hidden", chosen.length > 0 && "border-primary/40 bg-accent text-accent-foreground hover:bg-accent")}>
            <ListFilterIcon data-icon="inline-start" aria-hidden />Filter{chosen.length > 0 && ` (${chosen.length})`}
          </Button>
          {chosen.length > 0 && (
            <div data-testid="filter-chips" className="order-last -m-1 flex w-[calc(100%+0.5rem)] gap-2 overflow-x-auto p-1 [scrollbar-width:none] sm:hidden">
              {chosen.map((f) => (
                <Link key={f.name} href={to({ [f.name]: "" })} scroll={false} replace onClick={() => filterButton.current?.focus() /* this chip goes away */} aria-label={`Hapus filter ${f.label}`} className={buttonVariants({ variant: "outline", className: "max-w-60 border-primary/40 bg-accent text-accent-foreground" })}>
                  <span className="truncate">{f.label}: {f.options.find((o) => o.value === f.value)?.label ?? f.value}</span>
                  <XIcon data-icon="inline-end" aria-hidden />
                </Link>
              ))}
              {chosen.length > 1 && <Link href={withoutFilters} scroll={false} replace className={buttonVariants({ variant: "ghost", className: "shrink-0" })}>Hapus filter</Link>}
            </div>
          )}
          <div className="contents max-sm:hidden noscript:hidden">
            {filters.map((f) => {
              const current = f.options.find((o) => o.value === f.value && o.value);
              return (
                <div key={f.name} className="flex max-w-full">
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="outline" aria-label={current ? `${f.label}: ${current.label}` : f.label} className={cn("min-w-0 shrink", current && "rounded-r-none border-r-0 border-primary/40 bg-accent text-accent-foreground hover:bg-accent")} />}>
                      <span aria-hidden className="[&_svg]:size-4">{f.icon}</span>
                      <span className="truncate">{current ? `${f.label}: ${current.label}` : f.label}</span>
                      {!current && <ChevronDownIcon data-icon="inline-end" aria-hidden className="opacity-60" />}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="max-w-72">
                      {[{ value: "", label: "Semua", count: undefined }, ...f.options.filter((o) => o.value)].map((o) => (
                        <DropdownMenuLinkItem key={o.value} render={<Link href={to({ [f.name]: o.value })} scroll={false} />} aria-current={o.value === f.value ? "true" : undefined}>
                          <span className="min-w-0 flex-1 truncate">{o.label}</span>
                          {o.count !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{angka(o.count)}</span>}
                          {o.value === f.value && <CheckIcon aria-hidden />}
                        </DropdownMenuLinkItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  {current && (
                    <Link href={to({ [f.name]: "" })} scroll={false} onClick={(e) => (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus() /* this button goes away */} aria-label={`Hapus filter ${f.label}`} className={buttonVariants({ variant: "outline", size: "icon", className: "w-8 shrink-0 rounded-l-none border-l-0 border-primary/40 bg-accent text-accent-foreground hover:bg-accent hover:text-foreground" })}>
                      <XIcon aria-hidden />
                    </Link>
                  )}
                </div>
              );
            })}
            {chosen.length > 1 && <Link href={withoutFilters} scroll={false} className={buttonVariants({ variant: "ghost" })}>Hapus filter</Link>}
          </div>
          <noscript>
            <form action={action} className="flex w-full flex-wrap items-end gap-2">
              {hiddenInputs([...kept, ...(sent ? [[field, sent] as const] : [])])}
              {filters.map((f) => <div key={f.name} className="grid gap-1"><Label htmlFor={`${id}${f.name}`}>{f.label}</Label>{select(f, { id: `${id}${f.name}`, defaultValue: f.value })}</div>)}
              <button className={buttonVariants({ variant: "outline" })}>Terapkan</button>
            </form>
          </noscript>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetContent side="bottom" showCloseButton={false} className="max-h-[85dvh] gap-0 rounded-t-xl pb-[env(safe-area-inset-bottom)]">
              <header className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
                <SheetTitle className="text-lg font-semibold">Filter</SheetTitle>
                <SheetClose render={<Button variant="ghost" size="icon" className="-mr-2 max-sm:size-11" />}><XIcon aria-hidden /><span className="sr-only">Tutup</span></SheetClose>
              </header>
              <div className="grid min-h-0 content-start gap-4 overflow-y-auto px-5 py-2">
                {filters.map((f) => (
                  <div key={f.name} className="grid gap-2">
                    <Label htmlFor={`${id}${f.name}`}>{f.label}</Label>
                    <div className="flex items-center gap-1">
                      <div className="min-w-0 flex-1">{select(f, { id: `${id}${f.name}`, value: f.value, onChange: (e) => { const change = { [f.name]: e.target.value }; start(() => { pick(change); router.replace(to(change), { scroll: false }); }); } })}</div>
                      {f.value && <Link href={to({ [f.name]: "" })} scroll={false} replace aria-label={`Hapus filter ${f.label}`} className={buttonVariants({ variant: "ghost", size: "icon", className: "size-11 shrink-0" })}><XIcon aria-hidden /></Link>}
                    </div>
                  </div>
                ))}
                {/* Sorting and the view are links: one choice, and the list is there. The fields above stay open for a second one. */}
                {children && <div className="flex flex-wrap items-center gap-2 border-t pt-3" onClick={(e) => { if ((e.target as Element).closest("a[href]")) setOpen(false); }}>{children}</div>}
              </div>
              <div className="flex items-center gap-2 px-5 pt-3 pb-4">
                <SheetClose render={<Button className="flex-1" aria-busy={searching || undefined} />}>{found ? `Tampilkan ${angka(found.count)} ${found.noun}` : "Tampilkan hasil"}</SheetClose>
                {chosen.length > 0 && <Link href={withoutFilters} scroll={false} replace className={buttonVariants({ variant: "ghost" })}>Hapus filter</Link>}
              </div>
            </SheetContent>
          </Sheet>
        </>
      )}
      {children && <div className={cn("flex min-w-0 items-center gap-2 not-first:ml-auto sm:flex-wrap", filters.length > 0 && "max-sm:hidden noscript:flex!")}>{children}</div>}
    </div>
  );
}
