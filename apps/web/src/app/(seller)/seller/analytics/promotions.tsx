import { ConsoleSection, KpiStrip } from "@/components/console-section";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { angka, rupiah } from "@/lib/format";
import { sellerPromotionResults } from "@bukalaris/db";
import { cn } from "cn";
import Link from "next/link";
import type { ReactNode } from "react";
import { Delta, Opens, persen, PHONE_ROW, PhoneLine, type PartProps } from "./parts";
import { before, ordersHref, running } from "./range.mts";

export async function Promotions({ scope, shown, now }: PartProps) {
  const [{ vouchers, flashSales, affiliates, share }, past] = await Promise.all([sellerPromotionResults(scope, shown.range, now), sellerPromotionResults(scope, before(shown.range), now)]);
  const discounts = (r: typeof past) => [...r.vouchers, ...r.flashSales].reduce((sum, p) => sum + p.discountIdr, 0);
  const given = discounts({ vouchers, flashSales, affiliates, share });
  const against = (n: number, was: number) => !running(shown) && <Delta now={n} before={was} />;
  return (
    <>
      <ConsoleSection id="hasil" title="Hasil promosi" action={affiliates.orders > 0 && <More href="/seller/affiliates?tab=tagihan">Komisi afiliator</More>} data-testid="analytics-promotions">
        <KpiStrip
          label="Hasil promosi periode ini"
          items={[
            { label: "Pesanan dengan promo", value: share.total ? persen(Math.round((share.withPromo * 10_000) / share.total)) : "—", note: <>{angka(share.withPromo)} dari {angka(share.total)} pesanan {against(share.withPromo, past.share.withPromo)}</> },
            { label: "Potongan diberikan", value: rupiah(given), note: <>voucher dan flash sale {against(given, discounts(past))}</> },
            { label: "Penjualan afiliasi", value: rupiah(affiliates.valueIdr), note: <>{angka(affiliates.orders)} pesanan {against(affiliates.valueIdr, past.affiliates.valueIdr)}</> },
            { label: "Komisi afiliasi", value: rupiah(affiliates.commissionIdr), note: against(affiliates.commissionIdr, past.affiliates.commissionIdr) },
          ]}
        />
      </ConsoleSection>
      <div className={cn("grid min-w-0 gap-6", vouchers.length > 0 && flashSales.length > 0 && "xl:grid-cols-2")}>
        {vouchers.length === 0 ? <Unused id="voucher" title="Voucher" text="Belum ada voucher yang dipakai di periode ini." href="/seller/promotions" testId="analytics-vouchers" /> : (
          <ConsoleSection id="voucher" title="Voucher" action={<More href="/seller/promotions">Atur voucher</More>} data-testid="analytics-vouchers">
            <Results caption="Voucher yang dipakai" what="Voucher" count="Pesanan" rows={vouchers.map((v) => ({ id: v.id, href: `/seller/promotions?panel=edit-${v.id}`, name: v.code, code: true, note: v.name, n: v.orders, rowsHref: ordersHref(shown, { voucher: String(v.id) }), unit: "pesanan", value: v.valueIdr, off: v.discountIdr }))} />
          </ConsoleSection>
        )}
        {flashSales.length === 0 ? <Unused id="flash" title="Flash sale" text="Belum ada yang terjual lewat flash sale di periode ini." href="/seller/promotions/flash-sales" testId="analytics-flash" /> : (
          <ConsoleSection id="flash" title="Flash sale" action={<More href="/seller/promotions/flash-sales">Atur flash sale</More>} data-testid="analytics-flash">
            <Results caption="Flash sale yang laku" what="Flash sale" count="Terjual" rows={flashSales.map((s) => ({ id: s.id, href: `/seller/promotions/flash-sales?panel=edit-${s.id}`, name: s.name, n: s.units, unit: "terjual", value: s.valueIdr, off: s.discountIdr }))} />
          </ConsoleSection>
        )}
      </div>
    </>
  );
}

const More = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="inline-flex min-h-6 items-center text-sm font-medium text-primary underline-offset-4 hover:underline max-sm:min-h-11">{children}</Link>;

/** A kind of promotion without a result takes one line, not a panel of its own height. */
const Unused = ({ id, title, text, href, testId }: { id: string; title: string; text: string; href: string; testId: string }) => (
  <section aria-labelledby={id} data-panel data-testid={testId} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-card px-4 py-3 text-sm sm:px-6">
    <h2 id={id} className="text-base font-semibold">{title}</h2>
    <p className="text-muted-foreground">{text}</p>
    <span className="sm:ml-auto"><More href={href}>Atur {title.toLowerCase()}</More></span>
  </section>
);

/** Goods value is before the discount, like everywhere else on the page. */
const Results = ({ caption, what, count, rows }: { caption: string; what: string; count: string; rows: readonly { id: number; href: string; name: string; code?: boolean; note?: string; n: number; rowsHref?: string; unit: string; value: number; off: number }[] }) => (
  <Table className="max-md:block">
    <caption className="sr-only">{caption}</caption>
    <TableHeader className="max-md:sr-only">
      <TableRow>
        <TableHead>{what}</TableHead>
        <TableHead numeric>{count}</TableHead>
        <TableHead numeric>Potongan</TableHead>
        <TableHead numeric>Nilai barang</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody className="max-md:block">
      {rows.map((r) => (
        <TableRow key={r.id} href={r.href} className={PHONE_ROW}>
          <TableCell className="w-full whitespace-normal max-md:pr-0!">
            <Link href={r.href} className={cn("block w-fit font-medium [overflow-wrap:anywhere] underline-offset-4 hover:underline", r.code && "font-mono text-xs")}>{r.name}</Link>
            {r.note && <span className="block text-xs text-muted-foreground">{r.note}</span>}
            <PhoneLine parts={[[r.n, r.unit]]} />
          </TableCell>
          <TableCell numeric className="max-md:hidden"><Opens href={r.rowsHref}>{angka(r.n)}</Opens></TableCell>
          <TableCell numeric className="max-md:hidden">{rupiah(r.off)}</TableCell>
          <TableCell numeric>
            <span className="block font-medium">{rupiah(r.value)}</span>
            <span className="block text-xs text-muted-foreground md:hidden">potongan {rupiah(r.off)}</span>
          </TableCell>
        </TableRow>
      ))}
    </TableBody>
  </Table>
);
