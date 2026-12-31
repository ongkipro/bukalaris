import { ConsoleSection, Nothing } from "@/components/console-section";
import { ListToolbar } from "@/components/list-toolbar";
import { PageHeader } from "@/components/page-header";
import { Thumb } from "@/components/thumb";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { findAreas } from "@/lib/area-search";
import { sellerScope } from "@/lib/context";
import { angka, rupiah } from "@/lib/format";
import { coverThumb } from "@/lib/media-thumb";
import { clientIp } from "@/lib/storefront";
import { inlineLinkClass } from "@/lib/ui";
import { AREA_SEARCH_CAP, type Area, bankTransferOffer, can, CART_MAX_LINES, chatOrderChoices, chatOrderDraft, chatOrderFrom, chatOrderFromCart, chatOrderRefusal, checkoutShippingOptions, checkoutTotals, coverImages, db, DomainError, formatShippingQuote, orderToReplace, storefrontScope, type SellerScope, type StorefrontScope } from "@bukalaris/db";
import { MinusIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { parseId } from "../status";
import { itemsOf } from "./items";
import { ChatOrderForm } from "./order-form";
import { QuantityForm } from "./quantity-form";

export const metadata = { title: "Catat pesanan chat — Bukalaris" };

const PATH = "/seller/orders/new";
const back = { href: "/seller/orders", label: "Semua pesanan" };
const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 100) : "");
/** A refusal the page states itself; anything unexpected goes on. */
const said = (raw: unknown): string => {
  const err = chatOrderRefusal(raw);
  if (err instanceof DomainError) return err.message;
  throw err;
};

/**
 * An order the buyer placed by chat (C49). The items and the destination are steps of the address, as on the checkout, so they work without JavaScript;
 * the buyer's details are only ever in the form: a repeat order names the earlier one (`from`, then `untuk` once its items are in the address) and an abandoned cart its row (`cart`, then `keranjang`). Prices, shipping and totals are the checkout's own calculation.
 */
export default async function ChatOrderPage({ searchParams }: PageProps<"/seller/orders/new">) {
  const scope = await sellerScope();
  if (!can(scope, "orders.fulfill"))
    return (
      <section className="grid max-w-4xl gap-6">
        <PageHeader back={back} title="Catat pesanan chat" />
        <p role="note" className="text-sm text-muted-foreground">Akun ini tidak punya izin untuk mencatat pesanan.</p>
      </section>
    );
  const sp = await searchParams;
  const [first, sourceId] = [str(sp.from) !== "" || str(sp.cart) !== "", parseId(str(sp.from) || str(sp.untuk))];
  // T-222 "Ubah pesanan": the same form, whose order takes the place of the open one it starts from.
  const change = str(sp.ganti) === "1";
  const old = change && Number.isSafeInteger(sourceId) ? await orderToReplace(scope, sourceId) : null;
  const title = change && old ? `Ubah pesanan #${sourceId}` : "Catat pesanan chat";
  if (change && (!old || old.closed))
    return (
      <section className="grid max-w-4xl gap-6">
        <PageHeader back={old ? { href: `/seller/orders/${sourceId}`, label: `Pesanan #${sourceId}` } : back} title={old ? title : "Ubah pesanan"} />
        <p role="alert" className="text-sm">{old ? old.closed : "Pesanan ini tidak ditemukan."}</p>
        <Link href={old ? `/seller/orders/${old.replacedBy ?? sourceId}` : "/seller/orders"} className={buttonVariants({ variant: "outline", className: "w-fit max-sm:h-11" })}>{old ? `Buka pesanan #${old.replacedBy ?? sourceId}` : "Buka Pesanan"}</Link>
      </section>
    );
  // The steps of the form keep what was read at its start, so a correction saved in between starts it over.
  if (old && !first && str(sp.sejak) !== String(old.seenAt))
    return (
      <section className="grid max-w-4xl gap-6">
        <PageHeader back={{ href: `/seller/orders/${sourceId}`, label: `Pesanan #${sourceId}` }} title={title} />
        <p role="alert" className="text-sm">Pesanan #{sourceId} baru saja diubah orang lain. Mulai lagi dengan data terbarunya.</p>
        <Link href={`${PATH}?from=${sourceId}&ganti=1`} className={buttonVariants({ variant: "outline", className: "w-fit max-sm:h-11" })}>Mulai lagi</Link>
      </section>
    );
  const cartAsked = change ? "" : str(sp.cart) || str(sp.keranjang);
  const cartId = parseId(cartAsked);
  const fromCart = Number.isSafeInteger(cartId) && can(scope, "carts.read") ? await chatOrderFromCart(scope, cartId) : null;
  if (cartAsked && !fromCart)
    return (
      <section className="grid max-w-4xl gap-6">
        <PageHeader back={{ href: "/seller/customers/carts", label: "Keranjang tertinggal" }} title="Catat pesanan chat" />
        <p role="alert" className="text-sm">Keranjang ini tidak ada lagi di daftar. Pembelinya kembali ke checkout, pesanannya sudah ada, atau datanya sudah dihapus.</p>
        <Link href={PATH} className={buttonVariants({ variant: "outline", className: "w-fit max-sm:h-11" })}>Catat pesanan baru</Link>
      </section>
    );
  const source = fromCart ?? (Number.isSafeInteger(sourceId) ? await chatOrderFrom(scope, sourceId, old?.held) : null);
  const again = first ? source : null;
  const cari = str(sp.cari);
  // The area is searched again by its first name, as a member would; when the courier no longer gives it, the results stand there to choose from.
  const [q, areaId] = again?.area ? [str(again.area.label.split(",")[0]), again.area.id] : [str(sp.q), str(sp.area)];
  const asked = (again?.items ?? itemsOf(sp)).slice(0, CART_MAX_LINES);
  const [draft, choices, store] = await Promise.all([chatOrderDraft(scope, asked, old?.held), chatOrderChoices(scope, cari, old?.held), storefrontScope(db(), scope.storeSlug)]);
  const { lines } = draft;
  const covers = await coverImages(scope, [...lines, ...choices].map((l) => l.productId));

  const products = [...Map.groupBy(choices, (c) => c.productId).values()];
  const pieces = lines.reduce((n, l) => n + l.quantity, 0);

  const quantities = Object.fromEntries(lines.map((l) => [`i${l.variantId}`, String(l.quantity)]));
  const view = (over: Record<string, string | undefined> = {}) => Object.fromEntries(Object.entries({ ...quantities, cari, q, area: areaId, ...(fromCart ? { keranjang: String(cartId) } : { untuk: source ? String(sourceId) : undefined, ganti: old ? "1" : undefined, sejak: old ? String(old.seenAt) : undefined }), ...over }).filter((e): e is [string, string] => !!e[1]));
  const href = (over: Record<string, string | undefined>) => `${PATH}?${new URLSearchParams(view(over))}`;

  return (
    <section className="grid min-w-0 max-w-4xl grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader back={old ? { href: `/seller/orders/${sourceId}`, label: `Pesanan #${sourceId}` } : back} title={title} />
      {old && (
        <div role="note" className="grid gap-1.5 text-sm text-muted-foreground" data-testid="replace-note">
          <p>Setelah disimpan, pesanan #{sourceId} ditutup dan diganti pesanan baru dengan nomor baru. Harga dan ongkir dihitung ulang.</p>
          {old.paymentMethod !== "cod" && <p>Pastikan pembeli belum mentransfer untuk pesanan #{sourceId}. Jumlah dan batas waktunya ikut berganti.</p>}
          {old.affiliate && <p>Pesanan #{sourceId} datang dari affiliate. Komisinya batal dan tidak pindah ke pesanan baru.</p>}
          {old.flash && <p>Pesanan #{sourceId} memakai kuota flash sale. Kuotanya tidak kembali, jadi harga promonya bisa tidak berlaku lagi.</p>}
          {old.voucherCode && <p className="[overflow-wrap:anywhere]">Pesanan #{sourceId} memakai voucher {old.voucherCode}. Pemakaiannya tidak kembali. Isi lagi kodenya kalau masih bisa dipakai.</p>}
        </div>
      )}
      <ConsoleSection id="barang" title="Barang" className="flex flex-col">
        {fromCart && !fromCart.recipient && <p role="note" className="text-sm text-muted-foreground">Data pembeli keranjang ini sudah dihapus. Isi lagi dari chat.</p>}
        {!!again?.missing.length && <p role="alert" className="text-sm text-destructive [overflow-wrap:anywhere]">Habis atau tidak dijual lagi, jadi tidak ikut: {again.missing.join(", ")}.</p>}
        {lines.length < asked.length && <p role="alert" className="text-sm text-destructive">Ada barang yang tidak lagi dijual, jadi dikeluarkan dari pesanan ini.</p>}
        {lines.length > 0 && (
          <QuantityForm action={PATH} replace scroll={false} className="grid gap-3" aria-label="Barang di pesanan ini">
            {Object.entries(view(Object.fromEntries(Object.keys(quantities).map((k) => [k, undefined])))).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <ul className="-mt-3 divide-y" data-testid="chat-order-lines">
              {lines.map((l) => (
                <li key={l.variantId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 text-sm">
                  <Thumb seed={l.productId} src={coverThumb(l.productId, covers.get(l.productId))} />
                  <label htmlFor={`qty-${l.variantId}`} className="grid min-w-0 flex-1 basis-40 gap-0.5 [overflow-wrap:anywhere]">
                    <span className="font-medium"><span className="sr-only">Jumlah </span>{l.productTitle}</span>
                    <span className="text-xs text-muted-foreground">
                      {l.variantTitle} · {rupiah(l.price)}{l.price < l.normalPrice && " (harga grosir)"}
                      {l.trackStock && l.stock < l.quantity && <span className="text-destructive"> · stok tinggal {angka(l.stock)}</span>}
                    </span>
                  </label>
                  {/* The field follows the address: a new quantity there is a new field. */}
                  <Input key={l.quantity} id={`qty-${l.variantId}`} name={`i${l.variantId}`} type="number" inputMode="numeric" min={0} max={99} required defaultValue={l.quantity} className="w-18 text-right tabular-nums" />
                  <Link href={href({ [`i${l.variantId}`]: undefined })} replace scroll={false} aria-label={`Hapus ${l.productTitle} ${l.variantTitle}`} className="inline-flex min-h-11 items-center text-muted-foreground underline-offset-4 hover:text-foreground hover:underline sm:min-h-9">Hapus</Link>
                </li>
              ))}
            </ul>
            <Button type="submit" variant="outline" className="hidden justify-self-start noscript:inline-flex">Perbarui jumlah</Button>
          </QuantityForm>
        )}
        <ListToolbar action={PATH} keep={view({ cari: undefined })} search={{ name: "cari", value: cari, label: "Cari produk", placeholder: "Cari nama produk atau SKU" }} />
        {choices.length === 0 ? (
          <Nothing>
            {cari ? "Tidak ada produk yang cocok." : (
              <>Belum ada produk yang dijual.{can(scope, "catalog.write") && <> <Link href="/seller/products/new" className={inlineLinkClass}>Tambah produk</Link></>}</>
            )}
          </Nothing>
        ) : (
          <ul className="grid gap-5 [&_a]:scroll-mb-20" aria-label="Pilihan barang">
            {products.map((variants) => {
              const p = variants[0]!;
              return (
                <li key={p.productId} className="flex gap-3 text-sm" data-testid="chat-order-product">
                  <Thumb seed={p.productId} src={coverThumb(p.productId, covers.get(p.productId))} />
                  <div className="grid min-w-0 flex-1 gap-1">
                    <span className="font-medium [overflow-wrap:anywhere]">{p.productTitle}</span>
                    <ul className="grid gap-2" aria-label={`Varian ${p.productTitle}`}>
                      {variants.map((c) => {
                        const chosen = lines.find((l) => l.variantId === c.variantId)?.quantity ?? 0;
                        const left = c.trackStock ? c.stock : Infinity;
                        const step = (to: number, name: string, icon: ReactNode) => <Link href={href({ [`i${c.variantId}`]: to ? String(to) : undefined })} replace scroll={false} aria-label={`${name} ${c.productTitle} ${c.variantTitle}`} className={buttonVariants({ variant: "outline", size: "icon-sm", className: "max-sm:size-11" })}>{icon}</Link>;
                        return (
                          <li key={c.variantId} className="flex min-h-11 items-center gap-3 sm:min-h-10">
                            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                              {c.variantTitle} <span className="text-xs text-muted-foreground tabular-nums">{rupiah(c.price)}{c.trackStock && left > 0 && ` · stok ${angka(c.stock)}`}</span>
                            </span>
                            {/* The plus keeps its place in the tree, so the focus stays on it after the first piece. */}
                            <span className="flex items-center gap-1">
                              {chosen > 0 && step(chosen - 1, "Kurangi", <MinusIcon aria-hidden />)}
                              {chosen > 0 && <span className="min-w-6 text-center font-medium tabular-nums">{chosen}</span>}
                              {chosen < Math.min(left, 99) ? (chosen > 0 || lines.length < CART_MAX_LINES) && step(chosen + 1, chosen > 0 ? "Tambah lagi" : "Tambah", <PlusIcon aria-hidden />) : chosen > 0 ? <span aria-hidden className="w-7 max-sm:w-11" /> : <span className="text-muted-foreground">Habis</span>}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {lines.length > 0 && (
          <p role="status" className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-popover px-4 py-2 text-sm shadow-xl ring-1 ring-foreground/10 sm:py-3">
            <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="text-muted-foreground">{angka(pieces)} barang</span>
              <span>Subtotal <strong className="font-semibold tabular-nums" data-testid="chat-order-subtotal">{rupiah(draft.subtotal)}</strong></span>
            </span>
            <a href={draft.hasPhysical ? "#tujuan" : "#pembeli"} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4 sm:min-h-6">
              {draft.hasPhysical ? "Lanjut ke tujuan" : "Lanjut ke pembeli"}
            </a>
          </p>
        )}
      </ConsoleSection>
      {lines.length > 0 && store && <Rest recipient={source?.recipient} cartSession={fromCart ? cartId : undefined} replaces={old ? { id: sourceId, seenAt: old.seenAt, billIdr: old.billIdr } : undefined} chosen={old ? { courier: old.courierCode ?? "", paymentMethod: old.paymentMethod === "cod" ? "cod" : "bank_transfer" } : undefined} scope={scope} store={store} draft={draft} q={q} areaId={areaId} keep={view({ q: undefined, area: undefined })} href={href} />}
    </section>
  );
}

type Recipient = NonNullable<Awaited<ReturnType<typeof chatOrderFrom>>>["recipient"] | undefined;
/** Where it goes, then who ordered it and how it is sent and paid. */
async function Rest({ recipient, cartSession, replaces, chosen, scope, store, draft, q, areaId, keep, href }: { recipient: Recipient; cartSession: number | undefined; replaces: Parameters<typeof ChatOrderForm>[0]["replaces"]; /** How the order to change is sent and paid. */ chosen: { courier: string; paymentMethod: string } | undefined; scope: SellerScope; store: StorefrontScope; draft: Awaited<ReturnType<typeof chatOrderDraft>>; q: string; areaId: string; keep: Record<string, string>; href: (over: Record<string, string | undefined>) => string }) {
  const { lines, hasPhysical, hasDigital } = draft;
  const ctx = { clientIp: await clientIp() };
  let areas: Area[] = [];
  let areaError: string | undefined;
  if (hasPhysical && q)
    try {
      areas = await findAreas(store, q, ctx);
    } catch (err) {
      areaError = said(err);
    }
  // As on the checkout: the area must be one of the present results, so its label is the courier's and not the address's.
  const area = areas.find((a) => a.id === areaId) ?? null;
  let order: Omit<Parameters<typeof ChatOrderForm>[0], "idempotencyKey" | "items" | "area" | "emailRequired" | "recipient" | "cartSession" | "replaces"> | undefined;
  let refusal: string | undefined;
  let noPayment = false;
  if (!hasPhysical || area)
    try {
      const options = area ? (await checkoutShippingOptions(store, area.id, { lines: lines.filter((l) => l.productKind === "physical"), subtotal: draft.subtotal }, undefined, ctx)).options : [];
      // Not `checkoutPaymentChannels`: it asks the payment gateway, whose outage must not stop an order that never uses it.
      const [totals, { ready: bankTransfer, uniqueCode }] = await Promise.all([checkoutTotals(store, lines, options), bankTransferOffer(db(), scope.storeId)]);
      const couriers = options
        .map((o) => ({ courier: o.courier, label: o.label, etd: o.etd ?? null, cod: hasDigital ? null : totals.couriers[o.courier]!.cod, transfer: bankTransfer ? totals.couriers[o.courier]!.prepaid : null }))
        .filter((c) => c.cod || c.transfer);
      const cod = couriers.some((c) => c.cod);
      if (area && options.length === 0) refusal = "Belum ada kurir yang melayani area ini. Coba area lain.";
      else if (!cod && !bankTransfer) noPayment = true;
      else order = { couriers, shippingQuote: formatShippingQuote(options), digitalTotal: totals.digital, cod, bankTransfer, uniqueCode };
    } catch (err) {
      refusal = said(err);
    }

  return (
    <>
      {hasPhysical && (
        <ConsoleSection id="tujuan" title="Tujuan">
          {area ? (
            <p className="flex items-start justify-between gap-4 text-sm" data-testid="chat-order-area">
              <span className="min-w-0 break-words">{area.label}</span>
              <Link href={`${href({ area: undefined })}#tujuan`} replace scroll={false} aria-label="Ubah tujuan" className="inline-flex min-h-11 shrink-0 items-center font-medium text-primary underline-offset-4 hover:underline sm:min-h-6">Ubah</Link>
            </p>
          ) : (
            <>
              <ListToolbar action={PATH} keep={keep} search={{ name: "q", value: q, label: "Cari kelurahan atau kecamatan", placeholder: "Cari kelurahan atau kecamatan" }} />
              {areas.length >= AREA_SEARCH_CAP && <p className="text-sm text-muted-foreground">Hasilnya banyak. Tambahkan nama kota atau kelurahan agar lebih tepat.</p>}
              {areaError ? <p role="alert" className="text-sm text-destructive">{areaError}</p> : q && areas.length === 0 ? <Nothing>Area tidak ditemukan. Coba nama kecamatan atau kota.</Nothing> : areas.length > 0 && (
                <ul aria-label="Hasil pencarian area" className="-my-3 divide-y text-sm">
                  {areas.map((a) => (
                    <li key={a.id}><Link href={`${href({ area: a.id })}#tujuan`} replace scroll={false} aria-label={`Pilih ${a.label}`} className="flex min-h-11 items-center py-2.5 break-words underline-offset-4 hover:underline">{a.label}</Link></li>
                  ))}
                </ul>
              )}
            </>
          )}
        </ConsoleSection>
      )}
      {refusal && <p role="alert" className="text-sm text-destructive">{refusal}</p>}
      {noPayment && (
        <p role="alert" className="text-sm text-destructive">
          Belum ada cara bayar untuk pesanan ini. Tambahkan rekening bank toko di {can(scope, "integrations.manage") ? <Link href="/seller/payments#rekening" className={inlineLinkClass}>Akun &amp; rekening</Link> : "Akun & rekening"}.
        </p>
      )}
      {order && <ChatOrderForm {...order} idempotencyKey={randomUUID()} items={lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, title: `${l.productTitle} · ${l.variantTitle}` }))} area={area && { id: area.id, label: area.label }} emailRequired={hasDigital} cartSession={cartSession} replaces={replaces} recipient={recipient ? { ...chosen, ...recipient, buyerEmail: recipient.buyerEmail ?? "", shippingAddress: recipient.shippingAddress ?? "" } : undefined} />}
    </>
  );
}
