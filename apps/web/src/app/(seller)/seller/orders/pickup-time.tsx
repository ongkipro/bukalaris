"use client";

import { NativeSelect } from "@/components/ui/native-select";
import type { PickupTimes } from "@bukalaris/db";
import { useEffect, useRef, useState } from "react";

/**
 * The pickup hours of a booking form. `narrow` asks the courier once, when the form opens, which of them it has open (C48); until it answers, and when it
 * cannot, the hours of the page stand. An hour the seller picked meanwhile that turns out closed is cleared, never replaced by another one.
 */
export function PickupTime({ times, narrow, orderId }: { times: PickupTimes; narrow?: (f: FormData) => Promise<PickupTimes | null>; orderId?: number }) {
  const select = useRef<HTMLSelectElement>(null);
  const [open, setOpen] = useState<PickupTimes | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [asking, setAsking] = useState(!!narrow);
  useEffect(() => {
    const form = select.current?.form;
    if (!narrow || !form) return;
    let gone = false;
    const f = new FormData(form); // its CSRF token, and the ticked orders of the bulk form
    if (orderId) f.set("orderId", String(orderId));
    void narrow(f).catch(() => null).then((answer) => {
      if (gone) return;
      setOpen(answer);
      setAsking(false);
    });
    return () => { gone = true; };
  }, [narrow, orderId]);
  const { days, first } = open ?? times;
  const offered = days.some((d) => d.times.some((t) => t.value === picked));
  const value = picked === null ? (first ?? "") : offered ? picked : "";
  return (
    <>
      <NativeSelect ref={select} id="pickupAt" name="pickupAt" value={value} onChange={(e) => setPicked(e.target.value)} aria-describedby={narrow && "pickupAtNote"}>
        {value === "" && <option value="">Pilih jam jemput</option>}
        {days.map((d) => (
          <optgroup key={d.label} label={d.label}>
            {d.times.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </optgroup>
        ))}
      </NativeSelect>
      {narrow && (
        <p id="pickupAtNote" role="status" className="text-xs text-muted-foreground">
          {asking ? <span className="noscript:hidden">Mengecek jam yang dibuka kurir…</span> : open && days.length === 0 ? "Kurir belum membuka jam jemput. Coba lagi nanti." : value === "" ? "Jam tadi tidak dibuka kurir. Pilih jam lain." : null}
        </p>
      )}
    </>
  );
}
