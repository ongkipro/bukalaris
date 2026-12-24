"use client";

import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { CsrfField } from "@/lib/auth-csrf-form";
import { angka, rupiah } from "@/lib/format";
import { useActionState, useState } from "react";
import { saveVariantCellsAction, type CellState } from "./cell-actions";

export type VariantCell = { id: number; title: string; price: number; stock: number; trackStock: boolean };

/** Price and stock of every variant of one product (P-03): the number now on the left, the new one in the field, and what will change in words under it. */
export function VariantCells({ productId, back, variants, stock }: { productId: number; back: string; variants: VariantCell[]; /** Whether this person may change the stock. */ stock: boolean }) {
  const [state, action] = useActionState<CellState, FormData>(saveVariantCellsAction.bind(null, productId, back), {});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [answered, setAnswered] = useState(state);
  if (answered !== state) {
    // A number that moved is shown as it is now: saving again without looking cannot write the old one over an order.
    setAnswered(state);
    const gone = new Set(state.moved?.flatMap((m) => [m.price !== undefined && `price_${m.variantId}`, m.stock !== undefined && `stock_${m.variantId}`]));
    setTyped((t) => Object.fromEntries(Object.entries(t).filter(([k]) => !gone.has(k))));
  }
  const field = (v: VariantCell, name: "price" | "stock") => {
    const moved = state.moved?.find((m) => m.variantId === v.id)?.[name];
    const now = moved ?? v[name];
    const key = `${name}_${v.id}`;
    const value = typed[key] ?? (moved === undefined ? state.typed?.[key] : String(moved)) ?? String(v[name]);
    const show = name === "price" ? rupiah : angka;
    const next = /^[\d.]+$/.test(value) ? Number(value.replaceAll(".", "")) : null;
    return (
      <div className="grid min-w-0 content-start gap-1">
        <input type="hidden" name={`seen_${key}`} value={now} />
        <Input name={key} value={value} onChange={(e) => setTyped((t) => ({ ...t, [key]: e.target.value }))} aria-label={`${name === "price" ? "Harga" : "Stok"} ${v.title}`} aria-describedby={`${key}-change`} aria-invalid={moved !== undefined || undefined} inputMode="numeric" autoComplete="off" className="text-right tabular-nums" />
        <p id={`${key}-change`} className="min-h-4 text-right text-xs text-muted-foreground tabular-nums">
          {moved !== undefined && <span className="text-destructive">Sudah berubah. </span>}
          {next !== null && next !== now && <>{show(now)} jadi <strong className="font-semibold text-foreground">{show(next)}</strong></>}
        </p>
      </div>
    );
  };
  return (
    <form action={action} className={panelFormClass}>
      <CsrfField />
      <PanelBody>
        {state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
        {!!state.moved?.length && <NoticeMessage tone="warning">Yang lain tersimpan. Cek {state.moved.length} angka yang berubah sejak panel ini dibuka.</NoticeMessage>}
        <ul aria-label="Harga dan stok varian" className="grid gap-3">
          <li aria-hidden className="grid grid-cols-[minmax(0,1fr)_8rem_5.5rem] gap-3 text-right text-xs text-muted-foreground"><span className="text-left">Varian</span><span>Harga (Rp)</span><span>Stok</span></li>
          {variants.map((v) => (
            <li key={v.id} data-testid="variant-cells" className="grid grid-cols-[minmax(0,1fr)_8rem_5.5rem] gap-3">
              <input type="hidden" name="variantId" value={v.id} />
              <span className="flex min-h-9 items-center font-medium [overflow-wrap:anywhere]">{v.title}</span>
              {field(v, "price")}
              {v.trackStock && stock ? field(v, "stock") : <span className="flex min-h-9 items-center justify-end text-muted-foreground tabular-nums">{v.trackStock ? angka(v.stock) : "Tak terbatas"}</span>}
            </li>
          ))}
        </ul>
      </PanelBody>
      <PanelFooter><SubmitButton>Simpan</SubmitButton></PanelFooter>
    </form>
  );
}
