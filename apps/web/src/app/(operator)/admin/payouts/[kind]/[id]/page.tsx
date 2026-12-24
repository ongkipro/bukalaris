import { Code, ConsoleSection, Nothing, Panel } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { APPROVAL_ACTION_LABEL, APPROVAL_STATUS } from "@/lib/console-labels";
import { allowed } from "@/lib/context";
import { payoutStatusLabel, payoutStatusTone, refundReasonLabel, refundStatusLabel, refundStatusTone } from "@/lib/finance";
import { rupiah, tanggal } from "@/lib/format";
import { transferDetail, type PlatformCapability, type TransferDetail } from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "../../../access-denied";
import { claimAction, completeAction, executeApprovalAction, executeRejectAction, rejectDirectAction, reopenRefundAction, requestApprovalAction, requestRejectAction, unknownAction } from "./actions";

export const metadata = { title: "Rincian pencairan" };

const SAVED: Record<string, string> = {
  requested: "Permintaan persetujuan dikirim. Jalankan di sini setelah orang kedua menyetujui.",
  approved: "Disetujui. Klaim dulu sebelum mengirim uang.",
  claimed: "Klaim aktif 30 menit. Transfer, lalu catat buktinya.",
  unknown: "Hasil dicatat TIDAK DIKETAHUI. Dana tetap ditahan; jangan kirim ulang.",
  done: "Bukti dicatat. Transfer selesai.",
  rejected: "Keputusan dijalankan. Untuk penarikan, dana kembali ke penjual.",
  reject_requested: "Permintaan persetujuan penolakan dikirim. Menunggu orang kedua.",
  reopened: "Refund dibuka kembali. Pembeli perlu mengisi rekening lagi.",
};
const REJECT_ACTION = { payout: "payout.reject_processing", refund: "refund.fail" } as const;
const APPROVE_ACTION = { payout: "payout.approve_transfer", refund: "refund.approve_transfer" } as const;

export default async function TransferDetailPage({ params, searchParams }: PageProps<"/admin/payouts/[kind]/[id]">) {
  const g = await consoleGate("/admin/payouts/[kind]/[id]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { kind: rawKind, id: rawId } = await params;
  const { error, saved } = await searchParams;
  if ((rawKind !== "payout" && rawKind !== "refund") || !/^[0-9]{1,15}$/.test(rawId)) notFound();
  const kind = rawKind;
  const id = Number(rawId);
  const needed: PlatformCapability = kind === "payout" ? "payouts.process" : "refunds.process";
  if (!g.caps.includes(needed)) return <AccessDenied capability={needed} />;
  // The whole page is one disclosure of bank values (the snapshot and the approval text that embeds it): the service records it as a `full` access event before it returns.
  let d: TransferDetail | null | undefined;
  try {
    d = await allowed(transferDetail(g.op, kind, id));
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "not_found") notFound();
    throw err;
  }
  if (!d) return <AccessDenied capability={needed} />;
  const mine = (key: string, status: string) => d.approvals.find((a) => a.actionKey === key && a.status === status && a.requestedBy === g.userId);
  const waitingApprove = d.approvals.find((a) => a.actionKey === APPROVE_ACTION[kind] && a.status === "pending");
  const readyApprove = mine(APPROVE_ACTION[kind], "approved");
  const waitingReject = d.approvals.find((a) => a.actionKey === REJECT_ACTION[kind] && a.status === "pending");
  const readyReject = mine(REJECT_ACTION[kind], "approved");
  const initial = kind === "payout" ? "requested" : "pending";
  const claimLive = d.claimedBy === g.userId && d.claimExpiresAt !== null && new Date(d.claimExpiresAt) > new Date();
  const iAmReporter = d.claimedBy === g.userId && d.transferUnknownAt !== null;
  const label = kind === "payout" ? payoutStatusLabel : refundStatusLabel;
  const tone = kind === "payout" ? payoutStatusTone : refundStatusTone;

  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: `/admin/payouts?kind=${kind}`, label: "Antrean" }}
        title={`${kind === "payout" ? "Penarikan" : "Refund"} #${d.id}`}
        badge={<StatusBadge label={label[d.status] ?? d.status} tone={tone[d.status] ?? "secondary"} data-testid="transfer-status" />}
        description={<>Toko {g.caps.includes("finance.read") ? <Link href={`/admin/stores/${d.storeId}/ledger`} className="underline underline-offset-4">{d.storeName}</Link> : d.storeName} · {rupiah(d.amountIdr)}{d.orderId ? <> · pesanan #{d.orderId}</> : null}</>}
      />
      <Notice error={error} saved={typeof saved === "string" ? saved : undefined} savedText={typeof saved === "string" ? SAVED[saved] : undefined} />
      <p className="text-sm text-warning">Data pribadi. Aksesmu tercatat (kasus <span className="font-mono">{kind}:{d.id}</span>) dan berlaku 10 menit.</p>

      <ConsoleSection
        id="tindakan"
        title="Langkah berikutnya"
        action={(
          <>
            {kind === "payout" && d.status === initial && (
              <SidePanel name="tolak" title="Tolak penarikan" description="Dana kembali ke penjual." triggerVariant="outline" triggerSize="sm" trigger="Tolak">
                <form action={rejectDirectAction.bind(null, kind, id)} className={panelFormClass} data-testid="reject-direct">
                  <PanelBody>
                    <CsrfField />
                    <div className="grid gap-1.5"><Label htmlFor="reject-reason">Alasan menolak</Label><Input id="reject-reason" name="reason" required minLength={5} maxLength={500} /></div>
                  </PanelBody>
                  <PanelFooter><SubmitButton variant="destructive" pendingText="Menolak…">Tolak penarikan</SubmitButton></PanelFooter>
                </form>
              </SidePanel>
            )}
            {d.status === "processing" && !readyReject && !waitingReject && (
              <SidePanel name="tolak" title="Tidak ada transfer yang terkirim" description="Penolakan perlu orang kedua dan bukti dari bank." triggerVariant="outline" triggerSize="sm" trigger="Tolak">
                <form action={requestRejectAction.bind(null, kind, id)} className={panelFormClass} data-testid="request-reject">
                  <PanelBody>
                    <CsrfField />
                    <div className="grid gap-1.5"><Label htmlFor="rej-reason">Alasan</Label><Input id="rej-reason" name="reason" required minLength={5} maxLength={500} /></div>
                    <div className="grid gap-1.5"><Label htmlFor="rej-ref">Referensi bukti bank (tidak ada transfer)</Label><Input id="rej-ref" name="noTransferEvidenceRef" required minLength={6} maxLength={120} autoComplete="off" /></div>
                  </PanelBody>
                  <PanelFooter><SubmitButton pendingText="Mengirim…">Minta persetujuan penolakan</SubmitButton></PanelFooter>
                </form>
              </SidePanel>
            )}
            {kind === "refund" && d.status === "pending" && !readyReject && !waitingReject && (
              <SidePanel name="gagal" title="Refund gagal" description="Perlu orang kedua. Dana pembeli tetap terutang." triggerVariant="outline" triggerSize="sm" trigger="Refund gagal">
                <form action={requestRejectAction.bind(null, kind, id)} className={panelFormClass} data-testid="request-reject">
                  <PanelBody>
                    <CsrfField />
                    <div className="grid gap-1.5"><Label htmlFor="fail-reason">Alasan refund gagal</Label><Input id="fail-reason" name="reason" required minLength={5} maxLength={500} /></div>
                  </PanelBody>
                  <PanelFooter><SubmitButton pendingText="Mengirim…">Minta persetujuan gagal</SubmitButton></PanelFooter>
                </form>
              </SidePanel>
            )}
          </>
        )}
      >
        {d.status === initial && (readyApprove ? (
          <form action={executeApprovalAction.bind(null, kind, id)} className="grid gap-2.5" data-testid="execute-approval">
            <CsrfField />
            <p className="text-sm">Orang kedua sudah menyetujui (<span className="font-mono">#{readyApprove.id}</span>).</p>
            <div><SubmitButton pendingText="Menjalankan…">Setujui untuk transfer</SubmitButton></div>
          </form>
        ) : waitingApprove ? (
          <p className="text-sm" data-testid="waiting-approval">Menunggu orang kedua di <Link href="/admin/approvals" className="font-medium underline underline-offset-4">Persetujuan</Link> (<span className="font-mono">#{waitingApprove.id}</span>).</p>
        ) : kind === "refund" && !d.account ? (
          <p className="text-sm">Menunggu pembeli mengisi rekening tujuan.</p>
        ) : (
          <form action={requestApprovalAction.bind(null, kind, id)} className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" data-testid="request-approval">
            <CsrfField />
            <div className="grid gap-1.5">
              <Label htmlFor="approve-reason">Alasan permintaan persetujuan transfer</Label>
              <Input id="approve-reason" name="reason" required minLength={5} maxLength={500} />
            </div>
            <SubmitButton pendingText="Mengirim…">Minta persetujuan transfer</SubmitButton>
          </form>
        ))}

        {d.status === "processing" && !claimLive && !d.transferUnknownAt && (
          <form action={claimAction.bind(null, kind, id)} className="grid gap-2.5" data-testid="claim">
            <CsrfField />
            <p className="text-sm">Klaim dulu sebelum transfer. Berlaku 30 menit, hanya untukmu. Butuh verifikasi dua langkah dalam 5 menit terakhir.</p>
            <div><SubmitButton pendingText="Mengklaim…">Klaim transfer ini</SubmitButton></div>
          </form>
        )}
        {d.status === "processing" && (claimLive || iAmReporter) && (
          <form action={completeAction.bind(null, kind, id)} encType="multipart/form-data" className="grid gap-3 sm:grid-cols-2" data-testid="complete">
            <CsrfField />
            <div className="grid gap-1.5">
              <Label htmlFor="evidenceRef">Referensi transfer bank</Label>
              <Input id="evidenceRef" name="evidenceRef" required minLength={6} maxLength={120} autoComplete="off" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="receipt">Bukti transfer (PNG, JPEG, WebP, PDF, maks. 10 MB)</Label>
              <Input id="receipt" name="receipt" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" required />
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-2">Referensi dan berkas harus yang belum pernah dipakai.</p>
            <div className="sm:col-span-2"><SubmitButton pendingText="Mencatat…">Catat transfer selesai</SubmitButton></div>
          </form>
        )}
        {d.status === "processing" && claimLive && !d.transferUnknownAt && (
          <form action={unknownAction.bind(null, kind, id)} className="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="unknown">
            <CsrfField />
            <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">Tidak yakin uangnya terkirim? Dana tetap ditahan dan tidak bisa dikirim lagi.</p>
            <SubmitButton variant="outline" size="sm" pendingText="Mencatat…">Hasil transfer tidak diketahui</SubmitButton>
          </form>
        )}
        {d.status === "processing" && !claimLive && d.transferUnknownAt && !iAmReporter && <p className="text-sm">Menunggu staf yang mentransfer mencatat hasilnya dari bukti bank.</p>}

        {(d.status === "processing" || (kind === "refund" && d.status === "pending")) && (readyReject ? (
          <form action={executeRejectAction.bind(null, kind, id)} className="grid gap-2.5" data-testid="execute-reject">
            <CsrfField />
            <input type="hidden" name="approvalId" value={readyReject.id} />
            <p className="text-sm">
              {d.status === "processing" ? <>Orang kedua menyetujui bahwa <strong>tidak ada transfer yang terkirim</strong></> : "Orang kedua sudah menyetujui"} (<span className="font-mono">#{readyReject.id}</span>).
              {kind === "payout" ? " Dana kembali ke penjual." : " Dana pembeli tetap terutang."}
            </p>
            <div><SubmitButton variant="destructive" pendingText="Menjalankan…">{d.status === "processing" ? "Jalankan penolakan" : "Jalankan: refund gagal"}</SubmitButton></div>
          </form>
        ) : waitingReject && (
          <p className="text-sm">{kind === "refund" && d.status === "pending" ? "Kegagalan refund" : "Penolakan"} menunggu orang kedua di <Link href="/admin/approvals" className="font-medium underline underline-offset-4">Persetujuan</Link> (<span className="font-mono">#{waitingReject.id}</span>).</p>
        ))}

        {kind === "refund" && d.status === "failed" && (
          <form action={reopenRefundAction.bind(null, id)} className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" data-testid="reopen">
            <CsrfField />
            <div className="grid gap-1.5"><Label htmlFor="reopen-reason">Alasan dibuka kembali (pembeli tetap berhak atas dananya)</Label><Input id="reopen-reason" name="reason" required minLength={5} maxLength={500} /></div>
            <SubmitButton pendingText="Membuka…">Buka kembali</SubmitButton>
          </form>
        )}
        {(d.status === "paid" || d.status === "completed" || d.status === "rejected") && <p className="text-sm text-muted-foreground">Sudah final dan tidak bisa diubah.</p>}
      </ConsoleSection>

      <Panel>
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3 [overflow-wrap:anywhere]" data-testid="transfer-snapshot">
          <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Bank</dt><dd data-testid="snap-bank">{d.bank ?? "belum diisi"}</dd></div>
          <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Nomor rekening</dt><dd className="font-mono font-medium" data-testid="snap-account">{d.account ?? "belum diisi"}</dd></div>
          <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Nama pemilik</dt><dd data-testid="snap-holder">{d.holder ?? "belum diisi"}</dd></div>
          <div className="grid gap-0.5">
            <dt className="text-xs text-muted-foreground">{kind === "payout" ? "Nama vs pemilik akun toko" : "Nama vs nama pembeli"}</dt>
            <dd data-testid="snap-check" className={d.holderCheck === "mismatch" ? "font-semibold text-destructive" : undefined}>
              {d.holderCheck === "match" ? "Cocok" : d.holderCheck === "mismatch" ? "BERBEDA, periksa sebelum menyetujui" : "Belum diperiksa"}
            </dd>
          </div>
          <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Dibuat</dt><dd>{tanggal(new Date(d.createdAt))}</dd></div>
          {d.composition && (
            <div className="grid gap-0.5 sm:col-span-2 lg:col-span-3">
              <dt className="text-xs text-muted-foreground">Komposisi refund</dt>
              <dd className="tabular-nums">Barang {rupiah(d.composition.goodsIdr)} + ongkir {rupiah(d.composition.shippingIdr)} + biaya admin {rupiah(d.composition.feeIdr)}{d.reason ? <> · {refundReasonLabel[d.reason] ?? d.reason}</> : null}</dd>
            </div>
          )}
          {d.claimedBy && (
            <div className="grid gap-0.5">
              <dt className="text-xs text-muted-foreground">Klaim</dt>
              <dd className="font-mono break-all">{d.claimedBy === g.userId ? "kamu" : d.claimedBy} sampai {d.claimExpiresAt ? tanggal(new Date(d.claimExpiresAt)) : "—"}</dd>
            </div>
          )}
          {d.transferUnknownAt && (
            <div className="grid gap-0.5 sm:col-span-2 lg:col-span-3">
              <dt className="text-xs text-muted-foreground">Hasil transfer</dt>
              <dd className="font-semibold text-destructive" data-testid="unknown-flag">TIDAK DIKETAHUI sejak {tanggal(new Date(d.transferUnknownAt))}. Dana tetap ditahan, jangan kirim ulang.</dd>
            </div>
          )}
          {d.evidenceRef && (
            <div className="grid gap-0.5">
              <dt className="text-xs text-muted-foreground">Referensi bukti</dt>
              <dd className="font-mono break-all" data-testid="evidence-ref">{d.evidenceRef}</dd>
            </div>
          )}
          {d.rejectionReason && (
            <div className="grid gap-0.5 sm:col-span-2 lg:col-span-3">
              <dt className="text-xs text-muted-foreground">Alasan keputusan</dt>
              <dd className="break-words">{d.rejectionReason}</dd>
            </div>
          )}
        </dl>
      </Panel>

      <ConsoleSection
        id="persetujuan"
        title="Persetujuan"
        description={<>Diputuskan orang kedua, bukan pemohon, di <Link href="/admin/approvals" className="font-medium text-foreground underline underline-offset-4">Persetujuan</Link>.</>}
      >
        {d.approvals.length === 0 ? (
          <Nothing>Belum ada permintaan persetujuan.</Nothing>
        ) : (
          <ul className="divide-y text-sm">
            {d.approvals.map((a) => (
              <li key={a.id} className="grid gap-2.5 py-4 first:pt-1" data-testid={`approval-${a.id}`}>
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">#{a.id}</span>
                  <span className="font-medium">{APPROVAL_ACTION_LABEL[a.actionKey] ?? a.actionKey}</span>
                  <StatusBadge label={APPROVAL_STATUS[a.status]?.[0] ?? a.status} tone={APPROVAL_STATUS[a.status]?.[1] ?? "secondary"} />
                  <Code>{a.actionKey}</Code>
                  <span className="text-muted-foreground">oleh {a.requestedBy === g.userId ? "kamu" : a.requestedBy}{a.decidedBy ? `, diputuskan ${a.decidedBy === g.userId ? "kamu" : a.decidedBy}` : ""}</span>
                </p>
                <p className="break-words text-muted-foreground">Alasan: {a.reason}</p>
                <pre data-testid="payload" className="max-h-48 overflow-auto rounded-lg bg-canvas px-3.5 py-2.5 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{a.payloadCanonical}</pre>
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">SHA-256: <span className="font-mono" data-testid="payload-sha">{a.payloadSha256}</span></p>
              </li>
            ))}
          </ul>
        )}
      </ConsoleSection>
    </section>
  );
}
