"use client";

import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CsrfField } from "@/lib/auth-csrf-form";
import { useActionState } from "react";
import type { LabelFormats } from "../label-run";
import { courierLabelAction, type CourierLabelState } from "./actions";

/** T-162: the courier's own label of a parcel booked on the store's account, as a PDF that opens in a tab of its own. */
export function CourierLabel({ orderId, formats, primary = false }: { orderId: number; formats: LabelFormats; primary?: boolean }) {
  const [state, action] = useActionState<CourierLabelState, FormData>(courierLabelAction.bind(null, orderId), null);
  return (
    <form id="label" action={action} className="flex scroll-mt-24 flex-wrap items-end gap-2" aria-label="Label resmi kurir">
      <CsrfField />
      {state?.waiting ? (
        <input type="hidden" name="generationId" value={state.waiting} />
      ) : (
        <div className="grid gap-1.5">
          <Label htmlFor="labelFormat">Label resmi kurir (PDF)</Label>
          <NativeSelect id="labelFormat" name="format">
            {formats.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </NativeSelect>
        </div>
      )}
      <SubmitButton variant={primary && !state?.url ? "default" : "outline"} className="max-sm:h-11" pendingText="Menyiapkan label…">{state?.waiting ? "Cek label" : "Cetak label"}</SubmitButton>
      {state?.url && <a href={state.url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: primary ? "default" : "outline", className: "max-sm:h-11" })}>Buka label</a>}
      <p role={state?.error ? "alert" : "status"} className={state?.error ? "basis-full text-sm text-destructive" : "basis-full text-sm text-muted-foreground empty:hidden"}>
        {state?.error ?? (state?.waiting ? "Label masih disiapkan. Tunggu sebentar, lalu cek lagi." : state?.url && "Label siap. Tautannya berlaku 15 menit.")}
      </p>
    </form>
  );
}
