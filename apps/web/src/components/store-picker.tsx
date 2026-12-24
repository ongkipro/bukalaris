import { ListToolbar } from "@/components/list-toolbar";
import { buttonVariants } from "@/components/ui/button";
import { storeChoices, type OperatorScope, type PlatformCapability, type StoreChoice } from "@bukalaris/db";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * A store by its name, before a form about it: no id is typed. The choice is part of the address (`?toko=12`), so searching and choosing are plain GET
 * steps that work without JavaScript, and the page can be linked with the store filled in. `children` is the form, drawn once a store is chosen.
 * `keep`: what must stay in the address, such as the tab, and `panel` when the picker stands in a `SidePanel`. Never inside another form.
 */
export async function StorePicker({ op, capability, action, params, param = "toko", keep = {}, children }: { op: OperatorScope; /** The capability of the form. */ capability: PlatformCapability; /** The path of the page. */ action: string; /** The page's search parameters. */ params: Record<string, string | string[] | undefined>; param?: string; keep?: Record<string, string | undefined>; children: (store: StoreChoice) => ReactNode }) {
  const [raw, typed] = [params[param], params[`cari-${param}`]];
  const q = typeof typed === "string" ? typed : "";
  const { chosen, matches, total } = await storeChoices(op, capability, { id: typeof raw === "string" && /^[1-9]\d{0,14}$/.test(raw) ? Number(raw) : undefined, q });
  const to = (over: Record<string, string>) => {
    const query = new URLSearchParams([...Object.entries({ ...keep, ...over }).filter((e): e is [string, string] => !!e[1])]);
    return query.size ? `${action}?${query}` : action;
  };
  const about = (s: StoreChoice) => `${s.slug} · #${s.id}${s.status === "suspended" ? " · Ditangguhkan" : ""}`;
  if (chosen)
    return (
      <>
        <div className="flex items-center justify-between gap-3 text-sm" data-testid="store-chosen">
          <span className="grid min-w-0"><span className="truncate font-medium">{chosen.name}</span><span className="truncate text-xs text-muted-foreground">{about(chosen)}</span></span>
          <Link href={to({})} scroll={false} className={buttonVariants({ variant: "outline", size: "sm" })}>Ganti<span className="sr-only"> toko</span></Link>
        </div>
        {children(chosen)}
      </>
    );
  return (
    <div className="grid gap-3" data-testid="store-picker">
      <ListToolbar action={action} keep={keep} search={{ name: `cari-${param}`, value: q, label: "Cari toko", placeholder: "Nama atau alamat link toko" }} />
      {matches.length === 0 ? <p className="text-sm text-muted-foreground">{q ? "Tidak ada toko yang cocok." : "Belum ada toko."}</p> : (
        <ul className="divide-y text-sm">
          {matches.map((s) => (
            <li key={s.id}>
              <Link href={to({ [param]: String(s.id) })} scroll={false} className="grid min-h-11 content-center py-1.5 underline-offset-4 hover:underline">
                <span className="truncate font-medium">{s.name}</span>
                <span className="truncate text-xs text-muted-foreground">{about(s)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {total > matches.length && <p className="text-xs text-muted-foreground tabular-nums">{matches.length} dari {total.toLocaleString("id-ID")} toko</p>}
    </div>
  );
}
