"use client";

import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { useActionState, useState } from "react";

type Row = { title: string; price: string; weightGrams: string; stock: string };
const NUMBERS = [["price", "Harga (Rp)"], ["weightGrams", "Berat (gram)"], ["stock", "Stok"]] as const;
const same = (color: string, size: string) => JSON.stringify([color.toLowerCase(), size.toLowerCase()]);
/** "Hitam, putih, hitam" gives two words; an empty list stands for "no colour" (or no size). */
const words = (text: string) => {
  const list = [...new Map(text.split(/[,\n]/).map((w) => w.trim()).filter(Boolean).map((w) => [w.toLowerCase(), w])).values()];
  return list.length ? list : [""];
};

/** Every colour in every size, with one price, weight and stock that each row may change. The service checks the rows again and saves all or none. */
export function VariantBatch({ action, existing, max, minPrice, cost: withCost = false }: { action: (prev: { error?: string }, f: FormData) => Promise<{ error?: string }>; existing: { color: string | null; size: string | null }[]; max: number; minPrice: 0 | 1; /** One cost for all of them; the owner only. */ cost?: boolean }) {
  const [state, send] = useActionState(action, {});
  const [colors, setColors] = useState("");
  const [sizes, setSizes] = useState("");
  const [all, setAll] = useState({ price: "", weightGrams: "", stock: "0" });
  const [cost, setCost] = useState("");
  const [own, setOwn] = useState<Record<string, Partial<Row>>>({}); // what was typed in a row itself
  const have = new Set(existing.map((v) => same(v.color ?? "", v.size ?? "")));
  const pairs = colors.trim() || sizes.trim() ? words(colors).flatMap((color) => words(sizes).map((size) => ({ color, size, key: same(color, size) }))).filter((p) => p.color || p.size) : [];
  const fresh = pairs.filter((p) => !have.has(p.key));
  const skipped = pairs.length - fresh.length;
  const tooMany = fresh.length > max;
  const rows = tooMany ? [] : fresh.map((p) => ({ ...p, title: [p.color, p.size].filter(Boolean).join(" / "), ...all, ...own[p.key] }));
  const input = (id: string, field: "price" | "weightGrams" | "stock", value: string, set: (v: string) => void, label?: string) => (
    <Input id={id} type="number" inputMode="numeric" required step={1} min={field === "price" ? minPrice : field === "stock" ? 0 : 1} aria-label={label} value={value} onChange={(e) => set(e.target.value)} className="tabular-nums" />
  );
  return (
    <form action={send} className={panelFormClass}>
      <CsrfField />
      <input type="hidden" name="rows" value={JSON.stringify(rows.map(({ title, color, size, price, weightGrams, stock }) => ({ title, color, size, price, weightGrams, stock })))} />
      <PanelBody>
        {state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="batch-colors">Warna</Label>
            <Input id="batch-colors" value={colors} onChange={(e) => setColors(e.target.value)} placeholder="Hitam, Putih, Merah" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="batch-sizes">Ukuran</Label>
            <Input id="batch-sizes" value={sizes} onChange={(e) => setSizes(e.target.value)} placeholder="S, M, L, XL" />
          </div>
        </div>
        <div className={`grid grid-cols-2 gap-4 ${withCost ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
          {NUMBERS.map(([field, label]) => (
            <div key={field} className="grid content-start gap-2">
              <Label htmlFor={`batch-${field}`}>{label}</Label>
              {input(`batch-${field}`, field, all[field], (v) => setAll((a) => ({ ...a, [field]: v })))}
            </div>
          ))}
          {withCost && (
            <div className="grid content-start gap-2">
              <Label htmlFor="batch-cost">Harga modal (Rp)</Label>
              <Input id="batch-cost" name="cost" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="Opsional" inputMode="numeric" autoComplete="off" maxLength={17} className="tabular-nums" />
            </div>
          )}
        </div>
        <p aria-live="polite" className={tooMany ? "text-destructive" : "text-muted-foreground"}>
          {tooMany ? `${fresh.length} varian terlalu banyak. Maksimal ${max} sekali simpan.` : pairs.length ? `${fresh.length} varian baru${skipped ? `, ${skipped} sudah ada dan dilewati` : ""}.` : "Pisahkan dengan koma."}
        </p>
        {rows.length > 0 && (
          <ol className="divide-y" aria-label="Varian yang akan dibuat">
            {rows.map((r, i) => {
              const edit = (field: keyof Row) => (v: string) => setOwn((o) => ({ ...o, [r.key]: { ...o[r.key], [field]: v } }));
              const name = [r.color, r.size].filter(Boolean).join(" / ");
              return (
                <li key={r.key} data-testid="batch-row" className="grid grid-cols-3 gap-2 py-3 sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
                  <Input aria-label={`Nama varian baris ${i + 1}`} required maxLength={120} value={r.title} onChange={(e) => edit("title")(e.target.value)} className="max-sm:col-span-3" />
                  {NUMBERS.map(([field, label]) => <span key={field} className="min-w-0">{input(`batch-${field}-${i}`, field, r[field], edit(field), `${label} ${name}`)}</span>)}
                </li>
              );
            })}
          </ol>
        )}
      </PanelBody>
      <PanelFooter>
        <SubmitButton pendingText="Menambahkan…" disabled={rows.length === 0}>{rows.length ? `Tambah ${rows.length} varian` : "Tambah varian"}</SubmitButton>
      </PanelFooter>
    </form>
  );
}
