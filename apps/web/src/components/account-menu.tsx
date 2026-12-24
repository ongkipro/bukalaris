"use client";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLinkItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ReportIssue, type ReportIssueSubmit } from "@/components/report-issue";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { BugIcon, ChevronDownIcon, KeyboardIcon, LogOutIcon } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { forgetRecent } from "./command-palette";

export type AccountLink = { href: string; label: string; icon: ReactNode; note?: string };

/** The keys that work in every console (ADMIN-UI section 8). */
const KEYS: readonly (readonly [keys: string, effect: string])[] = [
  ["Ctrl K atau ⌘ K", "Cari halaman, data atau setelan"],
  ["↑ ↓", "Pindah baris di daftar"],
  ["Enter", "Buka baris"],
  ["J K", "Pindah baris, saat fokus ada di daftar"],
  ["X", "Centang baris, saat fokus ada di daftar"],
  ["← →", "Pindah tab, atau hari di grafik"],
  ["Esc", "Tutup atau kosongkan yang terdekat"],
];

/** Who is signed in, their account pages, the keys, "Lapor masalah" and the way out. Without JavaScript the plain "Keluar" button stands in for the menu. */
export function AccountMenu({ email, role, links = [], signOut, keys = false, report }: { email: string; role?: string; links?: AccountLink[]; signOut: (f: FormData) => Promise<void>; keys?: boolean; report?: ReportIssueSubmit | undefined }) {
  const form = useRef<HTMLFormElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const openReport = useRef<(() => void) | null>(null);
  // A dialog opens once the menu has closed and given the focus back, so the focus returns to this button and not to a row that is gone.
  const next = useRef<(() => void) | null>(null);
  const [help, setHelp] = useState(false);
  return (
    <>
      <form ref={form} action={signOut} className="contents">
        <noscript>
          <button type="submit" className="h-8 rounded-md px-2 text-sm underline underline-offset-4">Keluar</button>
        </noscript>
      </form>
      <DropdownMenu onOpenChangeComplete={(open) => { if (open) return; next.current?.(); next.current = null; }}>
        <DropdownMenuTrigger ref={trigger} aria-label="Akun saya" className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full p-1 pr-1.5 max-sm:size-11 max-sm:justify-center max-sm:p-0 transition-colors hover:bg-current/10 aria-expanded:bg-current/10">
          <span aria-hidden className="grid size-8 place-items-center rounded-full bg-nav-current text-xs font-semibold text-nav-current-foreground uppercase">{email.slice(0, 1)}</span>
          <ChevronDownIcon aria-hidden className="size-4 opacity-70 max-sm:hidden" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <div className="grid gap-0.5 px-2 py-1.5">
            <span className="truncate text-sm font-medium" title={email}>{email}</span>
            {role && <span className="text-xs text-muted-foreground">{role}</span>}
          </div>
          <DropdownMenuSeparator />
          {links.map((l) => (
            <DropdownMenuLinkItem key={l.href} render={<Link href={l.href} />}>
              {l.icon}
              <span className="min-w-0 flex-1 truncate">{l.label}</span>
              {l.note && <span className="text-xs text-muted-foreground">{l.note}</span>}
            </DropdownMenuLinkItem>
          ))}
          {keys && <DropdownMenuItem onClick={() => { next.current = () => setHelp(true); }}><KeyboardIcon />Pintasan</DropdownMenuItem>}
          {report && <DropdownMenuItem data-control-id="shell.report-issue" onClick={() => { next.current = () => openReport.current?.(); }}><BugIcon />Lapor masalah</DropdownMenuItem>}
          {(links.length > 0 || keys || report) && <DropdownMenuSeparator />}
          <DropdownMenuItem onClick={() => { forgetRecent(); form.current?.requestSubmit(); }}>
            <LogOutIcon />
            Keluar
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {report && <ReportIssue surface="owner" submit={report} ref={openReport} back={trigger} />}
      {keys && (
        <Dialog open={help} onOpenChange={setHelp}>
          <DialogContent finalFocus={trigger}>
            <DialogTitle className="text-base font-semibold">Pintasan</DialogTitle>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2.5">
              {KEYS.map(([key, effect]) => (
                <div key={key} className="contents">
                  <dt className="font-medium whitespace-nowrap">{key}</dt>
                  <dd className="text-muted-foreground">{effect}</dd>
                </div>
              ))}
            </dl>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
