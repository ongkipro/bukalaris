import { KeepForm } from "@/components/keep-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { OrderStatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { rupiah, tanggal } from "@/lib/format";
import { paymentShortLabel } from "@/lib/status";
import { can, CLOSED_STATUSES, DomainError, findBuyerOrders, gatewayEnabled } from "@bukalaris/db";
import { DownloadIcon } from "lucide-react";
import Link from "next/link";
import { redactAction, redactSessionsAction } from "./actions";

export const metadata = { title: "Data pembeli — Bukalaris" };

// T-43 (SEC-19, PRIV-4): owner-only mechanism to locate one buyer's data in this store, hand it
// over as JSON, and irreversibly redact the contact fields of chosen orders. Legal applicability
// is the privacy owner's call (docs/13-COMPLIANCE-PRIVACY.md); this page only executes it.

type Found = Awaited<ReturnType<typeof findBuyerOrders>>;

export default async function SellerPrivacyPage({ searchParams }: PageProps<"/seller/privacy">) {
  const { error, saved, q, sessions } = await searchParams;
  const scope = await sellerScope();
  const manage = can(scope, "privacy.manage");
  const keyword = typeof q === "string" ? q.trim() : "";
  let found: Found | undefined;
  let searchError: string | undefined;
  if (manage && keyword) {
    try {
      found = await findBuyerOrders(scope, keyword);
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      searchError = err.message;
    }
  }
  const open = found?.orders.filter((o) => !CLOSED_STATUSES.includes(o.status)) ?? [];
  const savedCount = typeof saved === "string" ? Number(saved) : NaN;
  const providerCopyAccounts = gatewayEnabled() ? "akun Mengantar atau AutoLaris milik toko" : "akun Mengantar milik toko";

  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader title="Data pembeli" description="Cari data satu pembeli untuk diunduh atau dihapus atas permintaannya." />
      <Notice
        error={error}
        saved={Number.isFinite(savedCount) ? saved : undefined}
        savedText={
          sessions === "1"
            ? `Kontak yang diketik pembeli di ${savedCount} keranjang tertinggal dihapus permanen.`
            : savedCount > 0
              ? `Data kontak ${savedCount} pesanan dihapus permanen.`
              : "Tidak ada yang dihapus: data pesanan ini sudah dihapus sebelumnya."
        }
      />

      {!manage && (
        <p role="note" className="text-sm text-muted-foreground">Hanya pemilik toko yang bisa mengunduh atau menghapus data pembeli.</p>
      )}

      {manage && (
        <>
          <ConsoleSection
            id="cari-pembeli"
            title="Cari data pembeli"
            split
          >
            <form method="get" action="/seller/privacy" className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div className="grid gap-2">
                <Label htmlFor="q">Nomor HP atau email pembeli</Label>
                <Input
                  id="q"
                  name="q"
                  defaultValue={keyword}
                  required
                  minLength={5}
                  maxLength={254}
                  autoComplete="off"
                  placeholder="mis. 0812… atau nama@contoh.com"
                  aria-describedby={searchError ? "q-error" : undefined}
                  aria-invalid={searchError ? true : undefined}
                />
              </div>
              <Button type="submit" variant="outline" className="max-sm:h-11">Cari</Button>
            </form>
            {searchError && <p id="q-error" role="alert" className="text-sm text-destructive">{searchError}</p>}
          </ConsoleSection>

          {found && found.orders.length === 0 && found.sessions === 0 && (
            <EmptyState filtered title={`Tidak ada pesanan untuk ${found.key.kind === "phone" ? "nomor" : "email"} ini di toko ini.`} data-testid="privacy-empty">
              Data yang sudah dihapus tidak bisa dicari.
            </EmptyState>
          )}

          {found && found.orders.length > 0 && (
            <KeepForm action={redactAction} className="grid min-w-0 gap-6" data-testid="privacy-results">
              <input type="hidden" name="q" value={keyword} />
              <ConsoleSection
                id="hasil-pesanan"
                title="Pesanan pembeli"
                description={
                  <>
                    {found.orders.length} pesanan dengan {found.key.kind === "phone" ? "nomor" : "email"} <span className="font-mono text-foreground">{found.key.value}</span>.
                  </>
                }
                action={
                  <a href={`/seller/privacy/export?q=${encodeURIComponent(keyword)}`} download className={buttonVariants({ variant: "outline" })} data-testid="privacy-export">
                    <DownloadIcon data-icon="inline-start" aria-hidden />Unduh JSON
                  </a>
                }
              >
                <Table cards>
                  <caption className="sr-only">Pesanan pembeli yang cocok</caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10"><span className="sr-only">Pilih</span></TableHead>
                      <TableHead>Pesanan</TableHead>
                      <TableHead>Waktu</TableHead>
                      <TableHead>Pembeli</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead numeric>Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {found.orders.map((o) => (
                      <TableRow key={o.id} data-testid={`privacy-order-${o.id}`}>
                        <TableCell place="tick">
                          <label className="-m-2 inline-flex size-11 cursor-pointer items-center justify-center sm:size-8">
                            <Checkbox name="orderId" value={o.id} aria-label={`Pilih pesanan #${o.id}`} />
                          </label>
                        </TableCell>
                        <TableCell place="name">
                          <Link href={`/seller/orders/${o.id}`} className="font-mono text-xs font-medium tabular-nums underline-offset-4 hover:underline">#{o.id}</Link>
                          <span className="block truncate text-xs text-muted-foreground"><span className="sm:hidden">{o.buyerName} · {tanggal(o.createdAt)} · </span>{paymentShortLabel[o.paymentMethod]}</span>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          <time dateTime={o.createdAt.toISOString()}>{tanggal(o.createdAt)}</time>
                        </TableCell>
                        <TableCell className="whitespace-normal">
                          <span className="[overflow-wrap:anywhere]">{o.buyerName}</span>
                        </TableCell>
                        <TableCell place="state">
                          <OrderStatusBadge status={o.status} />
                        </TableCell>
                        <TableCell place="amount" numeric className="font-medium">{rupiah(o.total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ConsoleSection>

              <ConsoleSection
                id="hapus-kontak"
                title="Hapus data kontak pesanan terpilih"
                danger
                data-testid="privacy-redact"
                description="Nama, nomor HP, alamat, email, konteks iklan, isi email pesanan, dan catatan toko dihapus permanen. Nominal, item, status, dan resi tetap ada."
              >
                <p role="note" className="text-sm" data-testid="privacy-provider-notice">
                  Salinan di {providerCopyAccounts} tidak ikut terhapus. Salinan itu tanggung jawabmu.
                </p>
                {open.length > 0 && (
                  <div className="grid gap-3 text-sm">
                    <label className="flex min-h-11 items-start gap-2.5 sm:min-h-6">
                      <Checkbox name="override" className="mt-0.5" />
                      <span>
                        Tetap hapus pesanan yang belum selesai/dibatalkan (#{open.map((o) => o.id).join(", #")}). Tanpa ini, pesanan itu ditolak.
                      </span>
                    </label>
                    <div className="grid gap-2">
                      <Label htmlFor="reason">Alasan (wajib bila tetap hapus)</Label>
                      <Textarea id="reason" name="reason" rows={2} minLength={5} maxLength={500} placeholder="mis. permintaan pembeli lewat WhatsApp pada 7 Okt" />
                    </div>
                  </div>
                )}
                <ConfirmSubmit variant="destructive" className="justify-self-start" message="Hapus data kontak pesanan terpilih secara permanen? Tindakan ini tidak bisa dibatalkan.">
                  Hapus data terpilih
                </ConfirmSubmit>
              </ConsoleSection>
            </KeepForm>
          )}

          {found && found.sessions > 0 && (
            <ConsoleSection
              id="keranjang-tertinggal"
              title="Keranjang tertinggal"
              danger
              data-testid="privacy-sessions"
              description={`${found.sessions} keranjang tertinggal menyimpan ${found.key.kind === "phone" ? "nomor" : "email"} ini; otomatis dihapus setelah 30 hari.`}
            >
              <form action={redactSessionsAction} className="flex flex-wrap gap-2">
                <CsrfField />
                <input type="hidden" name="q" value={keyword} />
                {found.orders.length === 0 && (
                  <a href={`/seller/privacy/export?q=${encodeURIComponent(keyword)}`} download className={buttonVariants({ variant: "outline" })} data-testid="privacy-export-sessions">
                    <DownloadIcon data-icon="inline-start" aria-hidden />Unduh JSON
                  </a>
                )}
                <ConfirmSubmit variant="destructive" message="Hapus kontak di keranjang tertinggal ini secara permanen? Tindakan ini tidak bisa dibatalkan.">
                  Hapus kontak keranjang tertinggal
                </ConfirmSubmit>
              </form>
            </ConsoleSection>
          )}
        </>
      )}
    </section>
  );
}
