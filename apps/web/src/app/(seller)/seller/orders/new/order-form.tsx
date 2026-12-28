"use client";

import { FormGuard } from "@/components/form-guard";
import { ConsoleSection } from "@/components/console-section";
import { NoticeMessage } from "@/components/notice-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { rupiah } from "@/lib/format";
import { cn } from "cn";
import { startTransition, useActionState, useState } from "react";
import { createChatOrderAction, type ChatOrderState } from "./actions";
import type { CheckoutTotal } from "@bukalaris/db";
import { choiceKey, cleanPhone } from "./items";

export type CourierChoice = { courier: string; label: string; etd: string | null; cod: CheckoutTotal | null; transfer: CheckoutTotal | null };

const row = "flex min-h-11 cursor-pointer items-start gap-3 py-3 text-sm";
const radio = "mt-0.5 size-4 shrink-0 accent-foreground";

const Sum = ({ label, value }: { label: string; value: number }) => (
  <p className="flex items-baseline justify-between gap-3 text-muted-foreground">{label} <span className="tabular-nums">{value < 0 && "−"}{rupiah(Math.abs(value))}</span></p>
);

/**
 * The buyer, the courier and the payment of a chat order. What is typed stays while the items and the area change beside it (those are steps of the
 * address) and after a refusal. Every amount shown comes from the server; the total in view goes back only so that
 * the server can refuse an order that would cost something else.
 */
export function ChatOrderForm({ idempotencyKey, items, area, couriers, shippingQuote, digitalTotal, cod, bankTransfer, uniqueCode, emailRequired, recipient, cartSession }: {
  idempotencyKey: string;
  items: { variantId: number; quantity: number }[];
  /** Null for an order without a parcel. */
  area: { id: string; label: string } | null;
  couriers: CourierChoice[];
  shippingQuote: string;
  digitalTotal: CheckoutTotal | null;
  cod: boolean;
  bankTransfer: boolean;
  /** The store adds one to the amount of a transfer when the order is made. */
  uniqueCode: boolean;
  emailRequired: boolean;
  /** From an earlier order of this buyer; it can be changed. */
  recipient: ChatOrderState["typed"];
  /** The abandoned cart this order is made from. */
  cartSession: number | undefined;
}) {
  const [state, action, pending] = useActionState<ChatOrderState, FormData>(createChatOrderAction, {});
  /** A quantity above was still on its way into this order when it was sent. */
  const [late, setLate] = useState(false);
  const typed = state.typed ?? recipient ?? {};
  const [picked, pick] = useState<{ courier?: string; method?: string }>({});
  const chosen = couriers.find((c) => c.courier === (picked.courier ?? typed.courier)) ?? couriers.find((c) => c.cod) ?? couriers[0];
  const noCod = !cod || (!!chosen && !chosen.cod);
  const method = noCod || (picked.method ?? typed.paymentMethod) === "bank_transfer" ? "bank_transfer" : "cod";
  const [voucher, setVoucher] = useState(typed.voucherCode ?? "");
  const quote = state.quote?.of === choiceKey({ courier: chosen?.courier ?? "", method, voucher, items }) ? state.quote.total : undefined;
  const before = chosen ? (method === "cod" ? chosen.cod : chosen.transfer) : digitalTotal;
  const total = quote ?? before;
  /** The voucher is not in `total` yet. */
  const open = !!voucher && !quote;
  return (
    <form
      action={action}
      // React empties a form after its action; a refused order must keep what was typed.
      onSubmit={(e) => {
        e.preventDefault();
        const changed = items.some((i) => { const field = document.getElementById(`qty-${i.variantId}`); return field instanceof HTMLInputElement && field.value !== String(i.quantity); });
        setLate(changed);
        if (changed) return;
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => action(data));
      }}
      className="grid min-w-0 gap-6"
      aria-label="Data pesanan"
    >
      <CsrfField />
      <FormGuard />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="shownTotal" value={open || !total ? "" : total.total} />
      {cartSession !== undefined && <input type="hidden" name="cartSession" value={cartSession} />}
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
            <Input id="buyerName" name="buyerName" required minLength={2} maxLength={120} placeholder="Nama penerima" autoComplete="off" defaultValue={typed.buyerName} />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="buyerPhone">Nomor HP</Label>
            <Input id="buyerPhone" name="buyerPhone" type="tel" inputMode="tel" required pattern="\+?[0-9\s\(\)\.\-]{10,25}" title="10 sampai 15 digit, misalnya 081234567890" placeholder="081234567890" autoComplete="off" defaultValue={typed.buyerPhone} onBlur={(e) => { e.target.value = cleanPhone(e.target.value); }} />
          </div>
          {area && (
            <div className="grid content-start gap-2 sm:col-span-2">
              <Label htmlFor="shippingAddress">Alamat lengkap</Label>
              <Textarea id="shippingAddress" name="shippingAddress" required minLength={10} maxLength={500} rows={3} placeholder="Jalan, nomor rumah, RT/RW, patokan" autoComplete="off" defaultValue={typed.shippingAddress} />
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
                  <input type="radio" name="courier" value={c.courier} required checked={chosen === c} onChange={() => pick({ ...picked, courier: c.courier })} className={radio} />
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
          {/* Off only after a choice made here: without JavaScript another courier can still be chosen with it. */}
          {cod && <label className={cn(row, "has-disabled:cursor-default has-disabled:text-muted-foreground")}><input type="radio" name="paymentMethod" value="cod" required checked={method === "cod"} disabled={noCod && picked.courier !== undefined} onChange={() => pick({ ...picked, method: "cod" })} className={radio} />Bayar di tempat (COD)</label>}
          {bankTransfer && (
            <label className={row}>
              <input type="radio" name="paymentMethod" value="bank_transfer" required checked={method === "bank_transfer"} onChange={() => pick({ ...picked, method: "bank_transfer" })} className={radio} />
              <span className="flex-1">
                Transfer bank ke rekening toko
                {uniqueCode && <span className="block text-xs text-muted-foreground" data-testid="chat-order-code">Jumlah transfer ditambah kode unik Rp{"\u00A0"}1 sampai Rp{"\u00A0"}999. Angka pastinya muncul setelah pesanan dicatat.</span>}
              </span>
              {digitalTotal !== null && <span className="font-medium tabular-nums" data-testid="total-transfer">{rupiah(digitalTotal.total)}</span>}
            </label>
          )}
        </div>
        <div className="grid max-w-80 gap-2">
          <Label htmlFor="voucherCode">Kode voucher (opsional)</Label>
          <Input id="voucherCode" name="voucherCode" maxLength={64} autoComplete="off" autoCapitalize="characters" spellCheck={false} defaultValue={typed.voucherCode} onChange={(e) => setVoucher(e.target.value.trim())} />
        </div>
      </ConsoleSection>
      {late ? <NoticeMessage tone="error">Jumlah barang berubah. Cek totalnya, lalu catat lagi.</NoticeMessage> : state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
      {/* Without JavaScript the totals beside the couriers count until "Hitung total" has worked out the chosen one. */}
      {total && (
        <div role="status" className={cn("grid gap-1 text-sm", !quote && "noscript:hidden")} data-testid="chat-order-sum">
          <Sum label="Barang" value={total.subtotal} />
          {total.goodsDiscount > 0 && <Sum label="Diskon barang" value={-total.goodsDiscount} />}
          {area && <Sum label="Ongkir" value={total.shipping + total.shippingDiscount} />}
          {total.shippingDiscount > 0 && <Sum label="Diskon ongkir" value={-total.shippingDiscount} />}
          {total.codFee > 0 && <Sum label="Biaya COD" value={total.codFee} />}
          <p className="flex items-baseline justify-between gap-3 border-t pt-2">{method === "cod" ? "Total COD" : "Total transfer"}{open && " sebelum voucher"} <strong className="text-base font-semibold tabular-nums" data-testid="chat-order-total">{rupiah(total.total)}</strong></p>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending} aria-busy={pending || undefined} className="max-sm:h-11 max-sm:w-full">{pending ? "Sebentar…" : "Catat pesanan"}</Button>
        {/* After the save button: Enter in a field presses the first one. */}
        <Button type="submit" name="step" value="hitung" formNoValidate variant="outline" disabled={pending} className={cn("max-sm:h-11 max-sm:w-full", !open && "hidden noscript:inline-flex")}>Hitung total</Button>
      </div>
    </form>
  );
}
