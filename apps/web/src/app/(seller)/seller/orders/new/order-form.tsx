"use client";

import { CopyButton } from "@/components/copy-button";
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
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { createChatOrderAction, type ChatOrderState } from "./actions";
import type { CheckoutTotal } from "@bukalaris/db";
import { choiceKey, cleanPhone, pastedBuyer } from "./items";

export type CourierChoice = { courier: string; label: string; etd: string | null; cod: CheckoutTotal | null; transfer: CheckoutTotal | null };

const row = "flex min-h-11 cursor-pointer items-start gap-3 py-3 text-sm";
const radio = "mt-0.5 size-4 shrink-0 accent-foreground";

const Sum = ({ label, value }: { label: string; value: number }) => (
  <p className="flex items-baseline justify-between gap-3 text-muted-foreground">{label} <span className="tabular-nums">{value < 0 && "−"}{rupiah(Math.abs(value))}</span></p>
);

const FILLED = { buyerName: "nama", buyerPhone: "nomor HP", shippingAddress: "alamat" } as const;
/** The buyer's message fills the fields below it, which the seller checks. It has no name, so it is never sent, and nothing of it is kept. */
function FromChat() {
  const box = useRef<HTMLTextAreaElement>(null);
  const [said, say] = useState("");
  const fill = () => {
    const form = box.current!.form!;
    const found = pastedBuyer(box.current!.value);
    const filled = (Object.keys(FILLED) as (keyof typeof FILLED)[]).filter((name) => {
      const field = form.elements.namedItem(name);
      if (!found[name] || !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return false;
      field.value = found[name];
      return true;
    }).map((name) => FILLED[name]);
    say(filled.length ? `Terisi: ${filled.join(", ")}. Cek dulu sebelum mencatat.` : "Tidak ada yang bisa diisi. Ketik di bawah.");
  };
  return (
    <div className="grid gap-2 noscript:hidden">
      <Label htmlFor="tempel">Tempel dari chat (opsional)</Label>
      <Textarea ref={box} id="tempel" rows={3} maxLength={1000} autoComplete="off" placeholder="Pesan pembeli berisi nama, nomor HP, dan alamat" />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button type="button" variant="outline" onClick={fill} className="max-sm:h-11">Isi otomatis</Button>
        <p role="status" className="text-sm text-muted-foreground" data-testid="chat-paste-result">{said}</p>
      </div>
    </div>
  );
}

/**
 * The buyer, the courier and the payment of a chat order. What is typed stays while the items and the area change beside it (those are steps of the
 * address) and after a refusal. Every amount shown comes from the server; the total in view goes back only so that
 * the server can refuse an order that would cost something else.
 */
export function ChatOrderForm({ idempotencyKey, items, area, couriers, shippingQuote, digitalTotal, cod, bankTransfer, uniqueCode, emailRequired, recipient, cartSession, replaces }: {
  idempotencyKey: string;
  items: { variantId: number; quantity: number; title: string }[];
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
  /** T-222: the open order this one takes the place of, and what its buyer was to pay. */
  replaces: { id: number; seenAt: number; billIdr: number } | undefined;
}) {
  const [state, action, pending] = useActionState<ChatOrderState, FormData>(createChatOrderAction, {});
  /** A quantity above was still on its way into this order when it was sent. */
  const [late, setLate] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!late && !state.error) return;
    const alert = formRef.current?.querySelector<HTMLElement>('[role="alert"]');
    if (!alert) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    alert.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  }, [late, state]);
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
  /** The sum below as a message for the buyer, before anything is saved. Nothing about the buyer is in it. */
  const summary = total && [
    ...items.map((i) => `${i.title} × ${i.quantity}`),
    `Barang: ${rupiah(total.subtotal)}`,
    total.goodsDiscount > 0 && `Diskon barang: −${rupiah(total.goodsDiscount)}`,
    area && chosen && `Ongkir ${chosen.label}: ${rupiah(total.shipping + total.shippingDiscount)}`,
    total.shippingDiscount > 0 && `Diskon ongkir: −${rupiah(total.shippingDiscount)}`,
    total.codFee > 0 && `Biaya COD: ${rupiah(total.codFee)}`,
    `${method === "cod" ? "Total COD" : "Total transfer"}: ${rupiah(total.total)}`,
    method === "bank_transfer" && uniqueCode && "Jumlah transfer nanti ditambah kode unik Rp 1 sampai Rp 999.",
    "Harga dan stok dicek lagi saat dipesan.",
  ].filter(Boolean).join("\n").replace(/\u00a0/g, " ");
  return (
    <form
      ref={formRef}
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
      {replaces && <><input type="hidden" name="replaces" value={replaces.id} /><input type="hidden" name="seenAt" value={replaces.seenAt} /></>}
      {items.map((i) => <input key={i.variantId} type="hidden" name={`i${i.variantId}`} value={i.quantity} />)}
      {area && (
        <>
          <input type="hidden" name="destinationAreaId" value={area.id} />
          <input type="hidden" name="destinationAreaLabel" value={area.label} />
          <input type="hidden" name="shippingQuote" value={shippingQuote} />
        </>
      )}
      <ConsoleSection id="pembeli" title="Pembeli">
        <FromChat />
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
                      {c.etd && ` · ${c.etd}`}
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
      {late ? <NoticeMessage tone="error">Jumlah barang berubah. Cek totalnya, lalu {replaces ? "simpan" : "catat"} lagi.</NoticeMessage> : state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
      {/* Without JavaScript the totals beside the couriers count until "Hitung total" has worked out the chosen one. */}
      {total && (
        <div role="status" className={cn("grid gap-1 text-sm", !quote && "noscript:hidden")} data-testid="chat-order-sum">
          <Sum label="Barang" value={total.subtotal} />
          {total.goodsDiscount > 0 && <Sum label="Diskon barang" value={-total.goodsDiscount} />}
          {area && <Sum label="Ongkir" value={total.shipping + total.shippingDiscount} />}
          {total.shippingDiscount > 0 && <Sum label="Diskon ongkir" value={-total.shippingDiscount} />}
          {total.codFee > 0 && <Sum label="Biaya COD" value={total.codFee} />}
          <p className="flex items-baseline justify-between gap-3 border-t pt-2">{method === "cod" ? "Total COD" : "Total transfer"}{open && " sebelum voucher"} <strong className="text-base font-semibold tabular-nums" data-testid="chat-order-total">{rupiah(total.total)}</strong></p>
          {replaces && (
            <p className="flex items-baseline justify-between gap-3 text-muted-foreground" data-testid="replaced-total">
              <span>Total pesanan #{replaces.id}{!open && total.total !== replaces.billIdr && ` · ${total.total > replaces.billIdr ? "naik" : "turun"} ${rupiah(Math.abs(total.total - replaces.billIdr))}`}</span> <span className="tabular-nums">{rupiah(replaces.billIdr)}</span>
            </p>
          )}
        </div>
      )}
      {summary && !open && <div className="-mt-3 flex items-center justify-between gap-3 text-sm noscript:hidden" data-testid="chat-order-copy"><span className="text-muted-foreground">Rincian ini untuk chat pembeli</span><CopyButton key={summary} daily value={summary} label="rincian" /></div>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending} aria-busy={pending || undefined} className="max-sm:h-11 max-sm:w-full">{pending ? "Sebentar…" : replaces ? "Simpan perubahan" : "Catat pesanan"}</Button>
        {/* After the save button: Enter in a field presses the first one. */}
        <Button type="submit" name="step" value="hitung" formNoValidate variant="outline" disabled={pending} className={cn("max-sm:h-11 max-sm:w-full", !open && "hidden noscript:inline-flex")}>Hitung total</Button>
      </div>
    </form>
  );
}
