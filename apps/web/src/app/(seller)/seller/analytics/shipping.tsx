import { duration } from "@/components/charts/geometry.mts";
import { cn } from "cn";
import { ConsoleSection, KpiStrip, Nothing } from "@/components/console-section";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { angka, rupiah } from "@/lib/format";
import { RETURN_RATE_MIN_PARCELS, sellerAnalytics, sellerFulfilment, type AnalyticsRate } from "@bukalaris/db";
import Link from "next/link";
import { FACT } from "./labels";
import { Delta, Opens, persen, PHONE_ROW, PhoneLine, STILL, type PartProps } from "./parts";
import { before, ordersHref, running } from "./range.mts";

/** A rate with what it is a rate of; over nothing it is unknown, not 0%. */
const rate = (r: AnalyticsRate, of: string) => (r.bps === null ? { value: "Belum cukup data", note: `0 ${of}` } : { value: persen(r.bps), note: `${angka(r.numerator)} dari ${angka(r.denominator)} ${of}` });
/** The rate of a courier or a city; with too few finished parcels their counts, and nothing before the first one. */
const Returns = ({ of: r }: { of: AnalyticsRate }) => (r.denominator === 0 ? "—" : r.bps === null ? <span className="font-normal">{angka(r.numerator)} dari {angka(r.denominator)}</span> : <>{persen(r.bps)}<span className="font-normal text-muted-foreground md:hidden"> retur</span></>);
const time = (minutes: number | null) => (minutes === null ? "—" : duration(minutes));

const RATE_OF = `Diretur dari paket yang sudah sampai atau diretur, mulai ${RETURN_RATE_MIN_PARCELS} paket`;

export async function Shipping({ scope, shown, now }: PartProps) {
  const [{ cod, couriers, areas }, parcels, past] = await Promise.all([sellerAnalytics(scope, shown.range, now), sellerFulfilment(scope, shown.range, now), sellerFulfilment(scope, before(shown.range), now)]);
  const was = (minutes: number | null) => (minutes === null ? undefined : `sebelumnya ${duration(minutes)}`);
  const confirmed = rate(cod.confirmationRate, "pesanan COD");
  const rejected = rate(cod.rejectionRate, "pesanan COD");
  const returned = rate(cod.returnRate, "COD selesai atau diretur");

  const cods = (filter: Record<string, string>, n: number) => (n > 0 ? { href: ordersHref(shown, { payment: "cod", ...filter }) } : {});
  const parcelsOf = (courier: string, status: string, n: number) => <Opens href={n > 0 && ordersHref(shown, { courier, status })}>{angka(n)}</Opens>;

  return (
    <>
      <ConsoleSection id="kecepatan" title="Kecepatan kirim" data-testid="analytics-speed">
        <KpiStrip
          label="Kecepatan kirim"
          items={[
            { label: FACT.toShip, value: time(parcels.toShipMedianMin), note: was(past.toShipMedianMin) },
            { label: FACT.toArrive, value: time(parcels.toArriveMedianMin), note: was(past.toArriveMedianMin) },
            { label: "Paket dikirim", value: angka(parcels.shipped), note: !running(shown) ? <Delta now={parcels.shipped} before={past.shipped} /> : undefined },
            { label: FACT.late, value: angka(parcels.late), note: "sekarang, lewat 2 hari", ...(parcels.late > 0 && { href: "/seller/orders/ship?state=all" }) },
          ]}
        />
      </ConsoleSection>

      <ConsoleSection id="cod" title="Kinerja COD" data-testid="analytics-cod">
        <KpiStrip
          label="Tingkat konfirmasi, penolakan, dan retur COD"
          items={[
            { label: FACT.codConfirmed, ...confirmed },
            { label: FACT.codRejected, ...rejected, ...cods({ status: "cancelled" }, cod.rejected) },
            { label: "Diretur", ...returned, ...cods({ status: "returned" }, cod.returned) },
            { label: "Menunggu", value: angka(cod.awaiting), note: `dari ${angka(cod.total)} pesanan COD`, ...cods({ tab: "konfirmasi" }, cod.awaiting) },
          ]}
        />
      </ConsoleSection>

      {/* Side by side only when the lists are about as long. */}
      <div className={cn("grid min-w-0 gap-6", Math.abs(couriers.length - areas.length) < 2 && "xl:grid-cols-2")}>
        <ConsoleSection id="kurir" title="Kurir" data-testid="analytics-couriers">
          {couriers.length === 0 ? <Nothing>Belum ada paket dikirim di periode ini.</Nothing> : (
            <Table className="max-md:block">
              <caption className="sr-only">Paket per kurir di periode ini</caption>
              <TableHeader className="max-md:sr-only">
                <TableRow>
                  <TableHead>Kurir</TableHead>
                  <TableHead numeric>Dikirim</TableHead>
                  <TableHead numeric>Sampai</TableHead>
                  <TableHead numeric>Diretur</TableHead>
                  <TableHead numeric title={RATE_OF}>Tingkat retur</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-md:block">
                {couriers.map((c) => (
                  <TableRow key={c.courierCode} href={c.shipped > 0 ? ordersHref(shown, { courier: c.courierCode }) : undefined} className={cn(PHONE_ROW, c.shipped === 0 && STILL)}>
                    <TableCell className="w-full whitespace-normal max-md:pr-0!">
                      {c.shipped > 0 ? <Link href={ordersHref(shown, { courier: c.courierCode })} className="font-medium underline-offset-4 hover:underline">{c.courier}</Link> : <span className="font-medium">{c.courier}</span>}
                      {c.inTransit > 0 && <span className="mt-0.5 block text-xs text-muted-foreground max-md:hidden">{parcelsOf(c.courierCode, "shipped", c.inTransit)} di jalan</span>}
                      <PhoneLine parts={[[c.shipped, "dikirim"], [c.delivered, "sampai"], [c.returned, "diretur"], [c.inTransit, "di jalan"]]} />
                    </TableCell>
                    <TableCell numeric className="max-md:hidden">{angka(c.shipped)}</TableCell>
                    <TableCell numeric className="max-md:hidden">{parcelsOf(c.courierCode, "completed", c.delivered)}</TableCell>
                    <TableCell numeric className="max-md:hidden">{parcelsOf(c.courierCode, "returned", c.returned)}</TableCell>
                    <TableCell numeric className="font-medium"><Returns of={c.returnRate} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </ConsoleSection>

        <ConsoleSection id="area" title="Kota tujuan" data-testid="analytics-areas">
          {areas.length === 0 ? <Nothing>Belum ada pesanan yang dikirim di periode ini.</Nothing> : (
            <Table className="max-md:block">
              <caption className="sr-only">Kota tujuan, yang paling banyak diretur dulu</caption>
              <TableHeader className="max-md:sr-only">
                <TableRow>
                  <TableHead>Kota</TableHead>
                  <TableHead numeric>Pesanan</TableHead>
                  <TableHead numeric>Diretur</TableHead>
                  <TableHead numeric>Nilai pesanan</TableHead>
                  <TableHead numeric title={RATE_OF}>Tingkat retur</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-md:block">
                {areas.map((a) => (
                  <TableRow key={`${a.province}|${a.city}`} className={cn(PHONE_ROW, STILL)}>
                    <TableCell className="w-full whitespace-normal max-md:pr-0!">
                      <span className="block font-medium break-words">{a.city}</span>
                      {a.province && <span className="block text-xs text-muted-foreground max-md:hidden">{a.province}</span>}
                      <PhoneLine parts={[[a.orders, "pesanan"], [a.returned, "diretur"], rupiah(a.valueIdr)]} />
                    </TableCell>
                    <TableCell numeric className="max-md:hidden">{angka(a.orders)}</TableCell>
                    <TableCell numeric className="max-md:hidden">{angka(a.returned)}</TableCell>
                    <TableCell numeric className="max-md:hidden">{rupiah(a.valueIdr)}</TableCell>
                    <TableCell numeric className="font-medium"><Returns of={a.returnRate} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </ConsoleSection>
      </div>
    </>
  );
}
