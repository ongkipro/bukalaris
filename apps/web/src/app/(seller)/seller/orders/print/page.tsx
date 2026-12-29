import { NoticeMessage } from "@/components/notice-message";
import { PageHeader } from "@/components/page-header";
import { sellerScope } from "@/lib/context";
import { userError } from "@/lib/errors";
import { angka, rupiah, tanggalSaja } from "@/lib/format";
import { packingSlips, type HandOver, type PickItem } from "@bukalaris/db";
import { cityOf, parseId } from "../status";
import Link from "next/link";
import { Fragment } from "react";
import { PrintButton } from "./print-button";

export const metadata = { title: "Slip pengemasan — Bukalaris" };

/** The pick list of a run of several orders, then their packing slips, one per sheet, then per courier the list to count and sign at the hand-over. The store's own paper: never a courier label, and no waybill number is made up. */
export default async function PackingSlipsPage({ searchParams }: PageProps<"/seller/orders/print">) {
  const { ids } = await searchParams;
  const scope = await sellerScope();
  let result: Awaited<ReturnType<typeof packingSlips>> = { slips: [], picks: [], handOvers: [], skipped: [] };
  let problem: string | undefined;
  try {
    result = await packingSlips(scope, (typeof ids === "string" ? ids : "").split(",").filter(Boolean).map(parseId));
  } catch (err) {
    problem = userError(err);
  }
  const { slips, picks, handOvers, skipped } = result;
  const noWaybill = slips.filter((s) => !s.trackingNumber);
  const noted = slips.filter((s) => s.hasNote);
  const links = (of: typeof slips, at: string) => of.map((s, i) => <Fragment key={s.orderId}>{i > 0 && ", "}<Link href={`/seller/orders/${s.orderId}#${at}`} className="font-medium underline underline-offset-4">#{s.orderId}</Link></Fragment>);

  return (
    <section className="grid gap-6 print:block">
      <div className="grid gap-4 print:hidden">
        <PageHeader
          back={{ href: "/seller/orders", label: "Semua pesanan" }}
          title="Slip pengemasan"
          action={slips.length > 0 && <PrintButton />}
        />
        {problem && <NoticeMessage tone="error">{problem}</NoticeMessage>}
        {skipped.length > 0 && (
          <div className="grid gap-1 rounded-lg bg-warning-soft p-3 text-sm" data-testid="slip-skipped">
            <p className="font-medium">{skipped.length} pesanan tidak dibuatkan slip:</p>
            <ul className="list-disc pl-5">
              {skipped.map((s) => <li key={s.orderId}>#{s.orderId}: {s.reason}</li>)}
            </ul>
          </div>
        )}
        {noWaybill.length > 0 && (
          <p className="rounded-lg bg-warning-soft p-3 text-sm" data-testid="slip-no-waybill">
            Resi belum ada untuk {links(noWaybill, "shipment")}.
          </p>
        )}
        {/* On the screen only: a note is the team's and never goes along with the parcel. */}
        {noted.length > 0 && (
          <p className="rounded-lg bg-warning-soft p-3 text-sm" data-testid="slip-has-note">
            Ada catatan toko di {links(noted, "catatan")}. Baca sebelum mengemas.
          </p>
        )}
      </div>
      {/* One order is its own list. */}
      {slips.length > 1 && (
        <article aria-labelledby="pick-heading" data-testid="pick-list" className="grid w-full max-w-xl gap-3 rounded-lg border bg-white p-4 text-sm text-black print:block print:max-w-none print:break-after-page print:rounded-none">
          <header className="flex flex-wrap items-baseline justify-between gap-2 print:pb-3">
            <h2 id="pick-heading" className="text-base font-semibold">Daftar ambil barang</h2>
            <p className="text-xs tabular-nums">{angka(slips.length)} pesanan, {angka(picks.reduce((n, p) => n + p.quantity, 0))} barang</p>
          </header>
          <Items caption="Barang yang diambil untuk semua pesanan" items={picks} />
        </article>
      )}
      {slips.map((s) => (
        <article key={s.orderId} aria-label={`Slip pesanan #${s.orderId}`} data-testid="packing-slip" className="grid w-full max-w-xl gap-3 rounded-lg border bg-white p-4 text-sm text-black print:max-w-none print:break-inside-avoid print:rounded-none print:not-last:break-after-page">
          <header className="flex flex-wrap items-start justify-between gap-2 border-b border-black/30 pb-2">
            <div className="min-w-0">
              <p className="font-semibold break-words">{scope.storeName}</p>
              <p className="text-xs">Slip pengemasan, bukan label resmi kurir</p>
            </div>
            <p className="sm:text-right print:text-right">
              <span className="font-mono font-semibold">#{s.orderId}</span>
              <span className="block text-xs">{tanggalSaja(s.createdAt)}</span>
            </p>
          </header>
          {s.testOrder && <p className="border-2 border-black p-2 text-center font-bold">PESANAN UJI: jangan serahkan ke kurir</p>}
          <div>
            <h2 className="text-xs font-medium">Penerima</h2>
            <p className="text-base font-semibold break-words">{s.buyerName}</p>
            <p>{s.buyerPhone}</p>
            <p className="break-words whitespace-pre-line">{s.shippingAddress}</p>
            <p className="break-words">{s.destinationAreaLabel}</p>
          </div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 border-y border-black/30 py-2">
            <dt>Kurir</dt>
            <dd className="font-medium">{s.courier}{s.weightKg ? ` · ${s.weightKg} kg` : ""}</dd>
            <dt>Nomor resi</dt>
            <dd className="font-mono text-base font-semibold break-all" data-testid="slip-waybill">{s.trackingNumber ?? "Resi belum ada"}</dd>
            <dt>Tagihan COD</dt>
            <dd className="text-base font-semibold tabular-nums" data-testid="slip-cod">{s.codAmountIdr > 0 ? rupiah(s.codAmountIdr) : "Tidak ada (sudah dibayar)"}</dd>
          </dl>
          <Items caption={`Isi paket pesanan #${s.orderId}`} items={s.items} />
        </article>
      ))}
      {handOvers.map((h) => <HandOverSheet key={h.courier} storeName={scope.storeName} {...h} />)}
    </section>
  );
}

const SIGN = ["Nama", "Tanda tangan", "Tanggal dan jam"] as const;
/** S-02: what one courier takes along, to count together and sign. City only: the courier's own label has the address. */
const HandOverSheet = ({ storeName, courier, codIdr, parcels }: HandOver & { storeName: string }) => (
  <article aria-label={`Serah terima ${courier}`} data-testid="hand-over" className="grid w-full max-w-xl gap-3 rounded-lg border bg-white p-4 text-sm text-black print:block print:max-w-none print:rounded-none print:not-last:break-after-page">
    <header className="flex flex-wrap items-baseline justify-between gap-2 print:pb-3">
      <div className="min-w-0">
        <h2 className="text-base font-semibold break-words">Serah terima paket ke {courier}</h2>
        <p className="text-xs break-words">{storeName}</p>
      </div>
    </header>
    <table className="w-full text-left">
      <caption className="sr-only">Paket yang diserahkan ke {courier}</caption>
      <thead>
        <tr className="border-b border-black/30">
          <th scope="col" className="py-1 pr-2 font-medium">No.</th>
          <th scope="col" className="py-1 font-medium">Resi dan penerima</th>
          <th scope="col" className="py-1 pl-3 text-right font-medium">COD</th>
        </tr>
      </thead>
      <tbody>
        {parcels.map((p, i) => (
          <tr key={p.orderId} className="border-b border-black/30 align-top print:break-inside-avoid">
            <td className="py-1 pr-2 tabular-nums">{i + 1}</td>
            <td className="py-1">
              <span className="block font-mono font-semibold break-all">{p.trackingNumber}</span>
              <span className="[overflow-wrap:anywhere]">{p.buyerName}{p.destinationAreaLabel && `, ${cityOf(p.destinationAreaLabel)}`}</span>
              {p.testOrder && <strong className="block">Pesanan uji: jangan diserahkan</strong>}
            </td>
            <td className="py-1 pl-3 text-right whitespace-nowrap tabular-nums">{p.codAmountIdr > 0 ? rupiah(p.codAmountIdr) : "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 font-semibold tabular-nums print:break-inside-avoid print:py-3">
      <dt>Jumlah paket</dt>
      <dd className="text-right" data-testid="hand-over-count">{angka(parcels.length)}</dd>
      <dt>Total COD</dt>
      <dd className="text-right" data-testid="hand-over-cod">{rupiah(codIdr)}</dd>
    </dl>
    <div className="grid grid-cols-2 gap-6 print:break-inside-avoid">
      {["Kurir", "Toko"].map((who) => (
        <div key={who} className="grid content-start gap-1">
          <p className="font-medium">{who}</p>
          {SIGN.map((line) => <p key={line} className={`flex items-end border-b border-black text-xs ${line === "Tanda tangan" ? "h-16" : "h-8"}`}>{line}</p>)}
        </div>
      ))}
    </div>
  </article>
);

/** Goods and how many; a row is never cut by the end of a sheet, and the head repeats on the next one. */
const Items = ({ caption, items }: { caption: string; items: readonly PickItem[] }) => (
  <table className="w-full text-left">
    <caption className="sr-only">{caption}</caption>
    <thead>
      <tr className="border-b border-black/30"><th scope="col" className="py-1 font-medium">Barang</th><th scope="col" className="py-1 pl-3 text-right font-medium">Jumlah</th></tr>
    </thead>
    <tbody>
      {items.map((i) => (
        <tr key={i.variantId} className="print:break-inside-avoid">
          <td className="py-1 [overflow-wrap:anywhere]">{i.title} · {i.variantTitle}{i.sku && <span className="block font-mono text-xs">SKU {i.sku}</span>}</td>
          <td className="py-1 pl-3 text-right align-top tabular-nums">{angka(i.quantity)}</td>
        </tr>
      ))}
    </tbody>
  </table>
);
