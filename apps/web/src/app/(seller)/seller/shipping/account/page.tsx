import { Capped } from "@/components/pager";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection, Facts } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { EmptyState } from "@/components/empty-state";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { currentUser, sellerScope } from "@/lib/context";
import { rupiah, tanggal } from "@/lib/format";
import { can, displayableCategory, shippingSync } from "@bukalaris/db";
import Link from "next/link";
import { Disclosure } from "@/components/disclosure";
import { confirmDedicatedAction, removeWebhookSecretAction, requestAccountScanAction, resolveForeignParcelAction, setWebhookSecretAction } from "./actions";

export const metadata = { title: "Akun Mengantar — Bukalaris" };

// SC-34 (T-115): the store's link with its OWN Mengantar account. The screen names Mengantar on purpose (the seller holds the account). It shows
// the dedicated-account confirmation, the webhook address and whether a Webhook Secret is stored (never the secret), the sync state with the
// foreign parcels, and Mengantar's balance and invoices read-only with their read time.

const SAVED: Record<string, string> = {
  dedicated: "Akun dikonfirmasi khusus untuk toko ini.",
  secret: "Webhook Secret tersimpan. Semua pemilik toko diberi tahu lewat email.",
  secret_removed: "Webhook Secret dihapus. Status paket tetap diperbarui berkala.",
  scan: "Pemeriksaan akun Mengantar diminta. Hasilnya muncul sebentar lagi.",
  scan_pending: "Pemeriksaan akun sudah diminta; hasilnya muncul sebentar lagi.",
  resolved: "Paket asing ditandai sudah ditangani.",
};
const INVOICE_TYPE: Record<string, string> = { typeWithdraw: "Penarikan", typeAddBalance: "Isi saldo", typePayment: "Pembayaran", typeReconciliation: "Rekonsiliasi", typeRefund: "Pengembalian" };

export default async function MengantarAccountPage({ searchParams }: PageProps<"/seller/shipping/account">) {
  const scope = await sellerScope();
  const { error, saved } = await searchParams;
  const savedKey = typeof saved === "string" ? saved : undefined;
  if (!can(scope, "shipping.manage"))
    return (
      <section className="grid max-w-4xl gap-6">
        <PageHeader title="Akun Mengantar" back={{ href: "/seller/shipping", label: "Pengiriman" }} />
        <EmptyState kind="none" title="Hanya untuk pemilik toko" />
      </section>
    );
  const owner = can(scope, "integrations.manage");
  const [sync, user] = await Promise.all([shippingSync(scope), currentUser()]);
  const mfa = !!user?.twoFactorEnabled;
  // Only a check that succeeded makes this green; until the first one nothing is known. A check from before the confirmation of the present key may
  // have read another account.
  const outdated = !!sync.mirror.readAt && (!sync.dedicated.confirmedAt || sync.mirror.readAt < sync.dedicated.confirmedAt);
  const state = sync.foreign.length > 0 ? { label: "Tidak sinkron", tone: "warning" as const } : !sync.mirror.readAt ? { label: "Belum diperiksa", tone: "secondary" as const } : sync.scanError ? { label: "Pemeriksaan gagal", tone: "warning" as const } : outdated ? { label: "Perlu diperiksa ulang", tone: "warning" as const } : { label: "Sinkron", tone: "success" as const };
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title="Akun Mengantar"
        back={{ href: "/seller/shipping", label: "Pengiriman" }}
        description="Uang ongkir dan COD diselesaikan langsung dengan Mengantar."
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED[savedKey] : undefined} />

      {!sync.connected ? (
        <EmptyState title="Akun Mengantar belum terhubung" action={<Link href="/seller/payments" className={buttonVariants()}>Buka Akun & rekening</Link>}>
          Pakai akun Mengantar baru, khusus untuk toko ini.
        </EmptyState>
      ) : (
        <>
          <ConsoleSection
            id="dedicated"
            title="Akun khusus toko"
            split
            description={sync.dedicated.confirmedAt ? undefined : "Akun yang sudah berisi pesanan lain ditolak."}
            action={<StatusBadge data-testid="dedicated-state" label={sync.dedicated.confirmedAt ? "Terkonfirmasi" : "Belum dikonfirmasi"} tone={sync.dedicated.confirmedAt ? "success" : "warning"} />}
            data-testid="dedicated"
          >
            {sync.dedicated.confirmedAt ? (
              <p className="text-sm" data-testid="dedicated-at">Dikonfirmasi {tanggal(sync.dedicated.confirmedAt)}.</p>
            ) : owner ? (
              <form action={confirmDedicatedAction} className="grid gap-3" aria-label="Konfirmasi akun khusus">
                <CsrfField />
                <label className="flex min-h-11 items-start gap-2.5 text-sm sm:min-h-6">
                  <Checkbox name="confirmed" required className="mt-0.5" />
                  <span>Akun Mengantar ini baru dan hanya dipakai toko ini; saya tidak akan membuat paket di akun ini dari aplikasi atau sistem lain.</span>
                </label>
                <SubmitButton className="justify-self-start" pendingText="Memeriksa akun…">Konfirmasi akun khusus</SubmitButton>
              </form>
            ) : (
              <p className="text-sm text-muted-foreground" role="note">Hanya pemilik toko yang bisa mengonfirmasi akun.</p>
            )}
          </ConsoleSection>

          <ConsoleSection
            id="webhook"
            title="Webhook status paket"
            split
            description="Opsional, supaya status paket lebih cepat masuk."
            action={<StatusBadge data-testid="webhook-state" label={sync.webhook.secretSet ? "Secret tersimpan" : "Belum diatur"} tone={sync.webhook.secretSet ? "success" : "secondary"} />}
            data-testid="webhook"
          >
            {sync.webhookUrl ? (
              <div className="grid min-w-0 gap-4 text-sm">
                <div className="grid gap-1.5">
                  <p className="font-medium">1. Pasang alamat ini di Mengantar (Pengaturan → Integrasi, tab Webhook)</p>
                  <p className="text-muted-foreground">Tab Webhook belum ada? Minta tim Mengantar mengaktifkannya.</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="min-w-0 rounded bg-canvas px-2 py-1 font-mono text-xs break-all" data-testid="webhook-url">{sync.webhookUrl}</code>
                    <CopyButton value={sync.webhookUrl} label="alamat webhook" daily />
                  </div>
                </div>
                <div className="grid gap-2">
                  <p className="font-medium">2. Salin Webhook Secret dari Mengantar, lalu simpan di bawah</p>
                  {sync.webhook.secretSet && sync.webhook.sealedAt && <p data-testid="webhook-sealed-at">Tersimpan sejak {tanggal(sync.webhook.sealedAt)}, tidak ditampilkan lagi.</p>}
                  <p className="text-muted-foreground" data-testid="webhook-last">{sync.webhook.lastWebhookAt ? `Webhook terakhir diterima ${tanggal(sync.webhook.lastWebhookAt)}.` : "Belum ada webhook yang diterima."}</p>
                </div>
                {owner && !mfa && (
                  <p role="note" className="rounded-lg bg-warning-soft px-4 py-3 text-sm" data-testid="mfa-needed">
                    Secret baru bisa disimpan setelah verifikasi dua langkah aktif.{" "}
                    <Link href="/account/security?next=/seller/shipping/account" className="inline-flex min-h-6 items-center font-medium underline underline-offset-4 max-sm:min-h-11">Aktifkan di Keamanan akun</Link>
                  </p>
                )}
                {owner && mfa &&
                  (sync.webhook.secretSet ? (
                    <Disclosure title="Ganti atau hapus secret" open={!!error}>
                      <div className="grid gap-4">
                        <SecretForm key={sync.webhook.sealedAt?.getTime()} replace />
                        <form action={removeWebhookSecretAction} className="mt-2 flex flex-wrap items-end gap-2" aria-label="Hapus Webhook Secret">
                          <CsrfField />
                          <div className="grid gap-2">
                            <Label htmlFor="remove-code">Kode verifikasi</Label>
                            <Input id="remove-code" name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" required className="w-32" />
                          </div>
                          <ConfirmSubmit variant="destructive" message="Hapus Webhook Secret? Webhook dari Mengantar akan ditolak; status paket tetap diperbarui berkala.">Hapus secret</ConfirmSubmit>
                        </form>
                      </div>
                    </Disclosure>
                  ) : (
                    <SecretForm />
                  ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground" role="note" data-testid="webhook-after-dedicated">Alamatnya muncul setelah akun dikonfirmasi khusus toko ini.</p>
            )}
          </ConsoleSection>

          <ConsoleSection
            id="sync"
            title="Sinkronisasi paket"
            split
            action={<StatusBadge data-testid="sync-state" {...state} />}
            data-testid="sync"
          >
            <div className="grid min-w-0 gap-4 text-sm">
              <p className="text-muted-foreground empty:hidden" data-testid="sync-last">
                {sync.lastScanAt && `Terakhir diperiksa ${tanggal(sync.lastScanAt)}.`} {sync.scanError}
              </p>
              <form action={requestAccountScanAction}>
                <CsrfField />
                <SubmitButton variant="outline" pendingText="Meminta…">Periksa akun sekarang</SubmitButton>
              </form>
              {sync.foreign.length > 0 && (
                <div className="mt-2 grid gap-3" data-testid="foreign-parcels">
                  <p className="text-muted-foreground">
                    Paket ini tidak dibuat lewat Bukalaris, jadi tidak diimpor. Periksa dulu di Mengantar sebelum menandainya.
                  </p>
                  <Capped shown={sync.foreign.length} cap={200}>yang lain muncul setelah sebagian ditandai sudah ditangani</Capped>
                  <ul className="divide-y">
                    {sync.foreign.map((p) => (
                      <li key={p.id} className="grid gap-3 py-4 first:pt-0" data-testid={`foreign-${p.providerOrderId}`}>
                        <Facts
                          columns={2}
                          items={[
                            ["ID order Mengantar", <span key="o" className="font-mono">{p.providerOrderId}</span>],
                            ["Resi", <span key="r" className="font-mono">{p.trackingNumber ?? "Resi belum ada"}</span>],
                            ["Status di Mengantar", displayableCategory(p.providerStatus) ?? "–"],
                            ["Ditemukan", tanggal(p.firstSeenAt)],
                          ]}
                        />
                        <form action={resolveForeignParcelAction} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" aria-label={`Tandai ${p.providerOrderId} sudah ditangani`}>
                          <CsrfField />
                          <input type="hidden" name="id" value={p.id} />
                          <div className="grid gap-2">
                            <Label htmlFor={`note-${p.id}`}>Catatan</Label>
                            <Input id={`note-${p.id}`} name="note" required minLength={5} maxLength={300} placeholder="mis. paket lama dari toko offline, sudah dihapus" />
                          </div>
                          <SubmitButton size="sm" className="max-sm:h-11">Tandai sudah ditangani</SubmitButton>
                        </form>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </ConsoleSection>

          <ConsoleSection
            id="money"
            title="Saldo dan tagihan Mengantar"
            split
            description="Angka dari Mengantar; Bukalaris tidak memegang uang ini."
            data-testid="mengantar-money"
          >
            {sync.mirror.readAt ? (
              <div className="grid min-w-0 gap-4">
                <Facts
                  columns={2}
                  items={[
                    ["Saldo Mengantar", <span key="b" className="text-base font-semibold tabular-nums" data-testid="mengantar-balance">{rupiah(sync.mirror.balanceIdr)}</span>],
                    ["Dibaca", <span key="r" data-testid="mengantar-read-at">{tanggal(sync.mirror.readAt)}</span>],
                  ]}
                />
                {sync.mirror.invoices.length > 0 ? (
                  <Table cards data-testid="mengantar-invoices">
                    <caption className="sr-only">Tagihan dan mutasi Mengantar</caption>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Nomor</TableHead>
                        <TableHead>Jenis</TableHead>
                        <TableHead>Waktu</TableHead>
                        <TableHead numeric>Jumlah</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sync.mirror.invoices.map((i) => (
                        <TableRow key={i.invNumber}>
                          <TableCell place="name" className="font-mono text-xs break-all whitespace-normal">{i.invNumber}</TableCell>
                          <TableCell place="state" className="whitespace-normal">{INVOICE_TYPE[i.type] ?? "Transaksi lain"}</TableCell>
                          <TableCell place="fact" className="text-xs text-muted-foreground">{i.createdAt && !Number.isNaN(Date.parse(i.createdAt)) && tanggal(new Date(i.createdAt))}</TableCell>
                          <TableCell numeric place="amount" className="font-medium">{rupiah(i.total ?? i.amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="text-sm text-muted-foreground">Belum ada tagihan.</p>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground" data-testid="mengantar-not-read">Belum dibaca. Tekan Periksa akun sekarang.</p>
            )}
          </ConsoleSection>
        </>
      )}
    </section>
  );
}

function SecretForm({ replace = false }: { replace?: boolean }) {
  return (
    <KeepForm action={setWebhookSecretAction} className="grid gap-3 sm:grid-cols-2 [&>[role=alert]]:sm:col-span-2" aria-label="Simpan Webhook Secret">
      <div className="grid gap-2">
        <Label htmlFor="secret">{replace ? "Webhook Secret baru" : "Webhook Secret"}</Label>
        <Input id="secret" name="secret" type="password" autoComplete="new-password" spellCheck={false} required minLength={8} maxLength={256} aria-describedby="secret-help" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="secret-code">Kode verifikasi dua langkah (6 angka)</Label>
        <Input id="secret-code" name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" required className="sm:max-w-48" />
      </div>
      <p id="secret-help" className="text-xs text-muted-foreground sm:col-span-2">Kalau kunci API diganti, simpan lagi Webhook Secret yang baru.</p>
      <SubmitButton className="justify-self-start">Simpan secret</SubmitButton>
    </KeepForm>
  );
}
