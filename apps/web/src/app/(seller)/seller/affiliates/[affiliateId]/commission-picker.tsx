"use client";

import { StatusBadge } from "@/components/status-badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rupiah } from "@/lib/format";
import { useState } from "react";

export type PayableItem = {
  id: number;
  amountIdr: number;
  label: string;
  overdue: boolean;
};

export type OpenCorrection = {
  correctionId: number;
  amountIdr: number;
  reason: string;
};

/**
 * Selects payable commissions (`commissionId`) and shows the live net transfer amount (selected commissions + every open correction).
 * Display aid only: the server recomputes the exact sum from the stored obligations and the database re-checks it on commit.
 */
export function CommissionPicker({ items, corrections }: { items: PayableItem[]; corrections: OpenCorrection[] }) {
  const correctionsIdr = corrections.reduce((s, c) => s + c.amountIdr, 0);
  const [checked, setChecked] = useState<Set<number>>(() => new Set(items.map((i) => i.id)));
  const initialTotal = items.reduce((s, i) => s + i.amountIdr, 0) + correctionsIdr;
  const [amount, setAmount] = useState<string>(() => (initialTotal > 0 ? String(initialTotal) : ""));

  const selectedCount = items.filter((i) => checked.has(i.id)).length;
  const commissionsIdr = items.filter((i) => checked.has(i.id)).reduce((s, i) => s + i.amountIdr, 0);
  const total = commissionsIdr + correctionsIdr;

  const toggle = (id: number, on: boolean) => {
    const next = new Set(checked);
    if (on) next.add(id);
    else next.delete(id);
    setChecked(next);
    const nextSum = items.filter((i) => next.has(i.id)).reduce((s, i) => s + i.amountIdr, 0) + correctionsIdr;
    setAmount(nextSum > 0 ? String(nextSum) : "");
  };

  return (
    <div className="grid min-w-0 gap-4">
      <fieldset className="grid min-w-0 gap-1">
        <legend className="mb-1 text-sm font-medium">Pilih komisi yang dibayar ({items.length} tersedia)</legend>
        <ul className="divide-y">
          {items.map((i) => (
            <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-1">
              <label className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2.5 py-1.5 sm:min-h-9">
                <Checkbox
                  name="commissionId"
                  value={i.id}
                  checked={checked.has(i.id)}
                  onChange={(e) => toggle(i.id, e.target.checked)}
                />
                <span className="min-w-0 break-words">
                  {i.label}
                  {i.overdue && <> <StatusBadge label="Lewat batas" tone="destructive" /></>}
                </span>
              </label>
              <span className="text-right font-medium whitespace-nowrap tabular-nums">{rupiah(i.amountIdr)}</span>
            </li>
          ))}
        </ul>
      </fieldset>

      {corrections.length > 0 && (
        <div className="grid gap-1.5 text-sm [overflow-wrap:anywhere]">
          <p className="font-medium">Koreksi yang ikut diterapkan ({rupiah(correctionsIdr)}):</p>
          <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
            {corrections.map((k) => (
              <li key={k.correctionId}>
                <span className="font-medium text-foreground tabular-nums">{rupiah(k.amountIdr)}</span> — {k.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      <dl className="grid gap-1.5 text-sm" data-testid="payment-total">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Komisi dipilih ({selectedCount})</dt>
          <dd className="tabular-nums">{rupiah(commissionsIdr)}</dd>
        </div>
        {corrections.length > 0 && (
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">Koreksi terbuka</dt>
            <dd className="tabular-nums">{rupiah(correctionsIdr)}</dd>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-3 pt-1 text-base font-semibold">
          <dt>Jumlah yang harus ditransfer</dt>
          <dd className="tabular-nums" data-testid="payment-total-amount">{rupiah(total)}</dd>
        </div>
        {total <= 0 && (
          <dd className="text-xs text-destructive">Total harus lebih dari Rp 0 untuk mencatat pembayaran.</dd>
        )}
      </dl>

      <div className="grid content-start gap-2 sm:max-w-xs">
        <Label htmlFor="pay-amount">Jumlah ditransfer (IDR)</Label>
        <Input
          id="pay-amount"
          name="amountIdr"
          type="number"
          min={1}
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>
    </div>
  );
}
