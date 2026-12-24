import { ConsoleSection } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sellerScope } from "@/lib/context";
import { readNotice } from "@/lib/errors";
import { INVOICE_EXPORT_EARLIEST, INVOICE_EXPORT_MAX_DAYS, invoiceExportDefaults } from "@bukalaris/db";
import { DownloadIcon } from "lucide-react";

export const metadata = { title: "Unduh tagihan — Bukalaris" };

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
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title="Unduh tagihan langganan"
        back={{ href: "/seller/billing", label: "Kembali ke langganan" }}
      />
      {/* A successful download does not leave the page, so the notice names the refused range: it reads as the earlier attempt. */}
      <Notice alert={refusal ? `Unduhan${isYmd(from) && isYmd(to) ? ` ${asTyped(from)} s.d. ${asTyped(to)}` : ""} ditolak: ${refusal}` : undefined} />
      <ConsoleSection
        id="rentang"
        title="Rentang tanggal"
        split
        description={`Tanggal tagihan dibuat (WIB), maksimal ${INVOICE_EXPORT_MAX_DAYS} hari.`}
      >
        <form method="get" action="/seller/billing/invoices/export" className="grid gap-4" aria-label="Unduh tagihan langganan sebagai CSV">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="from">Dari tanggal</Label>
              <Input id="from" name="from" type="date" required defaultValue={ymd(from, d.from)} min={INVOICE_EXPORT_EARLIEST} max={d.to} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="to">Sampai tanggal</Label>
              <Input id="to" name="to" type="date" required defaultValue={ymd(to, d.to)} min={INVOICE_EXPORT_EARLIEST} max={d.to} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground" id="export-help">
            Di CSV, tanggal akhir periode tidak termasuk.
          </p>
          <Button type="submit" className="justify-self-start" aria-describedby="export-help">
            <DownloadIcon data-icon="inline-start" aria-hidden />Unduh CSV
          </Button>
        </form>
      </ConsoleSection>
    </section>
  );
}
