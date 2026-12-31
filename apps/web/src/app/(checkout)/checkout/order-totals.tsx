"use client";

import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { rupiah } from "@/lib/format";
import type { CheckoutTotal, CheckoutTotals } from "@bukalaris/db";
import { ChevronDownIcon, XIcon } from "lucide-react";
import { createContext, use, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { previewVoucher } from "./actions";
import { Field } from "./field";
import { ORDER_FORM } from "./forms";

type Choice = { courier: string | null; courierLabel: string; cod: boolean };
type State = {
  needsShipping: boolean;
  /** Goods before any discount, and the running flash prices' part: what is known before a courier is chosen. */
  goods: { subtotal: number; flashOff: number; count: number };
  choice: Choice;
  shown: CheckoutTotal | null;
  problem: string | null;
  /** COD is chosen and the page runs JavaScript: a courier without COD cannot be picked. */
  lockNoCod: boolean;
  /** The courier was changed because the buyer chose COD, and why. */
  follow: string | null;
  code: string;
  hasVoucher: boolean;
  note: { text: string; error: boolean } | null;
  pending: boolean;
  apply: () => void;
  edit: (value: string) => void;
};
const Totals = createContext<State | null>(null);
const useTotals = () => use(Totals)!;

/**
 * The one total of the page, shared by the summary and the end of the form. Every amount comes from the server's own calculation: `totals` holds
 * each courier and payment choice before a voucher, a voucher replaces the chosen one. The browser never adds an order up. The first render is
 * complete without JavaScript; the submit validates the code and recalculates again.
 */
export function OrderTotals({ needsShipping, goods, totals, totalsError, initial, children }: { needsShipping: boolean; goods: State["goods"]; totals: CheckoutTotals | null; totalsError?: string; initial: Choice; children: ReactNode }) {
  const request = useRef(0);
  const [choice, setChoice] = useState<Choice>(initial);
  const [ready, setReady] = useState(false);
  const [follow, setFollow] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [applied, setApplied] = useState<CheckoutTotal | null>(null);
  const [note, setNote] = useState<State["note"]>(null);
  const [pending, start] = useTransition();
  const hasVoucher = applied !== null;

  // Another area or cart brings new totals: a voucher total of the old ones is gone. Compared by content, because every server action of the
  // page (the quiet capture of the contact fields too) renders it again with equal totals in a new object.
  const now = JSON.stringify(totals);
  const [seen, setSeen] = useState(now);
  if (seen !== now) {
    setSeen(now);
    setChoice(initial);
    setFollow(null);
    setApplied(null);
    if (applied) setNote({ text: "Pilihanmu berubah. Terapkan voucher lagi untuk melihat total yang baru.", error: false });
  }

  useEffect(() => {
    const form = document.getElementById(ORDER_FORM) as HTMLFormElement | null;
    if (!form) return;
    const sync = () => {
      const pay = form.querySelector<HTMLInputElement>('input[name="paymentMethod"]:checked');
      const c = form.querySelector<HTMLInputElement>('input[name="courier"]:checked');
      setChoice({ courier: c?.value ?? null, courierLabel: c?.dataset.courierLabel ?? "", cod: pay ? pay.value === "cod" : initial.cod });
    };
    // COD and a courier without it cannot go together (the server refuses the order). COD stays chosen and the courier moves, with the reason
    // (D-132). Read from the rows, not the totals: those are missing while the cart itself is refused. Moved before the row is disabled: a
    // disabled radio would not be sent. Without JavaScript nothing is locked, the row says it and the server refuses the pair.
    const settle = () => {
      const c = form.querySelector<HTMLInputElement>('input[name="courier"]:checked');
      const cod = form.querySelector<HTMLInputElement>('input[name="paymentMethod"][value="cod"]:checked');
      if (!c || !cod || !c.dataset.noCod) return null;
      const other = [...form.querySelectorAll<HTMLInputElement>('input[name="courier"]:enabled')].find((o) => o.value === initial.courier && !o.dataset.noCod);
      if (!other) return null;
      other.checked = true;
      return `${c.dataset.courierLabel} tidak melayani COD, jadi kurir diganti ke ${other.dataset.courierLabel}.`;
    };
    // A voucher total belongs to one courier, payment method and phone number: any change of those makes it stale.
    const change = (e: Event) => {
      const { name } = e.target as HTMLInputElement;
      if (name === "courier" || name === "paymentMethod") setFollow(settle());
      sync();
      if (!["courier", "paymentMethod", "buyerPhone"].includes(name)) return;
      request.current++;
      if (hasVoucher) setNote({ text: "Pilihanmu berubah. Terapkan voucher lagi untuk melihat total yang baru.", error: false });
      setApplied(null);
    };
    // A browser can bring back an older choice of the buyer on reload.
    const restored = settle();
    if (restored) setFollow(restored);
    sync();
    setReady(true);
    form.addEventListener("change", change);
    return () => form.removeEventListener("change", change);
  }, [initial.cod, initial.courier, hasVoucher, now]);

  const apply = () => {
    const form = document.getElementById(ORDER_FORM) as HTMLFormElement | null;
    if (!form || !code.trim()) return;
    const data = new FormData(form);
    const id = ++request.current;
    start(async () => {
      const r = await previewVoucher(data);
      if (id !== request.current) return; // the choice or the code changed while the server was calculating
      if ("error" in r) {
        setApplied(null);
        setNote({ text: r.error, error: true });
      } else {
        setApplied(r);
        setNote({ text: "Voucher diterapkan.", error: false });
      }
    });
  };
  const edit = (value: string) => {
    request.current++;
    setCode(value);
    setApplied(null);
    setNote(null);
  };

  const option = choice.courier === null ? undefined : totals?.couriers[choice.courier];
  const base = !totals ? null : !needsShipping ? totals.digital : option ? (choice.cod ? option.cod : option.prepaid) : null;
  const problem = totalsError ?? (needsShipping && choice.cod && option && option.cod === null ? `${choice.courierLabel} tidak melayani COD. Pilih kurir lain atau ganti metode pembayaran.` : null);
  return <Totals value={{ needsShipping, goods, choice, shown: problem ? null : (applied ?? base), problem, lockNoCod: ready && choice.cod, follow, code, hasVoucher, note, pending, apply, edit }}>{children}</Totals>;
}

/** The radio of one courier. `off`: never selectable here (COD is the only way to pay and this courier has none). */
export function CourierRadio({ noCod, off, label, ...input }: { value: string; defaultChecked: boolean; noCod: boolean; off: boolean; label: string }) {
  const { lockNoCod } = useTotals();
  return <input type="radio" name="courier" {...input} disabled={off || (noCod && lockNoCod)} data-courier-label={label} data-no-cod={noCod || undefined} required className="size-4 shrink-0" />;
}

const payable = ({ shown, goods }: State) => shown?.total ?? goods.subtotal - goods.flashOff;

function Amounts() {
  const { shown, goods, needsShipping, choice } = useTotals();
  const goodsDiscount = shown?.goodsDiscount ?? goods.flashOff;
  return (
    <>
      <Row label="Subtotal" extra={`· ${goods.count} barang`} value={rupiah(goods.subtotal)} />
      {goodsDiscount > 0 && <Row label="Diskon barang" value={`−${rupiah(goodsDiscount)}`} good />}
      <Row label="Ongkir" extra={shown && needsShipping ? choice.courierLabel : ""} value={!needsShipping ? "Tanpa ongkir" : shown ? rupiah(shown.shipping + shown.shippingDiscount) : "Belum dihitung"} />
      {shown && shown.shippingDiscount > 0 && <Row label="Diskon ongkir" value={`−${rupiah(shown.shippingDiscount)}`} good />}
      {shown && shown.codFee > 0 && <Row label="Biaya COD" value={rupiah(shown.codFee)} />}
    </>
  );
}
function Row({ label, extra, value, good }: { label: string; extra?: string; value: string; good?: boolean }) {
  const testId = { Subtotal: "subtotal", "Diskon barang": "goods-discount", "Diskon ongkir": "shipping-discount", "Biaya COD": "promo-cod-fee" }[label];
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="min-w-0 break-words text-muted-foreground">{label} {extra}</dt>
      <dd data-testid={testId} className={`shrink-0 font-medium tabular-nums ${good ? "text-success" : ""}`}>{value}</dd>
    </div>
  );
}

/** What a COD buyer hands to the courier, with the fee in it, before the order exists (T-107). Follows the courier and the voucher. */
export function CodDue({ id, className }: { id: string; className: string }) {
  const { shown, choice } = useTotals();
  const due = choice.cod ? shown : null;
  return (
    <p id={id} className={className} data-testid="cod-due">
      {due ? <>Siapkan <span className="font-semibold text-foreground tabular-nums">{rupiah(due.total)}</span> tunai untuk kurir{due.codFee > 0 && <>, termasuk biaya COD {rupiah(due.codFee)}</>}.</> : "Bayar tunai ke kurir saat paket tiba."} Penjual menghubungimu dulu sebelum mengirim.
    </p>
  );
}

/** The recessed column; on phones a bar with the total that opens it (a checkbox, so it works without JavaScript). `items` are the cart lines. */
export function Summary({ items }: { items: ReactNode }) {
  const t = useTotals();
  const { choice, shown, code, hasVoucher, note, pending, apply, edit, needsShipping } = t;
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="group/summary">
      <label className="-mx-4 flex min-h-14 cursor-pointer items-center gap-2 px-4 py-3 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring sm:-mx-6 sm:px-6 md:hidden">
        <input id="checkout-summary-toggle" type="checkbox" className="sr-only" />
        <span className="text-sm font-medium text-primary">Lihat ringkasan pesanan</span>
        <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-primary transition-transform group-has-[label>input:checked]/summary:rotate-180" />
        <span className="ml-auto text-lg font-semibold tabular-nums">{rupiah(payable(t))}</span>
      </label>
      <h2 className="text-base font-semibold max-md:sr-only">Ringkasan pesanan</h2>
      <div className="hidden pb-5 group-has-[label>input:checked]/summary:block md:block md:pb-0">
        <div className="pt-4 md:pt-5">{items}</div>
        <div data-testid="checkout-estimate">
          <dl className="mt-5 grid gap-2 border-t pt-4 text-sm"><Amounts /></dl>
          <div className="mt-4 grid gap-3 border-t pt-4">
            <div>
              <div className="flex gap-2">
                <Field
                  ref={input}
                  form={ORDER_FORM}
                  id="voucherCode"
                  name="voucherCode"
                  label="Kode voucher"
                  value={code}
                  onChange={(e) => edit(e.currentTarget.value)}
                  autoComplete="off"
                  autoCapitalize="characters"
                  maxLength={64}
                  className="min-w-0 flex-1"
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    apply();
                  }}
                />
                {hasVoucher ? (
                  <Button type="button" variant="outline" className="h-12 shrink-0 px-3.5" onClick={() => { edit(""); input.current?.focus(); }}><XIcon data-icon="inline-start" />Hapus<span className="sr-only"> voucher</span></Button>
                ) : (
                  <Button type="button" variant="outline" className="h-12 shrink-0 px-3.5" onClick={apply} disabled={pending || !code.trim()}>{pending ? "Memeriksa…" : <>Terapkan<span className="sr-only"> voucher</span></>}</Button>
                )}
              </div>
              <div aria-live="polite" data-testid="voucher-result" className="text-xs">
                {note ? <p role={note.error ? "alert" : undefined} className={`mt-1.5 ${note.error ? "text-destructive" : hasVoucher ? "text-success" : "text-muted-foreground"}`}>{note.text}</p>
                  : code.trim() ? <p className="mt-1.5 text-muted-foreground">{needsShipping ? "Isi nomor HP dan pilih kurir, lalu tekan Terapkan." : "Isi nomor HP, lalu tekan Terapkan."}</p> : null}
              </div>
            </div>
          </div>
          <p className="mt-4 flex items-baseline justify-between gap-4 border-t pt-4">
            <span className="font-medium">{shown && choice.cod ? "Bayar ke kurir (COD)" : "Total"}</span>
            <span className="text-2xl font-semibold tabular-nums" data-testid="promo-total">{rupiah(payable(t))}</span>
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * The end of the form: on phones the parts of the total, and a bar with the total and the button that stays at the bottom of the screen for the whole
 * form (T-216, D-114). The pieces are items of the form itself, a flex column, so the bar can stick along all of it. `submit`: false when no order can be
 * placed; `form` sends an incomplete order to the area search instead.
 */
export function OrderEnd({ submit, form, cart }: { submit: boolean; form?: string; cart?: string }) {
  const t = useTotals();
  const cod = t.shown && t.choice.cod;
  return (
    <>
      <section aria-labelledby="rincian" className="md:hidden">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 id="rincian" className="text-base font-semibold tracking-tight">Rincian pembayaran</h2>
          <button
            type="button"
            onClick={() => {
              const toggle = document.getElementById("checkout-summary-toggle") as HTMLInputElement | null;
              if (toggle && !toggle.checked) toggle.click();
              const field = document.getElementById("voucherCode");
              const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
              field?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
              field?.focus({ preventScroll: true });
            }}
            className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline [@media(scripting:none)]:hidden"
          >
            {t.hasVoucher ? "Ubah voucher" : "Punya kode voucher?"}
          </button>
        </div>
        <dl className="grid gap-2 text-sm"><Amounts /></dl>
      </section>
      {cart && <a href={cart} className="mx-auto flex min-h-11 w-fit items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-primary md:order-last md:-mt-4">Kembali ke keranjang</a>}
      <div data-order-bar className="sticky bottom-0 z-20 -mx-4 border-t bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgb(0_0_0/0.06)] sm:-mx-6 sm:px-6 md:static md:mx-0 md:border-0 md:p-0 md:shadow-none">
        <div aria-live="polite">{t.problem && <p role="alert" className="mb-3 text-sm text-destructive">{t.problem}</p>}{!t.problem && t.follow && <p className="mb-3 text-sm" data-testid="choice-follow">{t.follow}</p>}</div>
        {t.code.trim() && !t.hasVoucher && <p className="mb-3 text-sm text-muted-foreground">Kode voucher belum diterapkan, jadi potongannya belum masuk total ini.</p>}
        <div className="flex items-center gap-4">
          <p className="min-w-0 flex-1 md:hidden">
            <span className="block text-xs text-muted-foreground">{cod ? "Bayar ke kurir (COD)" : `Total (${t.goods.count} barang)`}</span>
            <span className="block text-lg leading-6 font-semibold tabular-nums">{rupiah(payable(t))}</span>
            {!t.shown && t.needsShipping && <span className="block text-xs text-muted-foreground">Belum termasuk ongkir</span>}
          </p>
          <SubmitButton form={form} size="lg" pendingText="Membuat pesanan…" className="h-12 shrink-0 px-6 text-base font-semibold md:w-full" disabled={!submit}>Buat pesanan</SubmitButton>
        </div>
      </div>
    </>
  );
}
