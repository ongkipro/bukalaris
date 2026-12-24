"use client";

import { ConsoleSection } from "@/components/console-section";
import { NoticeMessage } from "@/components/notice-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { rupiah } from "@/lib/format";
import { startTransition, useActionState, useState } from "react";
import { createChatOrderAction, type ChatOrderState } from "./actions";

type Total = { shipping: number; codFee: number; total: number };
export type CourierChoice = { courier: string; label: string; etd: string | null; cod: Total | null; transfer: Total | null };

const row = "flex cursor-pointer items-start gap-3 py-3 text-sm";
const radio = "mt-0.5 size-4 shrink-0 accent-foreground";

/**
 * The buyer, the courier and the payment of a chat order. What is typed stays while the items and the area change beside it (those are steps of the
 * address) and after a refusal. Every amount shown comes from the server and none is sent back.
 */
export function ChatOrderForm({ idempotencyKey, items, area, couriers, shippingQuote, digitalTotal, cod, bankTransfer, emailRequired, recipient }: {
  idempotencyKey: string;
  items: { variantId: number; quantity: number }[];
  /** Null for an order without a parcel. */
  area: { id: string; label: string } | null;
  couriers: CourierChoice[];
  shippingQuote: string;
  digitalTotal: number | null;
  cod: boolean;
  bankTransfer: boolean;
  emailRequired: boolean;
  /** From an earlier order of this buyer; it can be changed. */
  recipient: ChatOrderState["typed"];
}) {
  const [state, action, pending] = useActionState<ChatOrderState, FormData>(createChatOrderAction, {});
  // The form's key while a quantity typed above is not in this order yet; the updated items come with a new key.
  const [unsaved, setUnsaved] = useState<string>();
  const typed = state.typed ?? recipient ?? {};
  const first = couriers.find((c) => c.cod) ?? couriers[0];
  return (
    <form
      action={action}
      // React empties a form after its action; a refused order must keep what was typed.
      onSubmit={(e) => {
        e.preventDefault();
        const changed = items.some((i) => { const field = document.getElementById(`qty-${i.variantId}`); return field instanceof HTMLInputElement && field.value !== String(i.quantity); });
        setUnsaved(changed ? idempotencyKey : undefined);
        if (changed) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="grid min-w-0 gap-6"
      aria-label="Data pesanan"
    >
      <CsrfField />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      {items.map((i) => <input key={i.variantId} type="hidden" name={`i${i.variantId}`} value={i.quantity} />)}
      {area && (
        <>
          <input type="hidden" name="destinationAreaId" value={area.id} />
          <input type="hidden" name="destinationAreaLabel" value={area.label} />
          <input type="hidden" name="shippingQuote" value={shippingQuote} />
        </>
      )}
      <ConsoleSection id="pembeli" title="Pembeli">
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="grid content-start gap-2">
            <Label htmlFor="buyerName">Nama</Label>
            <Input id="buyerName" name="buyerName" required minLength={2} maxLength={120} autoComplete="off" defaultValue={typed.buyerName} />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="buyerPhone">Nomor HP</Label>
            <Input id="buyerPhone" name="buyerPhone" type="tel" inputMode="tel" required pattern="\+?[0-9]{10,15}" title="10 sampai 15 digit, misalnya 081234567890" autoComplete="off" defaultValue={typed.buyerPhone} />
          </div>
          {area && (
            <div className="grid content-start gap-2 sm:col-span-2">
              <Label htmlFor="shippingAddress">Alamat lengkap</Label>
              <Textarea id="shippingAddress" name="shippingAddress" required minLength={10} maxLength={500} rows={2} autoComplete="off" defaultValue={typed.shippingAddress} />
            </div>
          )}
          <div className="grid content-start gap-2">
            <Label htmlFor="buyerEmail">Email{!emailRequired && " (opsional)"}</Label>
            <Input id="buyerEmail" name="buyerEmail" type="email" required={emailRequired} maxLength={254} autoComplete="off" defaultValue={typed.buyerEmail} />
          </div>
        </div>
      </ConsoleSection>
      {area && (
        <ConsoleSection id="kurir" title="Kurir">
          <div key={area.id} role="radiogroup" aria-labelledby="kurir" className="-my-3 divide-y">
            {couriers.map((c) => {
              const totals = [["COD", c.cod], ["Transfer", c.transfer]] as const;
              return (
                <label key={c.courier} className={row}>
                  <input type="radio" name="courier" value={c.courier} required defaultChecked={(typed.courier || first?.courier) === c.courier} className={radio} />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="font-medium">{c.label}</span>
                    <span className="text-xs text-muted-foreground">
                      Ongkir {rupiah((c.transfer ?? c.cod)!.shipping)}
                      {!!c.cod?.codFee && ` · biaya COD ${rupiah(c.cod.codFee)}`}
                      {c.etd && ` · ${c.etd.replace(/\bdays?\b/gi, "hari")}`}
                    </span>
                  </span>
                  <span className="grid shrink-0 justify-items-end gap-0.5 tabular-nums">
                    {totals.map(([name, t]) => t && <span key={name}><span className="text-xs text-muted-foreground">{name}</span> <span className="font-medium" data-testid={`total-${name.toLowerCase()}-${c.courier}`}>{rupiah(t.total)}</span></span>)}
                    {cod && !c.cod && <span className="text-xs text-muted-foreground">Tidak melayani COD</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </ConsoleSection>
      )}
      <ConsoleSection id="bayar" title="Pembayaran">
        <div role="radiogroup" aria-labelledby="bayar" className="-my-3 divide-y">
          {cod && <label className={row}><input type="radio" name="paymentMethod" value="cod" required defaultChecked={typed.paymentMethod !== "bank_transfer"} className={radio} />Bayar di tempat (COD)</label>}
          {bankTransfer && (
            <label className={row}>
              <input type="radio" name="paymentMethod" value="bank_transfer" required defaultChecked={!cod || typed.paymentMethod === "bank_transfer"} className={radio} />
              <span className="flex-1">Transfer bank ke rekening toko</span>
              {digitalTotal !== null && <span className="font-medium tabular-nums" data-testid="total-transfer">{rupiah(digitalTotal)}</span>}
            </label>
          )}
        </div>
      </ConsoleSection>
      {unsaved === idempotencyKey ? <NoticeMessage tone="error">Jumlah barang berubah. Klik Perbarui jumlah dulu.</NoticeMessage> : state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
      <Button type="submit" disabled={pending} aria-busy={pending || undefined} className="w-full sm:w-fit">{pending ? "Mencatat…" : "Catat pesanan"}</Button>
    </form>
  );
}
