import { StoreWayOut } from "@/components/store-way-out";
import { BuyerFrame } from "@/components/buyer-frame";
import { Notice } from "@/components/notice";
import { findAreas } from "@/lib/area-search";
import { cartCsrfToken } from "@/lib/auth-csrf";
import { CsrfField } from "@/lib/auth-csrf-form";
import { buttonVariants } from "@/components/ui/button";
import { Pixels } from "@/components/pixels/pixels";
import { StoreImage } from "@/app/(storefront)/s/[store]/(shop)/_components/store-image";
import { addToCartSignal } from "@/components/pixels/add-to-cart";
import { SignalEvent } from "@/components/pixels/runtime";
import { VisitCounter } from "@/components/visit-counter";
import { rupiah, tanggalIso } from "@/lib/format";
import { signalsFor } from "@/lib/signals";
import { buyerMedia, buyerStore, checkoutCart, clientIp } from "@/lib/storefront";
import { checkoutPaymentChannels, checkoutShippingOptions, checkoutSummary, checkoutTotals, type CheckoutTotals, coverImages, db, DomainError, feeLabel, flashPrices, gatewayEnabled, formatShippingQuote, reopensOn, AREA_SEARCH_CAP, areaPlace, districtAreas, type Area, type FeeSchedule, type PaymentChannel, type ShippingOption } from "@bukalaris/db";
import { ChevronDownIcon, ShoppingBagIcon, StoreIcon } from "lucide-react";
import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { submitCheckout } from "./actions";
import { CaptureProgress } from "./capture-progress";
import { CheckoutFrame } from "./checkout-frame";
import { Field } from "./field";
import { CodDue, CourierRadio, OrderEnd, OrderTotals, Summary } from "./order-totals";
import { AreaPicker } from "./area-picker";
import { AREA_FORM, ORDER_FORM } from "./forms";
import { RetryQuote } from "./retry-quote";

/** One frame around the choices of a step, a line between them; the chosen row carries the outline (D-89). */
const optionList = "divide-y rounded-lg border";
const optionRow =
  "group/row relative flex cursor-pointer items-center gap-3 px-4 py-3.5 text-sm transition-colors hover:bg-muted/60 has-checked:z-10 has-checked:border-transparent has-checked:bg-accent has-checked:outline-1 has-checked:outline-primary has-disabled:cursor-not-allowed has-disabled:text-muted-foreground has-disabled:hover:bg-transparent";
/** The outer corners follow the frame, so the blue outline of the chosen row lies on it instead of being cut by it. */
const cornersOfRow = "first:rounded-t-[calc(var(--radius-lg)-1px)] last:rounded-b-[calc(var(--radius-lg)-1px)]";
const cornersOfMethod = "group-first/method:rounded-t-[calc(var(--radius-lg)-1px)] group-last/method:not-has-checked:rounded-b-[calc(var(--radius-lg)-1px)]";
const legend = "mb-3 text-base font-semibold tracking-tight md:text-lg";
/** What a payment method asks of the buyer, under the chosen one only. A browser without `:has` shows it for every method. */
const chosenNote = "border-t border-border/70 bg-muted/40 px-4 py-3 text-sm text-muted-foreground group-last/method:rounded-b-[calc(var(--radius-lg)-1px)] group-not-has-checked/method:hidden";
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/** The tab names the store the buyer is buying from, not the platform (UI-1, D-65; the store pages do the same since PR #62). */
export async function generateMetadata({ searchParams }: PageProps<"/checkout">): Promise<Metadata> {
  const ctx = await checkoutCart((await searchParams).store);
  return { title: ctx ? `Checkout — ${ctx.scope.storeName}` : "Checkout" };
}

/**
 * Hosted checkout, one page (D-89): contact, address, courier, payment. The destination is two GET steps (`?q=…&kec=<id>&area=<id>`): the server searches
 * the kecamatan, lists its kelurahan and quotes the couriers of the chosen one. With JavaScript it happens in place while the buyer types (`AreaPicker`); without it
 * the same links and form load the page. Money never comes from the client.
 */
export default async function CheckoutPage({ searchParams }: PageProps<"/checkout">) {
  const sp = await searchParams;
  // The store comes from the URL only to pick which cart cookie to read; the cart row itself must belong to that active store.
  // On a store host only that host's store is served; the checkout host reads only a handed-off cart (T-103, `checkoutCart`).
  const ctx = await checkoutCart(sp.store);
  if (!ctx)
    return (
      <BuyerFrame narrow>
        <section role="alert" className="grid justify-items-center gap-3 py-10 text-center">
          <span aria-hidden className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
            <StoreIcon className="size-6" />
          </span>
          <h1 className="text-xl font-semibold tracking-tight">Toko tidak tersedia</h1>
          <p className="max-w-sm text-sm text-muted-foreground">Toko tidak tersedia atau sedang tidak menerima pesanan.</p>
        </section>
      </BuyerFrame>
    );
  const { scope, cartId, home } = ctx;
  const { logo, whatsapp } = await buyerStore(scope.storeSlug);
  const found = await checkoutSummary(db(), cartId);
  const summary = found?.storeId === scope.storeId ? found : null;
  if (!summary)
    return (
      <BuyerFrame storeName={scope.storeName} home={home} logo={logo} narrow>
        <section className="grid justify-items-center gap-3 py-10 text-center">
          <span aria-hidden className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
            <ShoppingBagIcon className="size-6" />
          </span>
          <h1 className="text-xl font-semibold tracking-tight">Keranjang kosong</h1>
          <p className="max-w-sm text-sm text-muted-foreground">Keranjang kosong atau sudah di-checkout.</p>
          {home && (
            <a href={home} className={buttonVariants({ className: "mt-1 h-11 px-5" })}>
              Kembali ke toko
            </a>
          )}
        </section>
      </BuyerFrame>
    );
  const { closedUntil } = summary.store;
  if (summary.store.status !== "active" || closedUntil)
    return (
      <BuyerFrame storeName={summary.store.name} logo={logo} narrow>
        <section role="alert" className="grid justify-items-center gap-3 py-10 text-center">
          <span aria-hidden className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
            <StoreIcon className="size-6" />
          </span>
          <h1 className="text-xl font-semibold tracking-tight">Toko sedang tutup</h1>
          <p className="max-w-sm text-sm text-muted-foreground">
            {closedUntil ? `${summary.store.name} tutup sampai ${tanggalIso(closedUntil)}. Kamu bisa pesan lagi mulai ${tanggalIso(reopensOn(closedUntil))}; isi keranjangmu tetap tersimpan.` : `${summary.store.name} sedang tidak menerima pesanan.`}
          </p>
          {closedUntil && home && <a href={home} className={buttonVariants({ variant: "outline", className: "mt-1 h-11 px-5" })}>Kembali ke toko</a>}
        </section>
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
      results = await findAreas(scope, q, { clientIp: await clientIp() });
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      searchError = err.message;
    }
  }
  // The kecamatan (`kec`: any of its areas) comes from the current results and the area from that kecamatan, so the label is the provider's, not the URL's.
  const anchor = results.find((a) => a.id === str(sp.kec)) ?? results.find((a) => a.id === str(sp.area));
  const district = anchor ? await districtAreas(anchor, results, scope, { clientIp: await clientIp() }) : null;
  const villages = district?.areas ?? [];
  const area = (district?.complete && villages.length === 1 ? villages[0] : villages.find((a) => a.id === str(sp.area))) ?? null;
  let options: ShippingOption[] = [];
  let quoteError: string | undefined;
  let retryQuote = false; // only where asking again can help: a store that is not ready stays so
  if (needsShipping && area && summary.canShip) {
    try {
      ({ options } = await checkoutShippingOptions(scope, area.id, { lines: physicalLines, subtotal: summary.subtotal }, undefined, { clientIp: await clientIp() }));
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      quoteError = err.message;
      retryQuote = err.code === "provider" || err.code === "rate_limited";
    }
  }
  // Every amount the page states comes from the submit's own calculation (flash prices, automatic free shipping, COD fee).
  let totals: CheckoutTotals | null = null;
  let totalsError: string | undefined;
  if (!needsShipping || options.length > 0) {
    try {
      totals = await checkoutTotals(scope, summary.lines, options);
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      totalsError = err.message;
    }
  }
  let channels: PaymentChannel[] = [];
  let schedule: FeeSchedule | null = null;
  let sellerBearsFee = false;
  let bankTransfer = false;
  let uniqueCode = false;
  let channelError: string | undefined;
  const formReady = !needsShipping || (area !== null && summary.canShip);
  if (formReady) {
    try {
      // T-106: the same function the order submit checks again (store's own AutoLaris key, switch, exclusions, locks, fee schedule).
      const methods = await checkoutPaymentChannels(db(), scope.storeId);
      ({ channels, schedule } = methods);
      sellerBearsFee = methods.account?.feeBearer === "seller";
      uniqueCode = methods.uniqueCode;
      bankTransfer = methods.bankTransfer; // T-113: the store's own bank account, when listed and switched on (decision 36)
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      channelError = err.message;
    }
  }
  // T-111 (ADR-0016 decision 7): any digital line removes COD from the method list (and the server refuses it at submit).
  const hasGateway = gatewayEnabled();
  const codOffered = needsShipping && !hasDigital && options.some((o) => o.cod !== null);
  const prepaidOffered = channels.length > 0 || bankTransfer;
  // Where COD is the only way to pay, a courier without it is listed with the reason but cannot be chosen, and no transfer price is shown.
  const codOnly = codOffered && !prepaidOffered;
  const defaultCourier = options.find((o) => codOffered && o.cod !== null) ?? options[0];
  const here = `/checkout?store=${encodeURIComponent(scope.storeSlug)}`;
  const signals = await signalsFor(scope.storeId);
  const ids = summary.lines.map((l) => l.productId);
  const [media, covers, flash] = await Promise.all([buyerMedia(scope.storeSlug), coverImages(scope, ids), flashPrices(scope, ids)]);
  const addedLine = summary.lines.find((l) => str(sp.added).startsWith(`${l.variantId}:`));
  const priceOf = (l: { variantId: number; price: number }) => Math.min(flash.get(l.variantId)?.salePrice ?? l.price, l.price); // the lowest price holds, as in the order (T-213)
  // A cart with more units than the sale has left is refused, by the total below and by the order; no saving is claimed for it here.
  const flashOff = totalsError ? 0 : summary.lines.reduce((n, l) => n + (l.price - priceOf(l)) * l.quantity, 0);
  const cartHref = home === undefined || /^https?:/.test(home) ? undefined : `${home.replace(/\/$/, "")}/keranjang`;
  const count = summary.lines.reduce((n, l) => n + l.quantity, 0);
  const contact = (
    <div className="grid gap-3.5 @md:grid-cols-2">
      <Field id="buyerName" name="buyerName" label="Nama" autoComplete="name" required minLength={2} maxLength={120} />
      <Field id="buyerPhone" name="buyerPhone" label="Nomor HP / WhatsApp" type="tel" autoComplete="tel" inputMode="tel" required pattern="\+?[0-9]{10,15}" title="Masukkan 10–15 digit angka, misalnya 081234567890" />
    </div>
  );
  const privacy = (
    <p id="capture-notice" data-testid="capture-notice" role="note" className="mt-3 text-xs leading-relaxed text-muted-foreground">
      Data ini disimpan sementara (paling lama 30 hari) agar {summary.store.name} bisa menghubungimu jika pesanan belum selesai, dan tidak dibagikan ke platform iklan.
    </p>
  );
  // The preselected courier and the cheapest one lead; from the fourth courier on the others open on demand.
  const fee = (o: ShippingOption) => (codOnly ? (o.cod?.buyerFee ?? Infinity) : o.prepaid.buyerFee);
  const cheapest = options.length > 1 ? options.reduce((a, b) => (fee(b) < fee(a) ? b : a)) : undefined;
  const lead = options.length <= 3 ? [...options] : options.filter((o) => o === defaultCourier || o === cheapest);
  // A courier that cannot be chosen when the page opens stands last.
  if (codOffered) lead.sort((a, b) => Number(!a.cod) - Number(!b.cod));
  const others = options.filter((o) => !lead.includes(o));
  // The way out of the lock (D-132). True without JavaScript too, so it does not come and go.
  const noCodHint = prepaidOffered && codOffered && options.some((o) => !o.cod) ? `Kurir tanpa COD bisa dipilih kalau kamu bayar ${bankTransfer ? "dengan transfer bank" : "online"}.` : null;
  const courierRow = (o: ShippingOption, corners: string) => {
    const noCod = codOffered && !o.cod;
    return (
      <label key={o.courier} className={`${optionRow} ${corners}`}>
        <CourierRadio value={o.courier} defaultChecked={o.courier === defaultCourier?.courier} noCod={noCod} off={codOnly && !o.cod} label={o.label} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{o.label}</span>
          {(o.etd || noCod) && <span className="block text-xs text-muted-foreground">{[o.etd, noCod && "Tidak melayani COD"].filter(Boolean).join(" · ")}</span>}
        </span>
        <span className="shrink-0 text-right tabular-nums">
          {!codOnly && <span className="block font-medium">{rupiah(o.prepaid.buyerFee)}</span>}
          {hasDigital || !o.cod ? null : codOnly ? <span className="block font-medium">{rupiah(o.cod.buyerFee)}</span>
            : o.cod.buyerFee !== o.prepaid.buyerFee ? <span className="block text-xs text-muted-foreground">COD {rupiah(o.cod.buyerFee)}</span> : null}
        </span>
      </label>
    );
  };

  return (
    <OrderTotals needsShipping={needsShipping} goods={{ subtotal: summary.subtotal, flashOff, count }} totals={totals} totalsError={totalsError} initial={{ courier: defaultCourier?.courier ?? null, courierLabel: defaultCourier?.label ?? "", cod: codOffered }}>
      <CheckoutFrame
        storeName={summary.store.name}
        home={home}
        cart={cartHref}
        cartCount={count}
        logo={logo}
        summary={
          <Summary
            items={
              <ul className="grid gap-4 text-sm">
                {summary.lines.map((l) => (
                  <li key={l.variantId} className="flex items-center gap-3.5">
                    <span className="relative shrink-0">
                      {media ? <StoreImage base={media.base} image={covers.get(l.productId)} sizes="56px" className="size-14 rounded-md [&_svg]:size-5" /> : <span className="block size-14 rounded-md border bg-background" />}
                      <span aria-hidden className="absolute -top-1.5 -right-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-1 text-xs font-semibold tabular-nums text-background">{l.quantity}</span>
                    </span>
                    <span className="min-w-0 flex-1 break-words">
                      <span className="line-clamp-2 leading-5">{l.productTitle}</span>
                      <span className="block text-xs text-muted-foreground">{l.variantTitle}{l.price < l.normalPrice && priceOf(l) === l.price && ` · harga grosir ${rupiah(l.price)}/pcs`}<span className="sr-only"> × {l.quantity}</span></span>
                    </span>
                    <span className="shrink-0 tabular-nums">{rupiah(l.price * l.quantity)}</span>
                  </li>
                ))}
              </ul>
            }
          />
        }
      >
        <Pixels storeId={scope.storeId} />
        {addedLine && <VisitCounter store={scope.storeSlug} step="cart" product={addedLine.productCatalogId} cartSource={summary.source} />}
        <VisitCounter store={scope.storeSlug} step="checkout" cartSource={summary.source} />
        {signals && (
          <SignalEvent
            config={signals}
            store={scope.storeSlug}
            name="InitiateCheckout"
            eventId={`checkout:${cartId}`}
            items={summary.lines.map((l) => ({ id: l.variantCatalogId, quantity: l.quantity, price: priceOf(l) }))}
            value={summary.subtotal - flashOff}
          />
        )}
        {await addToCartSignal(scope, summary.lines.map((l) => ({ variantId: l.variantId, price: priceOf(l) })), str(sp.added))}
        <h1 className="sr-only">Checkout</h1>
        {str(sp.error) && <div className="mb-8"><Notice error={str(sp.error)} /></div>}
        {needsShipping && !summary.canShip ? (
          <div className="grid gap-3">
            <p role="alert" className="rounded-lg bg-destructive/10 p-3.5 text-sm text-destructive">
              Toko ini belum mengatur alamat jemput, jadi ongkir belum bisa dihitung dan pesanan belum bisa dibuat. Hubungi penjual.
            </p>
            <StoreWayOut home={home} whatsapp={whatsapp} storeName={summary.store.name} />
          </div>
        ) : (
          <>
            {needsShipping && (
              <form id={AREA_FORM} method="get" action="/checkout">
                <input type="hidden" name="store" value={scope.storeSlug} />
              </form>
            )}
            <form id={ORDER_FORM} action={submitCheckout} className="flex flex-col gap-8">
              <CsrfField token={await cartCsrfToken(scope)} />
              {/* Same key across double-clicks/resubmits of this render: the server returns the same order. */}
              <input type="hidden" name="idempotencyKey" value={randomUUID()} />
              <input type="hidden" name="store" value={scope.storeSlug} />
              {needsShipping && area && (
                <>
                  <input type="hidden" name="q" value={q} />
                  <input type="hidden" name="kec" value={anchor!.id} />
                  <input type="hidden" name="destinationAreaId" value={area.id} />
                  <input type="hidden" name="destinationAreaLabel" value={area.label} />
                  {/* The fees shown below: the server refuses the order when the courier or its price changed meanwhile (never a price source). */}
                  {options.length > 0 && <input type="hidden" name="shippingQuote" value={formatShippingQuote(options)} />}
                </>
              )}
              <CaptureProgress store={scope.storeSlug} />
              <fieldset className="min-w-0">
                <legend className={legend}>Kontak</legend>
                <div className="grid gap-3.5">
                  <Field
                    id="buyerEmail"
                    name="buyerEmail"
                    label="Email"
                    optional={!hasDigital}
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    required={hasDigital}
                    maxLength={254}
                    hint={hasDigital && "Akses produk digital dikirim ke email ini."}
                  />
                  {!needsShipping && contact}
                </div>
                {!needsShipping && privacy}
              </fieldset>
              {needsShipping && (
                <fieldset className="min-w-0">
                  <legend className={legend}>Alamat pengiriman</legend>
                  <div className="grid gap-3.5">
                    {contact}
                    <Field id="shippingAddress" name="shippingAddress" label="Alamat lengkap, RT/RW" autoComplete="street-address" required minLength={10} maxLength={500} rows={2} />
                    <AreaPicker store={scope.storeSlug} here={here} q={q} kec={anchor?.id ?? null} area={area?.id ?? null} villages={villages.map(({ id, label }) => ({ id, ...areaPlace(label) }))} results={results.map(({ id, label }) => ({ id, ...areaPlace(label) }))} error={searchError} cap={AREA_SEARCH_CAP} />
                  </div>
                  {privacy}
                </fieldset>
              )}
              {needsShipping && (
                <fieldset key={area?.id ?? "none"} className="min-w-0" data-testid="courier-step" aria-describedby={noCodHint ? "courier-hint" : undefined}>
                  <legend className={legend}>Pengiriman</legend>
                  {noCodHint && <p id="courier-hint" className="mb-3 text-sm text-muted-foreground">{noCodHint}</p>}
                  {!area ? (
                    <p className="text-sm text-muted-foreground">{anchor ? "Pilih kelurahan untuk melihat ongkir." : "Pilih kecamatan untuk melihat ongkir."}</p>
                  ) : quoteError ? (
                    <div className="flex flex-wrap items-center gap-x-3">
                      <p role="alert" className="text-sm text-destructive">{quoteError}</p>
                      {retryQuote && <RetryQuote href={`${here}&q=${encodeURIComponent(q)}&kec=${encodeURIComponent(anchor!.id)}&area=${encodeURIComponent(area.id)}`} />}
                    </div>
                  ) : options.length === 0 ? (
                    <p role="alert" className="text-sm text-destructive">Belum ada kurir yang melayani area ini. Coba area lain.</p>
                  ) : (
                    <div className={optionList}>
                      {lead.map((o) => courierRow(o, cornersOfRow))}
                      {others.length > 0 && (
                        <details className="group/more">
                          <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 text-sm group-not-open/more:rounded-b-[calc(var(--radius-lg)-1px)] -outline-offset-2! transition-colors hover:bg-muted/60 [&::-webkit-details-marker]:hidden">
                            <span className="min-w-0 flex-1 font-medium">Kurir lain ({others.length})</span>
                            <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open/more:rotate-180" />
                          </summary>
                          <div className="divide-y border-t">{others.map((o) => courierRow(o, "last:rounded-b-[calc(var(--radius-lg)-1px)]"))}</div>
                        </details>
                      )}
                    </div>
                  )}
                </fieldset>
              )}
              {needsShipping && !area && (
                <section>
                  <h2 className={legend}>Pembayaran</h2>
                  <p className="text-sm text-muted-foreground">Pilihan pembayaran tampil setelah ongkir dihitung.</p>
                </section>
              )}
              {(!needsShipping || options.length > 0) && (
                <fieldset key={`pay-${area?.id ?? ""}`} className="group/pay min-w-0">
                  <legend className={legend}>Pembayaran</legend>
                  <p className="mb-3 text-sm text-muted-foreground" data-testid="payee-notice">Dibayar langsung ke {summary.store.name}.</p>
                  <div className={`${optionList} empty:hidden`}>
                    {codOffered && (
                      <div className="group/method">
                        <label className={`${optionRow} ${cornersOfMethod}`}>
                          <input type="radio" name="paymentMethod" value="cod" defaultChecked required aria-describedby="pay-cod" className="size-4 shrink-0" />
                          <span className="min-w-0 flex-1 font-medium">Bayar di tempat (COD)</span>
                        </label>
                        <CodDue id="pay-cod" className={chosenNote} />
                      </div>
                    )}
                    {hasGateway && (
                      <label className={`${optionRow} first:rounded-t-[calc(var(--radius-lg)-1px)]${bankTransfer ? "" : " not-has-checked:rounded-b-[calc(var(--radius-lg)-1px)]"}`}>
                        <input type="radio" name="paymentMethod" value="manual_transfer" defaultChecked={!codOffered && channels.length > 0} disabled={channels.length === 0} required className="size-4 shrink-0" />
                        {/* Buyer screens name the payment channels themselves, never the platform or the provider (doc 11, ADR-0013 section 8). */}
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">Bayar online</span>
                          {channels.length === 0 && <span className="block text-xs text-muted-foreground">{channelError ?? "Belum tersedia untuk toko ini."}</span>}
                        </span>
                      </label>
                    )}
                    {/* T-145: the online methods belong to "Bayar online": hidden while COD or bank transfer is chosen, so none of them reads as chosen
                        beside it. Pure CSS (:has); a browser without :has shows them as before, and the server ignores the channel of another method.
                        In a Tailwind arbitrary value "_" means a space, so the value's underscore is escaped. */}
                    {hasGateway && channels.length > 0 && (
                      <fieldset className="min-w-0 bg-muted/50 group-has-[input[name=paymentMethod]:not([value=manual\_transfer]):checked]/pay:hidden" aria-label="Metode pembayaran online">
                        <legend className="sr-only">Pilih metode jika membayar online</legend>
                        <div className="divide-y">
                          {channels.map((c, i) => (
                            <label key={c.code} className={`${optionRow} py-3 pl-11${bankTransfer ? "" : " last:rounded-b-[calc(var(--radius-lg)-1px)]"}`}>
                              <input type="radio" name="paymentChannel" value={c.code} defaultChecked={i === 0} className="size-4 shrink-0" />
                              <span className="min-w-0 flex-1 font-medium">
                                {c.name}
                                <span className="block text-xs font-normal text-muted-foreground">{sellerBearsFee ? "Tanpa biaya layanan tambahan" : schedule ? feeLabel(schedule, c.code) : null}</span>
                              </span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    )}
                    {bankTransfer && (
                      <div className="group/method">
                        <label className={`${optionRow} ${cornersOfMethod}`}>
                          <input type="radio" name="paymentMethod" value="bank_transfer" defaultChecked={!codOffered && channels.length === 0} required aria-describedby="pay-bank" className="size-4 shrink-0" />
                          <span className="min-w-0 flex-1 font-medium">Transfer bank</span>
                        </label>
                        <p id="pay-bank" className={chosenNote}>Nomor rekening tampil setelah pesanan dibuat.{uniqueCode && " Totalnya ditambah kode unik Rp\u00A01 sampai Rp\u00A0999."}</p>
                      </div>
                    )}
                  </div>
                  {!hasGateway && !codOffered && !prepaidOffered && (
                    <div className="grid gap-3">
                      <p role="alert" className="text-sm text-destructive" data-testid="no-payment-method">
                        Belum ada metode pembayaran yang tersedia untuk pesanan ini. Hubungi penjual.
                      </p>
                      <StoreWayOut home={home} whatsapp={whatsapp} storeName={summary.store.name} />
                    </div>
                  )}
                  {hasDigital && <p className="mt-2.5 text-xs text-muted-foreground" data-testid="cod-disabled-digital">COD tidak tersedia untuk produk digital.</p>}
                  {!hasDigital && !codOffered && options.length > 0 && <p className="mt-2.5 text-xs text-muted-foreground">COD tidak tersedia untuk area ini.</p>}
                </fieldset>
              )}
              {/* Without an area the button belongs to the search form: its empty field then asks for the destination, with or without JavaScript. */}
              <OrderEnd
                form={needsShipping && !area ? AREA_FORM : undefined}
                submit={needsShipping && !area ? true : (!needsShipping || options.length > 0) && (codOffered || prepaidOffered)}
                cart={cartHref}
              />
            </form>
          </>
        )}
      </CheckoutFrame>
    </OrderTotals>
  );
}
