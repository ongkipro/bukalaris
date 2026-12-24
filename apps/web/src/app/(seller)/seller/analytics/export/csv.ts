import { jakarta } from "@/components/charts/geometry.mts";
import { orderStatusLabel } from "@/lib/status";
import { issueCsvCell, sellerAnalytics, sellerCustomers, sellerFulfilment, sellerProducts, sellerPromotionResults, sellerTraffic, sellerTrend, type SellerScope } from "@bukalaris/db";
import { DEVICE_LABEL, FACT, METHOD_LABEL, SOURCE_LABEL, STEP_LABEL } from "../labels";
import type { Section } from "../range.mts";

type Cell = string | number | null;
type Sheet = { columns: readonly string[]; rows: Cell[][] };
type Range = { from: Date; to: Date };

/** A store with more products gets the best ones and a last line that says so. */
const PRODUCTS_MAX = 1_000;
const percent = (bps: number | null) => (bps === null ? null : bps / 100);

const SHEETS: Record<Section, (scope: SellerScope, range: Range, now: Date) => Promise<Sheet>> = {
  async ringkasan(scope, range, now) {
    const [t, orders] = await Promise.all([sellerTrend(scope, range, now), sellerFulfilment(scope, range, now)]);
    const clock = jakarta(now);
    // Hours that are still to come are not zero.
    const points = t.granularity === "hour" && jakarta(range.from).day === clock.day ? t.points.filter((p) => p.key <= clock.hour) : t.points;
    const kind = t.granularity === "hour" ? "Jam" : "Tanggal";
    return {
      columns: ["Kelompok", "Nama", "Kunjungan", "Pesanan", "Batal", "Nilai barang (Rp)"],
      rows: [
        ...points.map((p) => [kind, kind === "Jam" ? `${p.key}.00` : p.key, p.visits, p.orders, p.cancelled, p.value]),
        ...orders.payments.map((p) => ["Cara bayar", METHOD_LABEL[p.method], null, p.orders, null, p.valueIdr]),
        ...orders.statuses.map((s) => ["Status", orderStatusLabel[s.status], null, s.count, null, null]),
      ],
    };
  },
  async produk(scope, range, now) {
    const { rows: products, total } = await sellerProducts(scope, range, now, { size: PRODUCTS_MAX });
    return {
      columns: ["ID produk", "Produk", "Dilihat", "Masuk keranjang", "Pesanan", "Terjual", "Konversi (%)", "Diretur", "Stok", "Stok cukup (hari)", "Nilai barang (Rp)", "Nilai barang periode lalu (Rp)"],
      rows: [
        ...products.map((p) => [p.productId, p.title, p.views, p.cartAdds, p.orders, p.units, percent(p.conversionBps), p.returnedUnits, p.stock ?? "Tanpa batas", p.daysLeft, p.valueIdr, p.prevValueIdr]),
        ...(total > products.length ? [[null, `Hanya ${products.length} produk teratas dari ${total}`]] : []),
      ],
    };
  },
  async pengunjung(scope, range, now) {
    const t = await sellerTraffic(scope, range, now);
    return {
      columns: ["Kelompok", "Nama", "Kunjungan", "Pesanan", "Konversi (%)", "Nilai barang (Rp)"],
      rows: [
        ...(t.funnel ?? []).map((s) => ["Tahap", STEP_LABEL[s.step], ...(s.step === "order" ? [null, s.count] : [s.count, null]), null, null]),
        ...t.sources.map((s) => ["Asal", SOURCE_LABEL[s.source], s.visits, s.orders, percent(s.conversionBps), s.valueIdr]),
        ...t.devices.map((d) => ["Perangkat", DEVICE_LABEL[d.device], d.visits, null, null, null]),
      ],
    };
  },
  // No names: a file travels further than the page, and the number opens the customer's page.
  async pelanggan(scope, range, now) {
    const c = await sellerCustomers(scope, range, now);
    return {
      columns: ["Kelompok", "Nama", "Jumlah", "Nilai barang (Rp)"],
      rows: [
        ["Ringkasan", "Pembeli", c.buyers, null],
        ["Ringkasan", "Pembeli baru", c.newBuyers, null],
        ["Ringkasan", "Pembeli lama", c.returningBuyers, null],
        ["Ringkasan", "Sudah 2 kali beli atau lebih (%)", percent(c.repeatRateBps), null],
        ["Ringkasan", "Pesanan per pembeli", c.ordersPerBuyer, null],
        ...c.top.map((b) => ["Pembeli teratas (pesanan)", `Pelanggan ${b.customerId}`, b.orders, b.valueIdr]),
      ],
    };
  },
  async pengiriman(scope, range, now) {
    const [a, f] = await Promise.all([sellerAnalytics(scope, range, now), sellerFulfilment(scope, range, now)]);
    return {
      columns: ["Kelompok", "Nama", "Jumlah", "Sampai", "Diretur", "Di jalan", "Nilai pesanan (Rp)", "Tingkat retur (%)"],
      rows: [
        ["Ringkasan", `${FACT.toShip}, median (menit)`, f.toShipMedianMin, null, null, null, null],
        ["Ringkasan", `${FACT.toArrive}, median (menit)`, f.toArriveMedianMin, null, null, null, null],
        ["Ringkasan", `${FACT.late} sekarang`, f.late, null, null, null, null],
        ["COD", "Pesanan COD", a.cod.total, a.cod.delivered, a.cod.returned, null, null],
        ["COD", FACT.codConfirmed, a.cod.confirmed, null, null, null, null],
        ["COD", FACT.codRejected, a.cod.rejected, null, null, null, null],
        ...a.couriers.map((c) => ["Kurir", c.courier, c.shipped, c.delivered, c.returned, c.inTransit, null, percent(c.returnRate.bps)]),
        ...a.areas.map((c) => ["Kota", [c.city, c.province].filter(Boolean).join(", "), c.orders, c.delivered, c.returned, null, c.valueIdr, percent(c.returnRate.bps)]),
      ],
    };
  },
  async promosi(scope, range, now) {
    const p = await sellerPromotionResults(scope, range, now);
    return {
      columns: ["Kelompok", "Nama", "Keterangan", "Pesanan", "Terjual", "Nilai barang (Rp)", "Potongan (Rp)", "Komisi (Rp)"],
      rows: [
        ...p.vouchers.map((v) => ["Voucher", v.code, v.name, v.orders, null, v.valueIdr, v.discountIdr, null]),
        ...p.flashSales.map((s) => ["Flash sale", s.name, null, null, s.units, s.valueIdr, s.discountIdr, null]),
        ["Afiliasi", "Semua afiliasi", null, p.affiliates.orders, null, p.affiliates.valueIdr, null, p.affiliates.commissionIdr],
      ],
    };
  },
};

/** One part of the page as a file: UTF-8 with BOM, CRLF, every cell through the formula-safe helper. An unknown figure is an empty cell, never 0. */
export async function analyticsCsv(scope: SellerScope, section: Section, range: Range, now: Date): Promise<string> {
  const { columns, rows } = await SHEETS[section](scope, range, now);
  return "\uFEFF" + [columns, ...rows].map((r) => r.map(issueCsvCell).join(",")).join("\r\n") + "\r\n";
}
