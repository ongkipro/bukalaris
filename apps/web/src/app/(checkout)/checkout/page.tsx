import { BuyerFrame } from "@/components/buyer-frame";
import { Notice } from "@/components/notice";
import { cartCsrfToken } from "@/lib/auth-csrf";
import { CsrfField } from "@/lib/auth-csrf-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Pixels } from "@/components/pixels/pixels";
import { SignalEvent } from "@/components/pixels/runtime";
import { rupiah } from "@/lib/format";
import { signalsFor } from "@/lib/signals";
import { buyerLogo, checkoutCart, clientIp } from "@/lib/storefront";
import { buyerCodFee, checkoutPaymentChannels, checkoutShippingOptions, checkoutSummary, codFeeLabel, db, DomainError, feeLabel, type CodFeeTerms, formatShippingQuote, searchDestinationAreas, type Area, type FeeSchedule, type PaymentChannel, type ShippingOption } from "@bukalaris/db";
import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { submitCheckout } from "./actions";
import { CaptureProgress } from "./capture-progress";
import { VoucherField } from "./voucher-field";

const optionClass =
  "flex cursor-pointer items-center gap-3 rounded-lg border p-3 has-checked:border-foreground has-checked:bg-muted/40";
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/** The tab names the store the buyer is buying from, not the platform (UI-1, D-65; the store pages do the same since PR #62). */
export async function generateMetadata({ searchParams }: PageProps<"/checkout">): Promise<Metadata> {
  const ctx = await checkoutCart((await searchParams).store);
  return { title: ctx ? `Checkout — ${ctx.scope.storeName}` : "Checkout" };
}

/**
 * Hosted checkout. Step 1 (GET, works without JS): search the destination area through
 * the provider adapter and pick one (`?q=…&area=<id>`). Step 2: courier options quoted
 * server-side for that route, recipient data, payment, submit. Money never comes from the client.
 */
export default async function CheckoutPage({ searchParams }: PageProps<"/checkout">) {
  const sp = await searchParams;
  // The store comes from the URL only to pick which cart cookie to read; the cart row itself must belong to that active store.
  // On a store host only that host's store is served; the checkout host reads only a handed-off cart (T-103, `checkoutCart`).
  const ctx = await checkoutCart(sp.store);
  if (!ctx)
    return (
      <BuyerFrame>
        <p role="alert" className="rounded-lg border bg-background p-6">Toko tidak tersedia atau sedang tidak menerima pesanan.</p>
      </BuyerFrame>
    );
  const { scope, cartId, home } = ctx;
  const logo = await buyerLogo(scope.storeSlug);
  const found = await checkoutSummary(db(), cartId);
  const summary = found?.storeId === scope.storeId ? found : null;
  if (!summary)
    return (
      <BuyerFrame storeName={scope.storeName} home={home} logo={logo}>
        <section className="grid gap-3 rounded-xl border bg-background p-6">
          <p>Keranjang kosong atau sudah di-checkout.</p>
          {home && (
            <a href={home} className="inline-flex min-h-6 w-fit items-center rounded-sm py-1 text-sm underline underline-offset-4">
              Kembali ke toko
            </a>
          )}
        </section>
      </BuyerFrame>
    );
  if (summary.store.status !== "active")
    return (
      <BuyerFrame storeName={summary.store.name} logo={logo}>
        <p role="alert" className="rounded-lg border bg-background p-6">{summary.store.name} sedang tidak menerima pesanan.</p>
      </BuyerFrame>
    );

  const needsShipping = summary.hasPhysical;
  const hasDigital = summary.hasDigital;
  const physicalLines = summary.lines.filter((l) => l.productKind === "physical");
  const q = str(sp.q).trim();
  let results: Area[] = [];
  let searchError: string | undefined;
  if (needsShipping && q) {
    try {
      results = await searchDestinationAreas(q, undefined, scope, { clientIp: await clientIp() });
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      searchError = err.message;
    }
  }
  // The chosen area must be one of the current results, so its label is the provider's, not the URL's.
  const area = needsShipping ? (results.find((a) => a.id === str(sp.area)) ?? null) : null;
  let options: ShippingOption[] = [];
  let quoteError: string | undefined;
  if (needsShipping && area && summary.canShip) {
    try {
      ({ options } = await checkoutShippingOptions(scope, area.id, { lines: physicalLines, subtotal: summary.subtotal }, undefined, { clientIp: await clientIp() }));
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      quoteError = err.message;
    }
  }
  let channels: PaymentChannel[] = [];
  let schedule: FeeSchedule | null = null;
  let sellerBearsFee = false;
  let codFee: CodFeeTerms | null = null;
  let bankTransfer = false;
  let channelError: string | undefined;
  const formReady = !needsShipping || (area !== null && summary.canShip);
  if (formReady) {
    try {
      // T-106: the same function the order submit checks again (store's own AutoLaris key, switch, exclusions, locks, fee schedule).
      const methods = await checkoutPaymentChannels(db(), scope.storeId);
      ({ channels, schedule } = methods);
      sellerBearsFee = methods.account?.feeBearer === "seller";
      bankTransfer = methods.bankTransfer; // T-113: the store's own bank account, when listed and switched on (decision 36)
      codFee = methods.codFee; // T-107: a store on its own accounts states its COD fee before the buyer orders (decisions 17 and 18)
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      channelError = err.message;
    }
  }
  // T-111 (ADR-0016 decision 7): any digital line removes COD from the method list (and the server refuses it at submit).
  const codOffered = needsShipping && !hasDigital && options.some((o) => o.cod !== null);
  const defaultCourier = options.find((o) => codOffered && o.cod !== null) ?? options[0];
  const here = `/checkout?store=${encodeURIComponent(scope.storeSlug)}`;
  const signals = await signalsFor(scope.storeId);
  const pick = (id: string) => `${here}&q=${encodeURIComponent(q)}&area=${id}`;

  return (
    <BuyerFrame storeName={summary.store.name} home={home} logo={logo}>
    <div className="grid gap-6">
      <Pixels storeId={scope.storeId} />
      {signals && (
        <SignalEvent
          config={signals}
          store={scope.storeSlug}
          name="InitiateCheckout"
          eventId={`checkout:${cartId}`}
          items={summary.lines.map((l) => ({ id: l.variantCatalogId, quantity: l.quantity, price: l.price }))}
          value={summary.subtotal}
        />
      )}
      <h1 className="text-2xl font-semibold tracking-tight">Checkout</h1>
      <Notice error={str(sp.error) || undefined} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="ringkasan" className="rounded-xl border bg-background p-4 lg:sticky lg:top-6 lg:order-2">
          <h2 id="ringkasan" className="mb-2 font-medium">Ringkasan pesanan</h2>
          <ul className="divide-y text-sm">
            {summary.lines.map((l) => (
              <li key={l.variantId} className="flex justify-between gap-4 py-2">
                <span className="min-w-0">{l.productTitle} · {l.variantTitle} × {l.quantity}</span>
                <span className="shrink-0 tabular-nums">{rupiah(l.price * l.quantity)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex justify-between border-t pt-2 font-medium">
            <span>Subtotal</span>
            <span data-testid="subtotal" className="tabular-nums">{rupiah(summary.subtotal)}</span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {needsShipping ? "Ongkir ditambahkan sesuai kurir yang dipilih." : "Pesanan digital tanpa pengiriman fisik dan tanpa ongkir."}
          </p>
        </section>

        <div className="grid gap-6 lg:order-1">
          {needsShipping && (
            <section aria-labelledby="tujuan" className="grid gap-4 rounded-xl border bg-background p-4 sm:p-6">
              <h2 id="tujuan" className="font-medium">1. Area tujuan</h2>
              {!summary.canShip ? (
                <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                  Toko ini belum mengatur area pickup, jadi ongkir belum bisa dihitung dan pesanan belum bisa dibuat. Hubungi penjual.
                </p>
              ) : (
                <>
                  <form method="get" action="/checkout" className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                    <input type="hidden" name="store" value={scope.storeSlug} />
                    <div className="grid gap-2">
                      <Label htmlFor="q">Cari kelurahan, kecamatan atau kota tujuan</Label>
                      <Input id="q" name="q" type="search" defaultValue={q} minLength={3} required placeholder="mis. Menteng" autoComplete="off" />
                    </div>
                    <Button type="submit" variant="outline">Cari area</Button>
                  </form>
                  {searchError && <p role="alert" className="text-sm text-destructive">{searchError}</p>}
                  {q && !searchError && !area && (
                    <ul aria-label="Hasil pencarian area" className="grid gap-2">
                      {results.length === 0 && <li className="text-sm text-muted-foreground">Area tidak ditemukan. Coba nama kecamatan atau kota.</li>}
                      {results.map((a) => (
                        <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                          <span>{a.label}</span>
                          <a href={pick(a.id)} className={buttonVariants({ size: "sm" })} aria-label={`Pilih ${a.label}`}>Pilih</a>
                        </li>
                      ))}
                    </ul>
                  )}
                  {area && (
                    <p className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm" data-testid="destination-area">
                      <span><span className="text-muted-foreground">Dikirim ke:</span> {area.label}</span>
                      <a href={`${here}&q=${encodeURIComponent(q)}`} className="inline-flex min-h-6 items-center rounded-sm px-1 underline underline-offset-4">Ubah</a>
                    </p>
                  )}
                </>
              )}
            </section>
          )}

          {formReady && (
            <form action={submitCheckout} className="grid gap-6 rounded-xl border bg-background p-4 sm:p-6">
              <CsrfField token={await cartCsrfToken(scope)} />
              {/* Same key across double-clicks/resubmits of this render: the server returns the same order. */}
              <input type="hidden" name="idempotencyKey" value={randomUUID()} />
              <input type="hidden" name="store" value={scope.storeSlug} />
              {needsShipping && area && (
                <>
                  <input type="hidden" name="q" value={q} />
                  <input type="hidden" name="destinationAreaId" value={area.id} />
                  <input type="hidden" name="destinationAreaLabel" value={area.label} />
                  {/* The fees shown below: the server refuses the order when the courier or its price changed meanwhile (never a price source). */}
                  {options.length > 0 && <input type="hidden" name="shippingQuote" value={formatShippingQuote(options)} />}
                </>
              )}
              <CaptureProgress store={scope.storeSlug} />
              {needsShipping && (
                <fieldset className="grid gap-2">
                  <legend className="mb-2 font-medium">2. Kurir</legend>
                  {quoteError && <p role="alert" className="text-sm text-destructive">{quoteError}</p>}
                  {!quoteError && options.length === 0 && (
                    <p role="alert" className="text-sm text-destructive">Belum ada kurir yang melayani area ini. Coba area lain.</p>
                  )}
                  {options.map((o) => (
                    <label key={o.courier} className={`${optionClass} flex-wrap sm:flex-nowrap`}>
                      <input type="radio" name="courier" value={o.courier} defaultChecked={o.courier === defaultCourier?.courier} required />
                      <span className="min-w-0 flex-1">
                        {o.label}
                        {o.etd && <span className="block text-xs text-muted-foreground">Estimasi {o.etd.replace(/\bdays?\b/gi, "hari")}</span>}
                      </span>
                      {/* Below 640 px the prices take their own row under the name (aligned with it), so a long courier name is not squeezed. */}
                      <span className="w-full pl-7 text-sm tabular-nums sm:w-auto sm:pl-0 sm:text-right">
                        <span className="block">Transfer {rupiah(o.prepaid.buyerFee)}</span>
                        <span className="block text-xs text-muted-foreground">{hasDigital ? "COD tidak tersedia (produk digital)" : o.cod ? `COD ${rupiah(o.cod.buyerFee)}` : "Tidak melayani COD"}</span>
                        {!hasDigital && o.cod && buyerCodFee(codFee, summary.subtotal, summary.subtotal + o.cod.buyerFee) > 0 && (
                          // T-107 review minor 1: the exact COD fee and the total the courier collects, before the order exists (without a voucher; the preview below adds it).
                          <span className="block text-xs text-muted-foreground" data-testid={`cod-fee-${o.courier}`}>
                            + biaya COD {rupiah(buyerCodFee(codFee, summary.subtotal, summary.subtotal + o.cod.buyerFee))} · total COD {rupiah(summary.subtotal + o.cod.buyerFee + buyerCodFee(codFee, summary.subtotal, summary.subtotal + o.cod.buyerFee))}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
              <fieldset className="grid gap-4">
                <legend className="mb-2 font-medium">{needsShipping ? "3. Data penerima" : "1. Data pembeli"}</legend>
                <p id="capture-notice" data-testid="capture-notice" role="note" className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
                  Nama, nomor HP, email{needsShipping ? ", dan alamat" : ""} yang Anda ketik di sini disimpan sementara (paling lama 30 hari) agar {summary.store.name} dapat menghubungi Anda jika pesanan belum selesai. Data ini tidak dibagikan ke platform iklan.
                </p>
                <div className="grid gap-2">
                  <Label htmlFor="buyerName">Nama</Label>
                  <Input id="buyerName" name="buyerName" autoComplete="name" required minLength={2} maxLength={120} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="buyerPhone">Nomor HP</Label>
                  <Input id="buyerPhone" name="buyerPhone" type="tel" autoComplete="tel" inputMode="tel" required pattern="\+?[0-9]{8,15}" aria-describedby="phone-help" />
                  <p id="phone-help" className="text-xs text-muted-foreground">Angka saja, 8–15 digit. Penjual menghubungi nomor ini untuk konfirmasi.</p>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="buyerEmail">
                    Email {!hasDigital && <span className="font-normal text-muted-foreground">(opsional)</span>}
                  </Label>
                  <Input id="buyerEmail" name="buyerEmail" type="email" autoComplete="email" inputMode="email" required={hasDigital} maxLength={254} aria-describedby="email-help" />
                  <p id="email-help" className="text-xs text-muted-foreground">
                    {hasDigital ? "Wajib untuk pesanan produk digital: tautan status pesanan dikirim ke email ini." : "Untuk menerima status pesanan dan nomor resi lewat email."}
                  </p>
                </div>
                {needsShipping && area && (
                  <div className="grid gap-2">
                    <Label htmlFor="shippingAddress">Alamat lengkap</Label>
                    <Textarea id="shippingAddress" name="shippingAddress" autoComplete="street-address" required minLength={10} maxLength={500} rows={3} aria-describedby="address-help" />
                    <p id="address-help" className="text-xs text-muted-foreground">Nama jalan, nomor rumah, RT/RW dan patokan di {area.label.split(",")[0]}.</p>
                  </div>
                )}
              </fieldset>
              <fieldset className="group/pay grid gap-2">
                <legend className="mb-2 font-medium">{needsShipping ? "4. Pembayaran" : "2. Pembayaran"}</legend>
                {codOffered && (
                  <label className={optionClass}>
                    <input type="radio" name="paymentMethod" value="cod" defaultChecked required />
                    <span className="flex-1">
                      Bayar di tempat (COD)
                      <span className="block text-xs text-muted-foreground">Penjual mengonfirmasi pesanan lewat telepon/WA sebelum dikirim.</span>
                      {codFee && <span className="block text-xs text-muted-foreground" data-testid="cod-fee-label">{codFeeLabel(codFee)}</span>}
                    </span>
                  </label>
                )}
                <label className={optionClass}>
                  <input type="radio" name="paymentMethod" value="manual_transfer" defaultChecked={!codOffered && channels.length > 0} disabled={channels.length === 0} required />
                  {/* Buyer screens name the payment channels themselves, never the platform or the provider (doc 11, ADR-0013 section 8). */}
                  <span className="flex-1">
                    Bayar online
                    <span className="block text-xs text-muted-foreground">{channels.length > 0 ? "Pilih metodenya di bawah. Instruksi pembayaran tampil setelah pesanan dibuat." : (channelError ?? "Belum tersedia untuk toko ini.")}</span>
                  </span>
                </label>
                {/* T-145: the online methods belong to "Bayar online": hidden while COD or bank transfer is chosen, so none of them reads as chosen
                    beside it. Pure CSS (:has); a browser without :has shows them as before, and the server ignores the channel of another method.
                    In a Tailwind arbitrary value "_" means a space, so the value's underscore is escaped. */}
                {channels.length > 0 && (
                  <fieldset className="ml-3 grid gap-2 border-l-2 pl-3 group-has-[input[name=paymentMethod]:not([value=manual\_transfer]):checked]/pay:hidden sm:ml-4 sm:pl-4" aria-label="Metode pembayaran online">
                    <legend className="mb-1 text-sm text-muted-foreground">Pilih metode jika membayar online</legend>
                    {channels.map((c, i) => (
                      <label key={c.code} className={optionClass}>
                        <input type="radio" name="paymentChannel" value={c.code} defaultChecked={i === 0} />
                        <span className="min-w-0 flex-1">
                          {c.name}
                          <span className="block text-xs text-muted-foreground">{sellerBearsFee ? "Tanpa biaya layanan tambahan" : schedule ? feeLabel(schedule, c.code) : null}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}
                {bankTransfer && (
                  <label className={optionClass}>
                    <input type="radio" name="paymentMethod" value="bank_transfer" defaultChecked={!codOffered && channels.length === 0} required />
                    <span className="flex-1">
                      Transfer bank ke rekening penjual
                      <span className="block text-xs text-muted-foreground">Nomor rekening dan total yang harus ditransfer tampil setelah pesanan dibuat. Pesanan diproses setelah penjual mengonfirmasi dana masuk.</span>
                    </span>
                  </label>
                )}
                {hasDigital && <p className="text-xs text-muted-foreground" data-testid="cod-disabled-digital">COD tidak tersedia karena keranjang berisi produk digital.</p>}
                {!hasDigital && !codOffered && options.length > 0 && <p className="text-xs text-muted-foreground">COD tidak tersedia untuk area ini.</p>}
                <p className="text-xs text-muted-foreground" data-testid="payee-notice">
                  Pembayaran pesanan ini diterima langsung oleh {summary.store.name}; Bukalaris hanya menyediakan platform dan catatan transaksi.
                </p>
              </fieldset>
              <VoucherField step={needsShipping ? 5 : 3} needsShipping={needsShipping} />
              <fieldset className="grid gap-2">
                <legend className="mb-2 font-medium">{needsShipping ? "6. Kode afiliasi" : "4. Kode afiliasi"}</legend>
                <Label htmlFor="affiliateCode">Kode afiliasi (opsional)</Label>
                <Input id="affiliateCode" name="affiliateCode" autoComplete="off" autoCapitalize="characters" maxLength={64} aria-describedby="affiliate-help" />
                <p id="affiliate-help" className="text-xs text-muted-foreground">Kode yang tidak dikenal atau sudah tidak berlaku tidak menghalangi pesanan.</p>
              </fieldset>
              <p className="text-sm text-muted-foreground">{needsShipping ? "Harga, stok dan ongkir dihitung ulang saat pesanan dibuat." : "Harga dan stok dihitung ulang saat pesanan dibuat."}</p>
              <Button type="submit" size="lg" className="h-11 text-base sm:justify-self-start sm:px-8" disabled={(needsShipping && options.length === 0) || (!codOffered && channels.length === 0 && !bankTransfer)}>
                Buat pesanan
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
    </BuyerFrame>
  );
}
