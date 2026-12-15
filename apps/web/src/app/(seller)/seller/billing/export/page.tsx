import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sellerScope } from "@/lib/context";
import { readNotice } from "@/lib/errors";
import { INVOICE_EXPORT_EARLIEST, INVOICE_EXPORT_MAX_DAYS, invoiceExportDefaults } from "@bukalaris/db";

export const metadata = { title: "Ekspor invoice — Bukalaris" };

const isYmd = (v: string | string[] | undefined): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const ymd = (v: string | string[] | undefined, fallback: string) => (isYmd(v) ? v : fallback);
/** The refused date as typed (it may not exist, e.g. 2026-02-30, so it is not reformatted), with non-breaking hyphens so it never splits across lines. */
const asTyped = (v: string) => v.replaceAll("-", "\u2011");

/** SC-31 (T-66 screen, T-71 service): the date-range form for the HTTP-29 download; a plain GET form, so it works without JavaScript. */
export default async function InvoiceExportPage({ searchParams }: PageProps<"/seller/billing/export">) {
  const { error, from, to } = await searchParams;
  const refusal = readNotice(error);
  await sellerScope();
  const d = invoiceExportDefaults();
  return (
    <section className="grid max-w-xl gap-6">
      <PageHeader
        title="Ekspor invoice langganan"
        description="Unduh invoice langganan toko ini sebagai CSV untuk pembukuan: nomor, periode, DPP, PPN, total dan status persis seperti tersimpan."
        back={{ href: "/seller/billing", label: "Kembali ke langganan" }}
      />
      {/* A successful download does not leave the page, so the notice names the refused range: it reads as the earlier attempt. */}
      <Notice alert={refusal ? `Unduhan${isYmd(from) && isYmd(to) ? ` ${asTyped(from)} s.d. ${asTyped(to)}` : ""} ditolak: ${refusal}` : undefined} />
      <form method="get" action="/seller/billing/invoices/export" className="grid gap-4 rounded-lg border p-4" aria-label="Unduh invoice langganan sebagai CSV">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="from">Dari tanggal</Label>
            <Input id="from" name="from" type="date" required defaultValue={ymd(from, d.from)} min={INVOICE_EXPORT_EARLIEST} max={d.to} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="to">Sampai tanggal</Label>
            <Input id="to" name="to" type="date" required defaultValue={ymd(to, d.to)} min={INVOICE_EXPORT_EARLIEST} max={d.to} />
          </div>
        </div>
        <p className="text-sm text-muted-foreground" id="export-help">
          Berdasarkan tanggal invoice dibuat (WIB); kedua tanggal ikut dihitung, maksimum {INVOICE_EXPORT_MAX_DAYS} hari per unduhan. Nominal dalam rupiah tanpa titik, tanggal akhir periode tidak termasuk. Buka dengan Google Sheets atau Excel (Data → Dari Teks/CSV).
        </p>
        <Button type="submit" className="justify-self-start" aria-describedby="export-help">Unduh CSV</Button>
      </form>
    </section>
  );
}
