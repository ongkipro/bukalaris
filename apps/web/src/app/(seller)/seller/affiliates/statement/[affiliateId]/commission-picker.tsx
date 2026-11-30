"use client";

import { rupiah } from "@/lib/format";
import { useState } from "react";

/**
 * The payable commissions of one affiliate as checkboxes (`commissionId`) and the total the transfer must equal: the checked commissions plus every open
 * correction (D-39 item 3). Display only: the server takes the amounts from the obligations and the database re-checks the sum at COMMIT (BKAP1).
 */
export function CommissionPicker({ items, correctionsIdr, preselect }: { items: { id: number; amountIdr: number; label: string }[]; correctionsIdr: number; preselect: number }) {
  const [checked, setChecked] = useState(() => new Set(items.slice(0, preselect).map((i) => i.id)));
  const commissions = items.filter((i) => checked.has(i.id)).reduce((s, i) => s + i.amountIdr, 0);
  const total = commissions + correctionsIdr;
  return (
    <div className="grid gap-3">
      <fieldset className="grid gap-1">
        <legend className="mb-1 text-sm font-medium">Komisi yang dibayar</legend>
        {items.map((i) => (
          <label key={i.id} className="flex min-h-6 items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="commissionId"
              value={i.id}
              checked={checked.has(i.id)}
              onChange={(e) => {
                const next = new Set(checked);
                if (e.target.checked) next.add(i.id);
                else next.delete(i.id);
                setChecked(next);
              }}
              className="size-4 shrink-0 accent-foreground"
            />
            <span className="min-w-0 flex-1">{i.label}</span>
            <span className="tabular-nums">{rupiah(i.amountIdr)}</span>
          </label>
        ))}
      </fieldset>
      <dl className="grid gap-1 rounded-md bg-muted/40 p-3 text-sm" data-testid="payment-total">
        <div className="flex justify-between gap-2">
          <dt>Komisi dicentang</dt>
          <dd className="tabular-nums">{rupiah(commissions)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Koreksi terbuka</dt>
          <dd className="tabular-nums">{rupiah(correctionsIdr)}</dd>
        </div>
        <div className="flex justify-between gap-2 font-semibold">
          <dt>Jumlah yang harus ditransfer</dt>
          <dd className="tabular-nums" data-testid="payment-total-amount">{rupiah(total)}</dd>
        </div>
        {total <= 0 && <dd className="text-destructive">Jumlah harus di atas nol: potongan yang lebih besar dari komisi menunggu komisi berikutnya.</dd>}
      </dl>
    </div>
  );
}
