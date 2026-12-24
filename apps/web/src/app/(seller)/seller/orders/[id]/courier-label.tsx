import { SubmitButton } from "@/components/submit-button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CsrfField } from "@/lib/auth-csrf-form";
import { LABEL_FORMAT_LABEL, LABEL_FORMATS } from "@bukalaris/db";
import { courierLabelAction } from "./actions";

/** T-162: the courier's own label of a parcel booked on the store's account, as a PDF. `waiting` is a label asked for a moment ago that was not ready in time. */
export function CourierLabel({ orderId, waiting }: { orderId: number; waiting: string | undefined }) {
  return (
    <form action={courierLabelAction.bind(null, orderId)} className="flex flex-wrap items-end gap-2" aria-label="Label resmi kurir">
      <CsrfField />
      {waiting ? (
        <input type="hidden" name="generationId" value={waiting} />
      ) : (
        <div className="grid gap-1.5">
          <Label htmlFor="labelFormat">Label resmi kurir (PDF)</Label>
          <NativeSelect id="labelFormat" name="format">
            {LABEL_FORMATS.map((v) => <option key={v} value={v}>{LABEL_FORMAT_LABEL[v]}</option>)}
          </NativeSelect>
        </div>
      )}
      <SubmitButton variant="outline" pendingText="Menyiapkan label…">{waiting ? "Buka label" : "Cetak label"}</SubmitButton>
    </form>
  );
}
