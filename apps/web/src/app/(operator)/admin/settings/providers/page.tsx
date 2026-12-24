import { KeepForm } from "@/components/keep-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Code, ConsoleSection, Facts, Nothing, Panel } from "@/components/console-section";
import { Disclosure } from "@/components/disclosure";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { RowMenu } from "@/components/row-menu";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { rupiah, tanggal } from "@/lib/format";
import { consoleProviderHealth, gatewayEnabled, paymentPlatformSettings } from "@bukalaris/db";
import { LockOpenIcon } from "lucide-react";
import Link from "next/link";
import { AccessDenied } from "../../access-denied";
import {
  publishFeeRateAction,
  recordAutoLarisSandboxPassAction,
  requestAutoLarisProductionAction,
  setAutoLarisProductionAction,
  setChannelLockAction,
} from "./actions";
import { providerLabel } from "../../logs/shared";
import { keepPanelClass } from "../../cases/open-case-panel";

export const metadata = { title: "Kesehatan provider" };

const BASE_LABEL: Record<string, string> = {
  goods_omset: "Omzet barang (%)",
  payable: "Total tagihan (%)",
  flat: "Tetap (Rp)",
};

/** The switches of the server itself: what each one lets through, and what its being off means. */
const GATE: Record<string, readonly [string, string]> = {
  MENGANTAR_WRITE_ENABLED: ["Membuat pengiriman di Mengantar", "Mati. Tidak ada pengiriman yang dibuat di Mengantar."],
  SIGNALS_LIVE: ["Mengirim sinyal iklan", "Mati. Sinyal iklan hanya disimulasikan."],
};
/** The log window is 24 hours at most, so it ends just after the event. */
const logsAround = (provider: string, at: Date) => `/admin/logs?${new URLSearchParams({ provider, from: new Date(at.getTime() - 23 * 3_600_000).toISOString(), to: new Date(at.getTime() + 60_000).toISOString() })}`;

const formatPercent = (bps: number) => `${(bps / 100).toLocaleString("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`;

function savedMessage(saved: string | undefined, approval: string | undefined, version: string | undefined): string | undefined {
  switch (saved) {
    case "channel_locked":
      return "Kanal dikunci dan tidak lagi ditawarkan ke penjual maupun pembeli.";
    case "channel_unlocked":
      return "Kunci kanal dibuka.";
    case "fee_rate_published":
      return version ? `Tarif versi ${version} diterbitkan. Pesanan lama tetap memakai tarif lamanya.` : "Tarif baru diterbitkan.";
    case "sandbox_pass":
      return "Bukti uji sandbox AutoLaris tercatat.";
    case "production_requested":
      return approval
        ? `Pembukaan produksi AutoLaris diajukan (ID persetujuan #${approval}). Terapkan setelah orang kedua setuju.`
        : "Pembukaan produksi AutoLaris diajukan ke operator kedua.";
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

  const hasGateway = gatewayEnabled();
  const [h, pay] = await Promise.all([consoleProviderHealth(g.op), hasGateway ? paymentPlatformSettings(g.op) : Promise.resolve(null)]);
  const canReadLogs = g.caps.includes("logs.read");
  const canManage = g.caps.includes("providers.manage");
  const sw = pay?.production ?? null;
  const rateEntries = pay ? Object.entries(pay.schedule.rates).sort(([a], [b]) => a.localeCompare(b)) : [];

  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title="Kesehatan provider"
      />
      <Notice error={typeof error === "string" ? error : undefined} saved={savedText ? savedKey : undefined} savedText={savedText} />

      <Table cards aria-label="Penyedia">
        <TableHeader>
          <TableRow>
            <TableHead>Penyedia</TableHead>
            <TableHead>Keadaan</TableHead>
            {canReadLogs && <TableHead><span className="sr-only">Log</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {h.providers.map((p) => {
            const failed = p.lastFailureAt && p.lastEventAt && p.lastFailureAt >= p.lastEventAt;
            const at = p.lastEventAt && <time dateTime={p.lastEventAt.toISOString()}>{tanggal(p.lastEventAt)}</time>;
            return (
              <TableRow key={p.provider} data-testid={`provider-${p.provider}`}>
                <TableCell place="name" className="font-medium">{providerLabel(p.provider)}</TableCell>
                <TableCell place="state" className="whitespace-normal">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <StatusBadge label={!at ? "Belum dipakai" : failed ? "Bermasalah" : "Berjalan"} tone={!at ? "secondary" : failed ? "destructive" : "success"} />
                    <span className="text-muted-foreground">{!at ? "Tidak ada kejadian selama 30 hari." : failed ? <>Kejadian terakhir gagal, {at}.</> : <>Kejadian terakhir tidak gagal, {at}.</>}</span>
                  </span>
                </TableCell>
                {canReadLogs && <TableCell place="step" className="text-right">{p.lastEventAt && <Link href={logsAround(p.provider, p.lastEventAt)} className={buttonVariants({ variant: "outline", size: "sm" })}>Lihat log<span className="sr-only"> {providerLabel(p.provider)}</span></Link>}</TableCell>}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {hasGateway && pay && (
        <>
          <ConsoleSection
            id="autolaris-production-heading"
            title="Panggilan produksi pada akun AutoLaris milik penjual"
            action={<StatusBadge label={sw?.enabled ? "Terbuka" : "Tertutup"} tone={sw?.enabled ? "success" : "secondary"} data-testid="autolaris-production-state" />}
            description="Perlu uji sandbox, tinjauan syarat dan persetujuan orang kedua; menutup langsung berlaku."
            data-testid="autolaris-production"
          >
            <p className="text-sm" data-testid="autolaris-sandbox-pass">
              {sw?.sandboxPassAt ? (
                <>Uji sandbox tercatat <time dateTime={sw.sandboxPassAt.toISOString()}>{tanggal(sw.sandboxPassAt)}</time>: <span className="break-words">{sw.sandboxPassEvidence}</span></>
              ) : (
                "Belum ada uji sandbox AutoLaris yang tercatat."
              )}
            </p>

            {canManage ? (
              <div className="grid gap-6">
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
                  <form action={setAutoLarisProductionAction} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" aria-label="Tutup panggilan produksi AutoLaris">
                    <CsrfField />
                    <input type="hidden" name="enabled" value="off" />
                    <div className="grid min-w-0 gap-1.5">
                      <Label htmlFor="al-off-reason">Alasan penutupan</Label>
                      <Input id="al-off-reason" name="reason" required minLength={3} maxLength={500} placeholder="mis. Gangguan di penyedia pembayaran" />
                    </div>
                    <ConfirmSubmit
                      variant="destructive"
                      title="Tutup panggilan produksi AutoLaris?"
                      message="Pesanan baru tidak memakai akun produksi AutoLaris sampai dibuka lagi."
                    >
                      Tutup panggilan produksi
                    </ConfirmSubmit>
                  </form>
                ) : (
                  <div className="grid gap-6">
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
                        <Label htmlFor="al-approval-id">ID persetujuan{approvalParam ? ` (#${approvalParam})` : ""}</Label>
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
                Hanya baca. Untuk mengubah, perlu izin <span className="font-mono">providers.manage</span>.
              </p>
            )}
          </ConsoleSection>

          <ConsoleSection
            id="locks-heading"
            title="Kanal yang dikunci"
            action={canManage && (
              <SidePanel name="kunci-kanal" title="Kunci kanal pembayaran" description="Kanal hilang dari checkout dan tidak bisa diaktifkan penjual." trigger="Kunci kanal" triggerVariant="outline">
                <KeepForm action={setChannelLockAction} className={keepPanelClass} aria-label="Kunci kanal pembayaran">
                  <PanelBody>
                    <input type="hidden" name="locked" value="lock" />
                    <div className="grid min-w-0 gap-1.5">
                      <Label htmlFor="lock-channel-code">Kode kanal</Label>
                      <Input id="lock-channel-code" name="channelCode" required pattern="[A-Za-z0-9_\-]{1,40}" maxLength={40} placeholder="mis. OVO atau QRIS" className="font-mono uppercase" />
                    </div>
                    <div className="grid min-w-0 gap-1.5">
                      <Label htmlFor="lock-channel-reason">Alasan penguncian</Label>
                      <Input id="lock-channel-reason" name="reason" required minLength={3} maxLength={500} placeholder="mis. Kanal dihentikan sementara oleh penyedia" />
                    </div>
                  </PanelBody>
                  <PanelFooter><SubmitButton variant="destructive" pendingText="Mengunci…">Kunci kanal</SubmitButton></PanelFooter>
                </KeepForm>
              </SidePanel>
            )}
            data-testid="payment-channel-locks"
          >
            {pay.locks.length === 0 ? (
              <Nothing>Tidak ada kanal yang dikunci.</Nothing>
            ) : (
              <Table cards>
                <caption className="sr-only">Daftar kanal pembayaran yang dikunci</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Kanal</TableHead>
                    <TableHead>Alasan</TableHead>
                    <TableHead>Dikunci pada (WIB)</TableHead>
                    {canManage && <TableHead><span className="sr-only">Tindakan</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pay.locks.map((l) => (
                    <TableRow key={l.channelCode} data-testid={`locked-channel-${l.channelCode}`}>
                      <TableCell place="name" className="font-mono font-medium">{l.channelCode}</TableCell>
                      <TableCell place="fact" className="whitespace-normal break-words">{l.reason}</TableCell>
                      <TableCell place="state" className="whitespace-normal"><time dateTime={l.lockedAt.toISOString()}>{tanggal(l.lockedAt)}</time></TableCell>
                      {canManage && (
                        <TableCell place="menu" className="text-right">
                          <RowMenu
                            label={`Aksi untuk kanal ${l.channelCode}`}
                            items={[{
                              label: "Buka kunci",
                              icon: <LockOpenIcon />,
                              action: setChannelLockAction.bind(null, {}),
                              fields: { channelCode: l.channelCode, locked: "unlock" },
                              confirm: { title: `Buka kunci kanal ${l.channelCode}?`, ask: { name: "reason", label: `Alasan buka kunci ${l.channelCode}`, placeholder: "Tercatat di audit", minLength: 3, maxLength: 500 } },
                            }]}
                          />
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}

          </ConsoleSection>

          <ConsoleSection
            id="fees-heading"
            title={<>Tarif biaya pembayaran <StatusBadge label={`Versi ${pay.schedule.version}`} tone="secondary" data-testid="fee-schedule-version" /></>}
            action={canManage && (
              <SidePanel name="tarif" title="Ubah tarif kanal" description="Pesanan lama tetap memakai tarif lamanya." trigger="Ubah tarif" triggerVariant="outline">
                <KeepForm action={publishFeeRateAction} className={keepPanelClass} aria-label="Terbitkan versi tarif biaya pembayaran">
                  <PanelBody>
                    <div className="grid min-w-0 gap-1.5">
                      <Label htmlFor="fee-channel">Kode kanal</Label>
                      <Input id="fee-channel" name="channelCode" required pattern="[A-Za-z0-9_\-]{1,40}" maxLength={40} placeholder="mis. VABNI atau QRIS" className="font-mono uppercase" />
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
                    <div className="grid min-w-0 gap-1.5">
                      <Label htmlFor="fee-reason">Alasan penerbitan versi baru</Label>
                      <Input id="fee-reason" name="reason" required minLength={3} maxLength={500} placeholder="mis. Konfirmasi tarif terbaru dari penyedia" />
                    </div>
                  </PanelBody>
                  <PanelFooter><SubmitButton pendingText="Menerbitkan…">Terbitkan versi tarif baru</SubmitButton></PanelFooter>
                </KeepForm>
              </SidePanel>
            )}
            data-testid="payment-fee-rates"
          >
            <Table cards>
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
                    <TableCell place="name" className="font-mono font-medium">{code}</TableCell>
                    <TableCell place="fact" className="whitespace-normal">{BASE_LABEL[r.base] ?? r.base}</TableCell>
                    <TableCell numeric place="state">{r.base === "flat" ? "—" : formatPercent(r.rateBps)}</TableCell>
                    <TableCell numeric place="amount">{rupiah(r.fixedIdr)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            {pay.versions.length > 0 && (
              <div className="grid gap-2 pt-2">
                <h3 className="text-sm font-semibold">Riwayat versi</h3>
                <Table cards>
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
                        <TableCell place="name" className="font-mono tabular-nums">v{v.version}</TableCell>
                        <TableCell place="amount" className="whitespace-normal">{v.createdAt ? <time dateTime={v.createdAt.toISOString()}>{tanggal(v.createdAt)}</time> : "—"}</TableCell>
                        <TableCell place="fact" className="whitespace-normal break-words">{v.reason ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </ConsoleSection>
        </>
      )}

      <Panel id="gates">
        <Disclosure title="Referensi teknis">
          <Facts items={h.liveGates.map((x) => [<>{GATE[x.name]?.[0] ?? x.name} <Code>{x.name}</Code></>, x.on ? "Menyala." : (GATE[x.name]?.[1] ?? "Mati.")] as const)} />
        </Disclosure>
      </Panel>
    </section>
  );
}
