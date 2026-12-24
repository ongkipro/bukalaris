"use client";

import { EmptyState } from "@/components/empty-state";
import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { RowMenu } from "@/components/row-menu";
import { SaveBar } from "@/components/save-bar";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { CsrfField } from "@/lib/auth-csrf-form";
import type { MenuId, MenuItem, MenuTarget } from "@bukalaris/db";
import { ArrowDownIcon, ArrowUpIcon, CornerDownRightIcon, CornerLeftUpIcon, PencilIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { cn } from "cn";
import { useActionState, useRef, useState } from "react";

type Option = { id: number; title: string; live: boolean };
export type Targets = { collection: Option[]; page: Option[]; landing: Option[]; promo: boolean };
type Item = Pick<MenuItem, "label" | "target" | "targetId" | "url" | "title" | "live"> & { key: string; children: Item[] };
/** Where the panel writes: a new item (at the end of the menu or under `parent`), or the item `key`. */
type Editing = { key?: string; parent?: string };

const KIND: Record<MenuTarget, string> = { home: "Beranda toko", products: "Semua produk", promo: "Halaman promo", collection: "Koleksi", page: "Halaman", landing: "Landing page", url: "Alamat web" };
const GROUPS = [["collection", "Koleksi"], ["page", "Halaman"], ["landing", "Landing page"]] as const;

const keyed = (items: readonly MenuItem[], under = ""): Item[] => items.map((i, n) => ({ ...i, key: `${under}${n}`, children: keyed(i.children, `${under}${n}.`) }));
const swap = (list: Item[], key: string, by: -1 | 1): Item[] => {
  const from = list.findIndex((i) => i.key === key);
  if (from < 0) return list.map((i) => ({ ...i, children: swap(i.children, key, by) }));
  if (!list[from + by]) return list;
  const next = [...list];
  [next[from], next[from + by]] = [next[from + by]!, next[from]!];
  return next;
};
const without = (list: Item[], key: string): Item[] => list.filter((i) => i.key !== key).map((i) => ({ ...i, children: without(i.children, key) }));
const all = (list: Item[]): Item[] => list.flatMap((i) => [i, ...i.children]);
type Sent = Pick<Item, "label" | "target" | "targetId" | "url"> & { children?: Sent[] };
const sent = (list: Item[], sub = false): Sent[] => list.map(({ label, target, targetId, url, children }) => ({ label, target, targetId, url, ...(!sub && { children: sent(children, true) }) }));

/** One menu, changed on the page and saved as a whole: a menu over its limit can be brought under it in several steps. The service checks everything again. */
export function MenuEditor({ menu, title, initial, targets, limits, write, save }: { menu: MenuId; title: string; initial: MenuItem[]; targets: Targets; limits: { items: number; children: number; label: number }; write: boolean; save: (prev: { error?: string }, f: FormData) => Promise<{ error?: string }> }) {
  const [items, setItems] = useState(() => keyed(initial));
  const [changed, setChanged] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [said, setSaid] = useState("");
  const [state, action] = useActionState(save, {});
  const field = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  const [dragged, setDragged] = useState<{ key: string; list: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const change = (next: Item[], message: string) => {
    setItems(next);
    setChanged(true);
    setSaid(message);
    if (!field.current) return;
    field.current.value = JSON.stringify(sent(next));
    field.current.dispatchEvent(new Event("input", { bubbles: true })); // the save bar listens to it
  };
  const move = (item: Item, siblings: Item[], by: -1 | 1) => {
    const to = siblings.indexOf(item) + by;
    if (siblings[to]) change(swap(items, item.key, by), `${item.label} sekarang urutan ${to + 1} dari ${siblings.length}.`);
  };
  /** Dropped on another item of the same list, it takes that item's place; the arrows do the same step by step. */
  const drop = (to: Item, siblings: Item[]) => {
    const from = siblings.findIndex((i) => i.key === dragged?.key), at = siblings.indexOf(to);
    if (from < 0 || from === at) return;
    const next = siblings.filter((_, i) => i !== from);
    next.splice(at, 0, siblings[from]!);
    change(siblings === items ? next : items.map((i) => (i.children === siblings ? { ...i, children: next } : i)), `${siblings[from]!.label} sekarang urutan ${at + 1} dari ${siblings.length}.`);
  };
  const put = (value: Omit<Item, "key" | "children">) => {
    const { key, parent } = editing!;
    const set = (list: Item[]): Item[] => list.map((i) => (i.key === key ? { ...i, ...value } : { ...i, children: set(i.children) }));
    const added: Item = { ...value, key: crypto.randomUUID(), children: [] };
    change(key ? set(items) : parent ? items.map((i) => (i.key === parent ? { ...i, children: [...i.children, added] } : i)) : [...items, added], `${value.label} ${key ? "diubah" : "ditambahkan"}.`);
    setEditing(null);
  };

  const row = (item: Item, siblings: Item[], parent?: Item) => {
    const at = siblings.indexOf(item);
    const above = !parent && menu === "header" && item.children.length === 0 ? siblings[at - 1] : undefined;
    return (
      <div
        className={cn("flex items-center gap-1 rounded-lg py-2", parent && "pl-6 sm:pl-8", write && "md:cursor-grab", dragged?.key === item.key && "opacity-50", over === item.key && "bg-accent")}
        data-testid="menu-item"
        draggable={write}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", item.label);
          setDragged({ key: item.key, list: parent?.key ?? "" });
        }}
        onDragOver={(e) => {
          if (!dragged || dragged.list !== (parent?.key ?? "") || dragged.key === item.key) return;
          e.preventDefault();
          setOver(item.key);
        }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((key) => (key === item.key ? null : key)); }}
        onDrop={(e) => {
          if (over !== item.key) return;
          e.preventDefault();
          drop(item, siblings);
        }}
        onDragEnd={() => { setDragged(null); setOver(null); }}
      >
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 font-medium break-words">{item.label}</span>
            {!item.live && <StatusBadge label="Tidak tampil" tone="warning" />}
          </span>
          <span className="text-xs break-words text-muted-foreground [overflow-wrap:anywhere]">
            {KIND[item.target]}{item.target === "url" ? ` · ${item.url}` : item.title && item.title !== item.label ? ` · ${item.title}` : ""}
            {!item.live && (item.target === "promo" ? " · halaman promo belum aktif" : " · tujuannya belum terbit")}
          </span>
        </div>
        {write && (
          <span className="flex shrink-0 items-center">
            {([[-1, "Naikkan", ArrowUpIcon], [1, "Turunkan", ArrowDownIcon]] as const).map(([by, verb, Icon]) => (
              // aria-disabled, not disabled: the button keeps the focus when its item reaches the end of the list.
              <Button key={by} variant="ghost" size="icon" aria-label={`${verb} ${item.label}`} aria-disabled={!siblings[at + by] || undefined} onClick={() => move(item, siblings, by)} className="text-muted-foreground aria-disabled:opacity-35 max-md:size-11">
                <Icon aria-hidden />
              </Button>
            ))}
            <RowMenu
              label={`Aksi lain untuk ${item.label}`}
              items={[
                { label: "Ubah", icon: <PencilIcon />, action: async () => setEditing({ key: item.key }) },
                menu === "header" && !parent && item.children.length < limits.children && { label: "Tambah submenu", icon: <PlusIcon />, action: async () => setEditing({ parent: item.key }) },
                above && above.children.length < limits.children && { label: `Jadikan submenu ${above.label}`, icon: <CornerDownRightIcon />, action: async () => change(without(items, item.key).map((i) => (i.key === above.key ? { ...i, children: [...i.children, item] } : i)), `${item.label} menjadi submenu ${above.label}.`) },
                parent && { label: "Jadikan item utama", icon: <CornerLeftUpIcon />, action: async () => change(without(items, item.key).flatMap((i) => (i.key === parent.key ? [i, item] : [i])), `${item.label} menjadi item utama.`) },
                { label: item.children.length ? "Hapus beserta submenu" : "Hapus", icon: <Trash2Icon />, danger: true, separated: true, action: async () => change(without(items, item.key), `${item.label} dihapus.`) },
              ]}
            />
          </span>
        )}
      </div>
    );
  };

  const current = editing?.key ? all(items).find((i) => i.key === editing.key) : undefined;
  const parent = editing?.parent ? items.find((i) => i.key === editing.parent) : undefined;
  return (
    <div className="grid gap-3 text-sm">
      {items.length === 0 ? (
        <EmptyState title="Menu ini kosong" />
      ) : (
        <ol className="divide-y" aria-label={title}>
          {items.map((item) => (
            <li key={item.key}>
              {row(item, items)}
              {item.children.length > 0 && <ol aria-label={`Submenu ${item.label}`}>{item.children.map((c) => <li key={c.key}>{row(c, item.children, item)}</li>)}</ol>}
            </li>
          ))}
        </ol>
      )}
      <p className="sr-only" aria-live="polite">{said}</p>
      {state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
      {items.length > limits.items && <p className="text-muted-foreground">Maksimal {limits.items} item utama; sekarang ada {items.length}.</p>}
      {write && (
        <form
          action={action}
          onSubmit={() => { sending.current = true; }}
          onReset={() => {
            if (sending.current) {
              // React empties a form after its action. A refused menu stays on the page, and so does its field.
              sending.current = false;
              setTimeout(() => change(items, ""));
            } else if (changed) {
              setItems(keyed(initial));
              setChanged(false);
              setSaid("Perubahan dibatalkan.");
            }
          }}
          className="flex flex-col gap-3"
        >
          <CsrfField />
          <input ref={field} type="text" hidden readOnly name="items" defaultValue={JSON.stringify(sent(keyed(initial)))} />
          <Button variant="outline" onClick={() => setEditing({})} disabled={items.length >= limits.items} className="self-start max-md:h-11"><PlusIcon data-icon="inline-start" aria-hidden />Tambah item</Button>
          {/* Two menus stand on this page; only one with changes has something to save. */}
          <div className={changed ? "contents" : "hidden"}><SaveBar>Simpan {title.toLowerCase()}</SaveBar></div>
        </form>
      )}
      <Sheet open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <SheetContent showCloseButton={false} className="w-full gap-0 sm:max-w-md">
          <header className="flex items-start gap-3 border-b px-5 py-4">
            <SheetTitle className="min-w-0 flex-1 text-lg font-semibold break-words">{current ? `Ubah ${current.label}` : parent ? `Tambah submenu ${parent.label}` : `Tambah ke ${title.toLowerCase()}`}</SheetTitle>
            <SheetClose render={<Button variant="ghost" size="icon" className="-mr-2 shrink-0 max-sm:size-11" />}><XIcon aria-hidden /><span className="sr-only">Tutup</span></SheetClose>
          </header>
          {editing && <ItemForm item={current} targets={targets} labelMax={limits.label} onDone={put} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function ItemForm({ item, targets, labelMax, onDone }: { item?: Item | undefined; targets: Targets; labelMax: number; onDone: (value: Omit<Item, "key" | "children">) => void }) {
  const [to, setTo] = useState(item ? (item.targetId ? `${item.target}:${item.targetId}` : item.target) : "");
  const [label, setLabel] = useState(item?.label ?? "");
  const [typed, setTyped] = useState(!!item);
  const [target, id] = to.split(":") as [MenuTarget | "", string?];
  const chosen = target === "collection" || target === "page" || target === "landing" ? targets[target].find((o) => o.id === Number(id)) : undefined;
  return (
    <form
      className={panelFormClass}
      onSubmit={(e) => {
        e.preventDefault();
        if (!target || !label.trim()) return;
        const url = target === "url" ? String(new FormData(e.currentTarget).get("url") ?? "").trim() : null;
        onDone({ label: label.trim(), target, targetId: chosen?.id ?? null, url, title: chosen?.title ?? null, live: chosen ? chosen.live : target !== "promo" || targets.promo });
      }}
    >
      <PanelBody>
        <div className="grid gap-2">
          <Label htmlFor="menu-target">Tujuan</Label>
          <NativeSelect
            id="menu-target"
            required
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              // The name follows the target until the seller types one.
              if (!typed) setLabel(e.target.value === "url" ? "" : (e.target.selectedOptions[0]?.dataset.name ?? "").slice(0, labelMax).trim());
            }}
          >
            <option value="" disabled>Pilih tujuan</option>
            <option value="home" data-name="Beranda">{KIND.home}</option>
            <option value="products" data-name="Semua produk">{KIND.products}</option>
            <option value="promo" data-name="Promo">{KIND.promo}{!targets.promo && " (belum aktif)"}</option>
            {GROUPS.map(([kind, name]) => targets[kind].length > 0 && (
              <optgroup key={kind} label={name}>
                {targets[kind].map((o) => <option key={o.id} value={`${kind}:${o.id}`} data-name={o.title}>{o.title}{!o.live && " (belum terbit)"}</option>)}
              </optgroup>
            ))}
            <option value="url">{KIND.url}</option>
          </NativeSelect>
        </div>
        {target === "url" && (
          <div className="grid gap-2">
            <Label htmlFor="menu-url">Alamat web</Label>
            <Input id="menu-url" name="url" type="url" required maxLength={2000} pattern="https://.+" title="Diawali https://" placeholder="https://contoh.com" defaultValue={item?.url ?? ""} />
          </div>
        )}
        <div className="grid gap-2">
          <Label htmlFor="menu-label">Nama di menu</Label>
          <Input id="menu-label" required maxLength={labelMax} value={label} onChange={(e) => { setLabel(e.target.value); setTyped(true); }} />
        </div>
      </PanelBody>
      <PanelFooter>
        <Button type="submit" className="max-sm:h-11">{item ? "Terapkan" : "Tambahkan"}</Button>
        <span className="text-xs text-muted-foreground">Tampil di toko setelah menu disimpan.</span>
      </PanelFooter>
    </form>
  );
}
