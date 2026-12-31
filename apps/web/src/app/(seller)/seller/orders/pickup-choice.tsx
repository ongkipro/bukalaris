import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { COURIER_LABELS, dropOffSupport, PICKUP_VOLUME_LABEL, PICKUP_VOLUMES, pickupHasSlots, pickupNeedsPin, pickupTimes } from "@bukalaris/db";
import { openPickupTimesAction } from "./actions";
import { PickupTime } from "./pickup-time";

const optionClass = "flex min-h-6 items-center gap-2 text-sm max-sm:min-h-11";
const noteClass = "max-w-prose text-xs text-muted-foreground";
const names = (codes: string[]) => new Intl.ListFormat("id-ID").format(new Set(codes.map((c) => COURIER_LABELS[c] ?? c)));

/**
 * How the parcels reach the courier, asked on every booking on the store's own account (ADR-0013 decision 28). T-162: it offers what the couriers
 * of these orders take and preselects what needs no activation by the provider. The order list asks once for all ticked orders; an order whose
 * courier cannot follow the choice is named in the results. `orderId`: the order of a form for one; the bulk form names its orders itself.
 */
export function PickupChoice({ couriers, orderId }: { couriers: string[]; orderId?: number }) {
  const onRequest = couriers.filter((c) => dropOffSupport(c) === "account");
  const never = couriers.filter((c) => dropOffSupport(c) === "no");
  const pinned = couriers.filter(pickupNeedsPin);
  const dropOff = never.length < couriers.length;
  const dropOffFirst = onRequest.length + never.length === 0;
  return (
    <fieldset className="group/pickup grid gap-2">
      <legend className="mb-1 text-sm font-medium">Cara serah paket</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-1.5">
        {dropOff && (
          <label className={optionClass}>
            <input type="radio" name="pickupType" value="drop_off" defaultChecked={dropOffFirst} required className="size-4 accent-foreground" />
            Antar sendiri ke agen kurir
          </label>
        )}
        <label className={optionClass}>
          <input type="radio" name="pickupType" value="scheduled_pickup" defaultChecked={!dropOffFirst} required className="size-4 accent-foreground" />
          Dijemput kurir di alamat jemput
        </label>
      </div>
      {!dropOff && <p className={noteClass}>{names(never)} tidak menerima paket yang diantar sendiri, jadi paketnya dijemput.</p>}
      {/* The escaped underscore needs a plain attribute: a JavaScript string would drop the backslash and miss the generated class. */}
      {dropOff && onRequest.length + never.length > 0 && (
        <p className="hidden max-w-prose text-xs text-muted-foreground group-has-[[value=drop\_off]:checked]/pickup:block">
          {onRequest.length > 0 && `${names(onRequest)}: antar sendiri hanya bisa kalau sudah diaktifkan Mengantar. Kalau belum, booking ditolak. `}
          {never.length > 0 && `${names(never)}: tidak menerima paket yang diantar sendiri, jadi tidak dibooking.`}
        </p>
      )}
      {/* Shown unless the drop-off is ticked: a browser without `:has` shows the fields too, and the service ignores them for a drop-off. */}
      <div className="grid gap-3 group-has-[[value=drop\_off]:checked]/pickup:hidden sm:max-w-md sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="pickupAt">Jadwal jemput (WIB)</Label>
          <PickupTime times={pickupTimes(couriers)} narrow={couriers.some(pickupHasSlots) ? openPickupTimesAction : undefined} orderId={orderId} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pickupVolume">Kendaraan jemput</Label>
          <NativeSelect id="pickupVolume" name="pickupVolume" defaultValue="motor">
            {PICKUP_VOLUMES.map((v) => <option key={v} value={v}>{PICKUP_VOLUME_LABEL[v]}</option>)}
          </NativeSelect>
        </div>
        {pinned.length > 0 && <p className={`${noteClass} sm:col-span-2`}>{names(pinned)} butuh titik peta alamat jemput di akun Mengantar toko.</p>}
      </div>
    </fieldset>
  );
}
