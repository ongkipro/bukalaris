import { ConfirmSubmit } from "@/components/confirm-submit";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { rupiah, tanggal } from "@/lib/format";
import { consoleProviderHealth, paymentPlatformSettings } from "@bukalaris/db";
import { AccessDenied } from "../../access-denied";
import {
  publishFeeRateAction,
  recordAutoLarisSandboxPassAction,
  requestAutoLarisProductionAction,
  setAutoLarisProductionAction,
  setChannelLockAction,
} from "./actions";

export const metadata = { title: "Kesehatan provider" };

const BASE_LABEL: Record<string, string> = {
  goods_omset: "Omzet barang (%)",
  payable: "Total tagihan (%)",
  flat: "Tetap (Rp)",
};

const formatPercent = (bps: number) => `${(bps / 100).toLocaleString("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`;

function savedMessage(saved: string | undefined, approval: string | undefined, version: string | undefined): string | undefined {
  switch (saved) {
    case "channel_locked":
      return "Kanal pembayaran dikunci; tidak akan ditawarkan ke penjual maupun pembeli.";
    case "channel_unlocked":
      return "Kunci kanal pembayaran dibuka.";
    case "fee_rate_published":
      return version ? `Jadwal tarif versi ${version} diterbitkan. Pesanan lama tetap memakai versi saat dibuat.` : "Jadwal tarif baru diterbitkan.";
    case "sandbox_pass":
      return "Bukti uji sandbox AutoLaris tercatat.";
    case "production_requested":
      return approval
        ? `Pembukaan panggilan produksi AutoLaris diajukan (ID persetujuan #${approval}). Operator kedua menyetujuinya di Persetujuan, lalu terapkan dengan ID tersebut.`
        : "Pembukaan panggilan produksi AutoLaris diajukan untuk persetujuan operator kedua.";
    case "production_on":
      return "Panggilan produksi pada akun AutoLaris milik penjual dibuka.";
    case "production_off":
      return "Panggilan produksi pada akun AutoLaris milik penjual ditutup.";
    default:
      return undefined;
  }
}

export default async function ProvidersPage({ searchParams }: PageProps<"/admin/settings/providers">) {
  const g = await consoleGate("/admin/settings/providers");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { error, saved, approval, version } = await searchParams;
  const savedKey = typeof saved === "string" ? saved : undefined;
  const approvalParam = typeof approval === "string" && /^\d{1,15}$/.test(approval) ? approval : undefined;
  const versionParam = typeof version === "string" && /^\d{1,15}$/.test(version) ? version : undefined;
  const savedText = savedMessage(savedKey, approvalParam, versionParam);

  const [h, pay] = await Promise.all([consoleProviderHealth(g.op), paymentPlatformSettings(g.op)]);
  const canManage = g.caps.includes("providers.manage");
  const sw = pay.production;
  const rateEntries = Object.entries(pay.schedule.rates).sort(([a], [b]) => a.localeCompare(b));

  return (
    <section className="grid max-w-4xl gap-8">
      <PageHeader
        title="Kesehatan provider"
        description="Hasil terakhir yang tercatat di Log System dan pengaturan platform AutoLaris. Konsol ini tidak membaca atau menampilkan kredensial; rotasi dilakukan di penyimpanan rahasia."
      />
      <Notice error={typeof error === "string" ? error : undefined} saved={savedText ? savedKey : undefined} savedText={savedText} />

      <section aria-labelledby="health-heading" className="grid gap-2">
        <h2 id="health-heading" className="text-lg font-semibold">Status provider</h2>
        <Table>
          <caption className="sr-only">Provider</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Provider</TableHead>
              <TableHead>Kejadian terakhir</TableHead>
              <TableHead>Gagal terakhir</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {h.providers.map((p) => (
              <TableRow key={p.provider} data-testid={`provider-${p.provider}`}>
                <TableCell className="font-mono">{p.provider}</TableCell>
                <TableCell className="whitespace-normal">{p.lastEventAt ? <time dateTime={p.lastEventAt.toISOString()}>{tanggal(p.lastEventAt)}</time> : "—"}</TableCell>
                <TableCell className="whitespace-normal">{p.lastFailureAt ? <time dateTime={p.lastFailureAt.toISOString()}>{tanggal(p.lastFailureAt)}</time> : "—"}</TableCell>
                <TableCell>{p.lastEventAt === null ? <StatusBadge label="Tidak diketahui" tone="secondary" /> : p.lastFailureAt && p.lastFailureAt >= p.lastEventAt ? <StatusBadge label="Gagal terakhir" tone="destructive" /> : <StatusBadge label="Ada catatan, tanpa gagal terakhir" tone="success" />}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section aria-labelledby="gates" className="grid gap-2">
        <h2 id="gates" className="text-lg font-semibold">Saklar live (hanya baca, diatur lewat environment)</h2>
        <ul className="divide-y rounded-lg border text-sm">
          {h.liveGates.map((x) => (
            <li key={x.name} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span><span className="font-mono">{x.name}</span> · {x.on ? "menyala" : "mati"}</span>
              <StatusBadge label={x.on ? "Menyala" : "Mati"} tone={x.on ? "success" : "secondary"} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="autolaris-production-heading" className="grid gap-4 rounded-lg border p-4" data-testid="autolaris-production">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="autolaris-production-heading" className="text-lg font-semibold">Panggilan produksi pada akun AutoLaris milik penjual</h2>
          <StatusBadge label={sw?.enabled ? "Terbuka" : "Tertutup"} tone={sw?.enabled ? "success" : "secondary"} data-testid="autolaris-production-state" />
        </div>
        <p className="text-sm text-muted-foreground">
          Tertutup secara bawaan. Selama tertutup, panggilan ke akun AutoLaris lingkungan produksi milik penjual tidak dijalankan; akun sandbox tetap berjalan. Membuka produksi memerlukan bukti uji sandbox, tinjauan syarat penjual, dan persetujuan operator kedua; menutupnya berlaku seketika.
        </p>
        <p className="text-sm" data-testid="autolaris-sandbox-pass">
          {sw?.sandboxPassAt ? (
            <>Uji sandbox tercatat <time dateTime={sw.sandboxPassAt.toISOString()}>{tanggal(sw.sandboxPassAt)}</time>: <span className="break-words">{sw.sandboxPassEvidence}</span></>
          ) : (
            "Belum ada uji sandbox AutoLaris yang tercatat."
          )}
        </p>

        {canManage ? (
          <div className="grid gap-4 border-t pt-3">
            <form action={recordAutoLarisSandboxPassAction} className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end" aria-label="Catat uji sandbox AutoLaris">
              <CsrfField />
              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor="al-sandbox-evidence">Bukti uji sandbox</Label>
                <Input id="al-sandbox-evidence" name="evidence" required minLength={3} maxLength={500} placeholder="mis. laporan uji sandbox 2026-12-03" />
              </div>
              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor="al-sandbox-reason">Alasan pencatatan</Label>
                <Input id="al-sandbox-reason" name="reason" required minLength={3} maxLength={500} placeholder="mis. Semua kanal sandbox lolos" />
              </div>
              <SubmitButton variant="outline" pendingText="Mencatat…">Catat uji sandbox</SubmitButton>
            </form>

            {sw?.enabled ? (
              <form action={setAutoLarisProductionAction} className="grid gap-3 border-t pt-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" aria-label="Tutup panggilan produksi AutoLaris">
                <CsrfField />
                <input type="hidden" name="enabled" value="off" />
                <div className="grid min-w-0 gap-1.5">
                  <Label htmlFor="al-off-reason">Alasan penutupan</Label>
                  <Input id="al-off-reason" name="reason" required minLength={3} maxLength={500} placeholder="mis. Gangguan di penyedia pembayaran" />
                </div>
                <ConfirmSubmit
                  variant="destructive"
                  message="Tutup panggilan produksi pada akun AutoLaris milik penjual? Pesanan baru tidak akan memakai akun produksi sampai dibuka kembali."
                >
                  Tutup panggilan produksi
                </ConfirmSubmit>
              </form>
            ) : (
              <div className="grid gap-3 border-t pt-3">
                <form action={requestAutoLarisProductionAction} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" aria-label="Ajukan pembukaan produksi AutoLaris">
                  <CsrfField />
                  <div className="grid min-w-0 gap-1.5">
                    <Label htmlFor="al-req-reason">Alasan pembukaan</Label>
                    <Input id="al-req-reason" name="reason" required minLength={5} maxLength={500} placeholder="mis. Uji sandbox lolos, siap pilot" />
                  </div>
                  <SubmitButton pendingText="Mengajukan…">Ajukan pembukaan</SubmitButton>
                </form>

                <form action={setAutoLarisProductionAction} className="grid gap-3 md:grid-cols-[10rem_minmax(0,1fr)_auto] md:items-end" aria-label="Terapkan pembukaan produksi AutoLaris">
                  <CsrfField />
                  <input type="hidden" name="enabled" value="on" />
                  <div className="grid min-w-0 gap-1.5">
                    <Label htmlFor="al-approval-id">ID persetujuan</Label>
                    <Input id="al-approval-id" name="approvalId" inputMode="numeric" required pattern="[0-9]+" defaultValue={approvalParam ?? ""} className="tabular-nums" />
                  </div>
                  <div className="grid min-w-0 gap-1.5">
                    <Label htmlFor="al-apply-reason">Alasan penerapan</Label>
                    <Input id="al-apply-reason" name="reason" required minLength={3} maxLength={500} placeholder="mis. Disetujui operator kedua" />
                  </div>
                  <SubmitButton variant="outline" pendingText="Menerapkan…">Buka panggilan produksi</SubmitButton>
                </form>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground" data-testid="providers-readonly-note">
            Tampilan hanya baca. Perlu izin <span className="font-mono">providers.manage</span> untuk mengubah sakelar produksi, kunci kanal, atau jadwal tarif.
          </p>
        )}
      </section>

      <section aria-labelledby="locks-heading" className="grid gap-4 rounded-lg border p-4" data-testid="payment-channel-locks">
        <h2 id="locks-heading" className="text-lg font-semibold">Kanal pembayaran yang dikunci</h2>
        <p className="text-sm text-muted-foreground">
          Kanal yang dikunci tidak ditawarkan ke pembeli di checkout dan tidak dapat diaktifkan penjual. Setiap perubahan tercatat di audit.
        </p>

        {pay.locks.length === 0 ? (
          <EmptyState title="Tidak ada kanal yang dikunci">
            Semua kanal yang tersedia di jadwal tarif dapat dipakai sesuai pengaturan toko.
          </EmptyState>
        ) : (
          <Table>
            <caption className="sr-only">Daftar kanal pembayaran yang dikunci</caption>
            <TableHeader>
              <TableRow>
                <TableHead>Kanal</TableHead>
                <TableHead>Alasan</TableHead>
                <TableHead>Dikunci pada (WIB)</TableHead>
                {canManage && <TableHead>Tindakan</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {pay.locks.map((l) => (
                <TableRow key={l.channelCode} data-testid={`locked-channel-${l.channelCode}`}>
                  <TableCell className="font-mono font-medium">{l.channelCode}</TableCell>
                  <TableCell className="whitespace-normal break-words">{l.reason}</TableCell>
                  <TableCell className="whitespace-normal"><time dateTime={l.lockedAt.toISOString()}>{tanggal(l.lockedAt)}</time></TableCell>
                  {canManage && (
                    <TableCell className="whitespace-normal">
                      <form action={setChannelLockAction} className="grid gap-2 sm:grid-cols-[minmax(8rem,1fr)_auto] sm:items-center" aria-label={`Buka kunci kanal ${l.channelCode}`}>
                        <CsrfField />
                        <input type="hidden" name="channelCode" value={l.channelCode} />
                        <input type="hidden" name="locked" value="unlock" />
                        <Input name="reason" required minLength={3} maxLength={500} aria-label={`Alasan buka kunci ${l.channelCode}`} placeholder="Alasan buka kunci" />
                        <SubmitButton variant="outline" size="sm" pendingText="Membuka…">Buka kunci</SubmitButton>
                      </form>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {canManage && (
          <form action={setChannelLockAction} className="grid gap-3 border-t pt-3 md:grid-cols-[10rem_minmax(0,1fr)_auto] md:items-end" aria-label="Kunci kanal pembayaran">
            <CsrfField />
            <input type="hidden" name="locked" value="lock" />
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="lock-channel-code">Kode kanal</Label>
              <Input id="lock-channel-code" name="channelCode" required pattern="[A-Za-z0-9_-]{1,40}" maxLength={40} placeholder="mis. OVO atau QRIS" className="font-mono uppercase" />
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="lock-channel-reason">Alasan penguncian</Label>
              <Input id="lock-channel-reason" name="reason" required minLength={3} maxLength={500} placeholder="mis. Kanal dihentikan sementara oleh penyedia" />
            </div>
            <SubmitButton variant="destructive" pendingText="Mengunci…">Kunci kanal</SubmitButton>
          </form>
        )}
      </section>

      <section aria-labelledby="fees-heading" className="grid gap-4 rounded-lg border p-4" data-testid="payment-fee-rates">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="fees-heading" className="text-lg font-semibold">Jadwal tarif biaya pembayaran berversi</h2>
          <StatusBadge label={`Versi ${pay.schedule.version}`} tone="secondary" data-testid="fee-schedule-version" />
        </div>
        <p className="text-sm text-muted-foreground">
          Berlaku append-only: menerbitkan perubahan membuat versi baru tanpa mengubah pesanan lama. Kanal lain yang tidak disebut pada formulir otomatis disalin dari versi aktif.
        </p>

        <Table>
          <caption className="sr-only">Jadwal tarif biaya pembayaran aktif</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Kanal</TableHead>
              <TableHead>Dasar perhitungan</TableHead>
              <TableHead numeric>Persen</TableHead>
              <TableHead numeric>Biaya tetap</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rateEntries.map(([code, r]) => (
              <TableRow key={code} data-testid={`fee-rate-${code}`}>
                <TableCell className="font-mono font-medium">{code}</TableCell>
                <TableCell className="whitespace-normal">{BASE_LABEL[r.base] ?? r.base}</TableCell>
                <TableCell numeric>{r.base === "flat" ? "—" : formatPercent(r.rateBps)}</TableCell>
                <TableCell numeric>{rupiah(r.fixedIdr)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        {canManage && (
          <form action={publishFeeRateAction} className="grid gap-3 border-t pt-3 md:grid-cols-2" aria-label="Terbitkan versi tarif biaya pembayaran">
            <CsrfField />
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="fee-channel">Kode kanal</Label>
              <Input id="fee-channel" name="channelCode" required pattern="[A-Za-z0-9_-]{1,40}" maxLength={40} placeholder="mis. VABNI atau QRIS" className="font-mono uppercase" />
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="fee-base">Dasar perhitungan</Label>
              <NativeSelect id="fee-base" name="base" defaultValue="flat">
                <option value="flat">Tetap (Rp)</option>
                <option value="goods_omset">Omzet barang (%)</option>
                <option value="payable">Total tagihan (%)</option>
              </NativeSelect>
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="fee-percent">Persen (%)</Label>
              <Input id="fee-percent" name="ratePercent" type="number" inputMode="decimal" min={0} max={100} step={0.01} defaultValue={0} required className="tabular-nums" />
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="fee-fixed">Biaya tetap (Rp)</Label>
              <Input id="fee-fixed" name="fixedIdr" type="number" inputMode="numeric" min={0} max={1000000} step={1} defaultValue={0} required className="tabular-nums" />
            </div>
            <div className="grid min-w-0 gap-1.5 md:col-span-2">
              <Label htmlFor="fee-reason">Alasan penerbitan versi baru</Label>
              <Input id="fee-reason" name="reason" required minLength={3} maxLength={500} placeholder="mis. Konfirmasi tarif terbaru dari penyedia" />
            </div>
            <div className="md:col-span-2">
              <SubmitButton pendingText="Menerbitkan…">Terbitkan versi tarif baru</SubmitButton>
            </div>
          </form>
        )}

        {pay.versions.length > 0 && (
          <div className="grid gap-2 border-t pt-3">
            <h3 className="text-sm font-medium">Riwayat versi jadwal tarif</h3>
            <Table>
              <caption className="sr-only">Riwayat versi jadwal tarif</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Versi</TableHead>
                  <TableHead>Waktu (WIB)</TableHead>
                  <TableHead>Alasan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pay.versions.map((v) => (
                  <TableRow key={v.version} data-testid={`fee-version-${v.version}`}>
                    <TableCell className="font-mono tabular-nums">v{v.version}</TableCell>
                    <TableCell className="whitespace-normal">{v.createdAt ? <time dateTime={v.createdAt.toISOString()}>{tanggal(v.createdAt)}</time> : "—"}</TableCell>
                    <TableCell className="whitespace-normal break-words">{v.reason ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </section>
  );
}
