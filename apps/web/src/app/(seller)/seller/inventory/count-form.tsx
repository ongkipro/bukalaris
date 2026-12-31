"use client";

import { Nothing } from "@/components/console-section";
import { NoticeMessage } from "@/components/notice-message";
import { SubmitButton } from "@/components/submit-button";
import { Thumb } from "@/components/thumb";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { angka } from "@/lib/format";
import { useActionState, useEffect, useRef, useState } from "react";
import { saveStockCountAction, type StockCountState } from "./actions";

export type CountRow = { variantId: number; productId: number; name: string; detail: string; unchecked?: number; stock: number; cover: string | null };

/**
 * "Hitung stok" (C31): the counted number of every variant on this page, one reason, one save. The rows are frozen as they were first shown and each sends
 * the stock the seller saw. A row that changed in the meantime comes back empty with its present stock, so the seller counts it again.
 */
export function StockCountForm({ rows: loaded }: { rows: CountRow[] }) {
  const [rows] = useState(loaded); // never refreshed under the seller's hands: a newer stock would silently pass the check
  const [state, action] = useActionState(saveStockCountAction, {} as StockCountState);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state.error && !state.refused && state.saved === undefined) return;
    const form = formRef.current;
    if (!form) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = reduce ? "auto" : "smooth";
    const invalid = form.querySelector<HTMLElement>('[aria-invalid="true"]');
    const notice = form.querySelector<HTMLElement>('[role="alert"], [role="status"]');
    if (invalid) {
      invalid.focus({ preventScroll: true });
      invalid.scrollIntoView({ block: "center", behavior });
    } else if (notice) {
      notice.scrollIntoView({ block: "center", behavior });
    }
  }, [state]);
  if (!rows.length) return <Nothing>Tidak ada stok yang bisa dihitung di halaman ini.</Nothing>;
  return (
    <form ref={formRef} action={action} aria-label="Hitung stok" className="grid min-w-0 gap-5">
      <CsrfField />
      {state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
      {!state.error && state.refused ? (
        <NoticeMessage tone="warning">{angka(state.saved ?? 0)} stok disimpan. {angka(state.refused)} belum, karena stoknya berubah sejak halaman ini dibuka.</NoticeMessage>
      ) : state.saved !== undefined && (
        <NoticeMessage tone="success">{state.saved ? `${angka(state.saved)} stok disimpan.` : "Hasil hitung sama dengan stok tercatat."}</NoticeMessage>
      )}
      <Table stickyHeader>
        <caption className="sr-only">Hasil hitung stok</caption>
        <TableHeader>
          <TableRow>
            <TableHead>Produk &amp; varian</TableHead>
            <TableHead numeric>Tercatat</TableHead>
            <TableHead numeric>Hasil hitung</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const now = state.rows?.[r.variantId];
            const id = `count-${r.variantId}`;
            return (
              <TableRow key={r.variantId} data-testid={`count-row-${r.variantId}`}>
                <TableCell className="w-full whitespace-normal">
                  <div className="flex items-center gap-3">
                    <Thumb seed={r.productId} src={r.cover} className="max-sm:hidden" />
                    <label htmlFor={id} className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
                      <span className="font-medium"><span className="sr-only">Hasil hitung </span>{r.name}</span>
                      <span className="text-xs text-muted-foreground">{r.detail}</span>
                      {!!r.unchecked && r.unchecked > 0 && <span className="text-xs font-medium text-warning" data-testid="unchecked">{angka(r.unchecked)} retur belum dicek</span>}
                    </label>
                  </div>
                  {now?.was !== undefined && <p id={`${id}-changed`} className="mt-1 text-xs text-destructive">Tadi diisi {angka(Number(now.was))}, stok berubah jadi {angka(now.stock)}. Hitung lagi.</p>}
                </TableCell>
                <TableCell numeric data-testid="count-seen">{angka(now?.stock ?? r.stock)}</TableCell>
                <TableCell numeric>
                  <input type="hidden" name="variantId" value={r.variantId} />
                  <input type="hidden" name={`seen_${r.variantId}`} value={now?.stock ?? r.stock} />
                  <Input id={id} name={`count_${r.variantId}`} inputMode="numeric" pattern="[0-9]*" maxLength={7} title="Angka saja" autoComplete="off" defaultValue={now?.typed ?? ""} aria-invalid={now?.was !== undefined || undefined} aria-describedby={now?.was !== undefined ? `${id}-changed` : undefined} className="ml-auto w-20 text-right tabular-nums max-sm:h-11" />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid min-w-0 flex-1 gap-2 sm:max-w-80">
          <Label htmlFor="count-reason">Alasan</Label>
          <Input id="count-reason" name="reason" required minLength={3} maxLength={300} defaultValue={state.reason ?? "Hitung stok"} className="max-sm:h-11" />
        </div>
        <SubmitButton className="max-sm:h-11">Simpan hasil hitung</SubmitButton>
      </div>
    </form>
  );
}
