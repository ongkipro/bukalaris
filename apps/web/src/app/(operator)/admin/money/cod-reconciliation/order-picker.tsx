"use client";

import { BulkAction, BulkBar, useListSelection } from "@/components/list-selection";
import { SubmitButton } from "@/components/submit-button";
import type { ReactNode } from "react";

/** Ticked orders open the batch panel with their lines filled in. A plain GET form, so nothing is stored and it works without JavaScript. */
export function OrderPicker({ today, account, children }: { today: string; /** The shipping account the list is narrowed to. */ account?: number | undefined; children: ReactNode }) {
  const { listProps, picks, every, setAll } = useListSelection();
  return (
    <form action="/admin/money/cod-reconciliation" method="get" aria-label="Pilih pesanan untuk batch">
      <input type="hidden" name="panel" value="batch" />
      {account && <input type="hidden" name="account" value={account} />}
      <div {...listProps}>{children}</div>
      <BulkBar noun="pesanan" count={picks.length} every={every} onAll={() => setAll(true)} onClear={() => setAll(false)}>
        <input type="date" name="tanggal" aria-label="Tanggal di laporan kurir" required max={today} defaultValue={today} className="h-8 rounded-md bg-background/15 px-2 text-sm [color-scheme:dark]" />
        <BulkAction type="submit">Siapkan batch</BulkAction>
      </BulkBar>
      <noscript><SubmitButton variant="outline">Siapkan batch dari yang dicentang</SubmitButton></noscript>
    </form>
  );
}
