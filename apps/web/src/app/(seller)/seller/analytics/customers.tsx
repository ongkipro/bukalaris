import { RankBars } from "@/components/charts/rank-bars";
import { share } from "@/components/charts/geometry.mts";
import { ConsoleSection, KpiStrip, Nothing } from "@/components/console-section";
import { angka } from "@/lib/format";
import { sellerCustomers } from "@bukalaris/db";
import { Delta, type PartProps } from "./parts";
import { before, running } from "./range.mts";

export async function Customers({ scope, shown, now }: PartProps) {
  const [data, past] = await Promise.all([sellerCustomers(scope, shown.range, now), sellerCustomers(scope, before(shown.range), now)]);
  const fair = !running(shown);
  const none = <Nothing>Belum ada pembeli di periode ini.</Nothing>;
  return (
    <>
      <ConsoleSection id="pembeli" title="Yang beli di periode ini" data-testid="analytics-customers">
        {data.buyers === 0 ? none : (
          <KpiStrip
            label="Pembeli periode ini"
            items={[
              { label: "Pembeli", value: angka(data.buyers), note: fair && <Delta now={data.buyers} before={past.buyers} /> },
              { label: "Pembeli baru", value: angka(data.newBuyers), note: <>{share(data.newBuyers, data.buyers)} pembeli {fair && <Delta now={data.newBuyers} before={past.newBuyers} />}</> },
              { label: "Pernah beli sebelumnya", value: angka(data.returningBuyers), note: <>{share(data.returningBuyers, data.buyers)} pembeli {fair && <Delta now={data.returningBuyers} before={past.returningBuyers} />}</> },
              { label: "Pesanan per pembeli", value: data.ordersPerBuyer === null ? "—" : data.ordersPerBuyer.toLocaleString("id-ID", { maximumFractionDigits: 2 }) },
            ]}
          />
        )}
      </ConsoleSection>
      <ConsoleSection id="teratas" title="Pembeli teratas" data-testid="analytics-top-buyers">
        {data.top.length === 0 ? none : (
          <RankBars label="Pembeli dengan nilai barang tertinggi" unit="rupiah" rows={data.top.map((b) => ({ key: b.customerId, label: b.name, value: b.valueIdr, note: `${angka(b.orders)} pesanan`, href: `/seller/customers/${b.customerId}` }))} />
        )}
      </ConsoleSection>
    </>
  );
}
