"use client";

import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useCsrfToken } from "@/lib/auth-csrf-form";
import { cn } from "cn";
import { ChevronsUpDownIcon } from "lucide-react";
import { useTransition, type ReactNode } from "react";

export const Initial = ({ name, className }: { name: string; className: string }) => (
  <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-md text-xs font-bold uppercase", className)}>{name.trim().slice(0, 1)}</span>
);

/** The store in the top bar: initial, name and the viewer's role. On phones the role is left to screen readers and the account menu. */
export const StoreLabel = ({ name, role }: { name: string; role: string }) => (
  <>
    <Initial name={name} className="bg-shell-foreground/15 max-sm:hidden" />
    <span className="relative min-w-0 truncate">
      <span className="font-semibold">{name}</span>
      <span className="text-shell-muted max-sm:sr-only">{` · ${role}`}</span>
    </span>
  </>
);

/** The store this page belongs to, as a menu for an account that manages several. The server honours the choice only for a member of that store. */
export function StoreSwitcher({ stores, current, action, children }: { stores: { id: number; name: string }[]; current: number; action: (f: FormData) => Promise<void>; children: ReactNode }) {
  const token = useCsrfToken();
  const [pending, start] = useTransition();
  const pick = (id: number) => {
    if (id === current) return;
    const f = new FormData();
    if (token) f.set("_csrf", token);
    f.set("storeId", String(id));
    f.set("from", window.location.pathname);
    start(() => action(f));
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-busy={pending || undefined} disabled={pending} className="inline-flex h-10 min-w-0 items-center gap-2 rounded-md px-2 max-sm:h-11 transition-colors hover:bg-current/10 aria-expanded:bg-current/10 disabled:opacity-60 lg:-ml-2">
        {children}
        <ChevronsUpDownIcon aria-hidden className="size-4 shrink-0 opacity-70" />
        <span className="sr-only">Ganti toko</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Toko kamu</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={current}>
            {stores.map((s) => (
              <DropdownMenuRadioItem key={s.id} value={s.id} closeOnClick onClick={() => pick(s.id)}>
                <Initial name={s.name} className="bg-accent text-accent-foreground" />
                <span className="truncate">{s.name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
