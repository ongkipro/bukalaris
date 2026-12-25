import { KeepForm } from "@/components/keep-form";
import { ApprovalStep } from "@/components/approval-step";
import { ShareBar } from "@/components/charts/share-bar";
import { ConsoleSection, Panel } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { BATCH_STATUS_LABEL, BATCH_STATUS_TONE } from "@/lib/finance";
import { angka, rupiah, tanggal, tanggalIso } from "@/lib/format";
import { auditNames, liveApproval, reconciliationBatchDetail } from "@bukalaris/db";
import { cn } from "cn";
import { notFound } from "next/navigation";
import { AccessDenied } from "../../../access-denied";
import { applyBatchAction, submitBatchAction, voidBatchAction, voidItemAction, voidStaleBatchAction } from "./actions";
import { keepPanelClass } from "../../../cases/open-case-panel";

export const metadata = { title: "Batch rekonsiliasi COD" };

const SAVED: Record<string, string> = {
  prepared: "Batch disiapkan sebagai draf.",
  submitted: "Batch diajukan. Terapkan di sini setelah orang kedua menyetujui.",
  stale_voided: "Batch lama dibatalkan. Siapkan ulang dari bukti yang sama.",
  applied: "Batch diterapkan. Dana masuk Saldo Tersedia penjual di pelepasan berikutnya.",
  item_voided: "Baris dihapus; pesanannya tetap belum direkonsiliasi.",
  voided: "Batch dibatalkan.",
};

export default async function BatchPage({ params, searchParams }: PageProps<"/admin/money/cod-reconciliation/[batchId]">) {
  const g = await consoleGate("/admin/money/cod-reconciliation/[batchId]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { batchId: raw } = await params;
  const { error, saved } = await searchParams;
  if (!/^[0-9]{1,15}$/.test(raw)) notFound();
  const id = Number(raw);
  const d = await reconciliationBatchDetail(g.op, id);
  if (!d) notFound();
  const { batch, items, stale } = d;
  const live = items.filter((i) => !i.voided);
  const breaks = live.filter((i) => i.brk);
  const mine = batch.preparedBy === g.userId;
  const { people } = await auditNames(g.op.exec, [batch.preparedBy, batch.approvedBy], []);
  const who = (id: string | null) => (id === g.userId ? "kamu" : (people[id ?? ""] ?? "staf yang sudah pergi"));
  const editable = batch.status === "draft" && mine;
  const sum = (rows: typeof items) => rows.reduce((n, i) => n + i.evidenceAmountIdr, 0);
  const expected = live.reduce((n, i) => n + i.codAmountIdr, 0);
  const request = batch.status === "pending_approval" ? await liveApproval(g.op, { actionKey: "cod.reconcile_release", targetKind: "reconciliation_batch", targetId: String(id) }) : null;

  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: "/admin/money/cod-reconciliation", label: "Rekonsiliasi COD" }}
        title={`Batch #${batch.id}`}
        badge={<StatusBadge label={BATCH_STATUS_LABEL[batch.status] ?? batch.status} tone={BATCH_STATUS_TONE[batch.status] ?? "secondary"} data-testid="batch-status" />}
        action={stale ? (
          <SidePanel name="batal" title="Batalkan batch lama" description={`${stale === "no_account" ? "Tanpa akun pengiriman" : "Isinya beda dari yang disetujui"}. Uang tidak bergerak.`} triggerVariant="outline" trigger="Batalkan batch lama">
            <KeepForm action={voidStaleBatchAction.bind(null, id)} className={keepPanelClass} data-testid="void-stale-batch">
              <PanelBody><div className="grid gap-1.5"><Label htmlFor="stale-reason">Alasan pembatalan</Label><Input id="stale-reason" name="reason" required minLength={5} maxLength={300} /></div></PanelBody>
              <PanelFooter><SubmitButton variant="destructive" pendingText="Membatalkan…">Batalkan batch lama</SubmitButton></PanelFooter>
            </KeepForm>
          </SidePanel>
        ) : mine && (batch.status === "draft" || batch.status === "pending_approval") && (
          <SidePanel name="batal" title="Batalkan batch" description="Tidak ada uang yang bergerak." triggerVariant="outline" trigger="Batalkan batch">
            <KeepForm action={voidBatchAction.bind(null, id)} className={keepPanelClass}>
              <PanelBody><div className="grid gap-1.5"><Label htmlFor="void-reason">Alasan pembatalan batch</Label><Input id="void-reason" name="reason" required minLength={5} maxLength={500} /></div></PanelBody>
              <PanelFooter><SubmitButton variant="destructive" pendingText="Membatalkan…">Batalkan batch</SubmitButton></PanelFooter>
            </KeepForm>
          </SidePanel>
        )}
        description={<>Referensi <span className="font-mono">{batch.evidenceRef}</span> · disiapkan {who(batch.preparedBy)} · {tanggal(new Date(batch.createdAt))}{batch.approvedBy ? <> · disetujui {who(batch.approvedBy)}</> : null}</>}
      />
      <Notice error={error} saved={typeof saved === "string" ? saved : undefined} savedText={typeof saved === "string" ? SAVED[saved] : undefined} />
      {stale && <p role="note" className="text-sm font-medium text-destructive">{stale === "no_account" ? "Batch ini tidak mencatat akun pengiriman" : "Isi batch beda dari yang disetujui"}. Batalkan, lalu siapkan ulang.</p>}
      {breaks.length > 0 && batch.status === "draft" && (
        <p role="note" className="rounded-lg bg-danger-soft px-3.5 py-2.5 text-sm" data-testid="batch-breaks">
          <strong>{breaks.length} selisih</strong> dengan laporan kurir. Hapus barisnya sebelum mengajukan.
        </p>
      )}

      <Panel>
        <ShareBar label="Baris batch menurut kecocokan" unit="rupiah" parts={[{ key: "ok", label: "Cocok", value: sum(live.filter((i) => !i.brk)), hue: "done" }, { key: "off", label: "Selisih", value: sum(breaks), hue: "stop" }]} />
        <Table cards data-testid="batch-items">
          <caption className="sr-only">Baris batch</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Pesanan</TableHead><TableHead>Baris kurir</TableHead><TableHead numeric>Diharapkan</TableHead><TableHead numeric>Diterima</TableHead><TableHead numeric>Selisih</TableHead>
              {editable && <TableHead><span className="sr-only">Tindakan</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((i) => (
              <TableRow key={i.id} className={i.voided ? "text-muted-foreground line-through decoration-muted-foreground/50" : undefined} data-testid={`item-${i.orderId}`}>
                <TableCell place="name" className="whitespace-normal [overflow-wrap:anywhere]"><span className="max-sm:block max-sm:truncate">#{i.orderId} <span className="text-muted-foreground">· {i.storeName}</span></span>{i.voided && <span className="sr-only"> dihapus</span>}{i.reconciledAt && <span className="block text-xs text-muted-foreground">Direkonsiliasi {tanggal(new Date(i.reconciledAt))}</span>}</TableCell>
                <TableCell place="fact" className="whitespace-normal [overflow-wrap:anywhere]"><span className="font-mono text-xs">{i.evidenceLineRef}</span> <span className="text-xs text-muted-foreground sm:block">{tanggalIso(i.evidenceDate)}</span></TableCell>
                <TableCell numeric>{rupiah(i.codAmountIdr)}</TableCell>
                <TableCell numeric place="amount">{rupiah(i.evidenceAmountIdr)}</TableCell>
                <TableCell numeric place="state" className={cn("max-sm:text-left max-sm:whitespace-normal", i.brk && !i.voided && "font-medium text-destructive")}><span className="sm:hidden">Selisih </span>{rupiah(i.evidenceAmountIdr - i.codAmountIdr)}<span className="sm:hidden"> dari {rupiah(i.codAmountIdr)}</span></TableCell>
                {editable && (
                  <TableCell place="step" className="text-right">
                    {!i.voided && (
                      <form action={voidItemAction.bind(null, id, i.id)}>
                        <CsrfField />
                        <SubmitButton variant="outline" size="sm" pendingText="Menghapus…">Hapus baris</SubmitButton>
                      </form>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow data-testid="batch-total">
              <TableCell colSpan={2} className="max-sm:whitespace-normal">{angka(live.length)} baris<span className="block text-xs font-normal text-muted-foreground sm:hidden">Selisih {rupiah(sum(live) - expected)} dari {rupiah(expected)}</span></TableCell>
              <TableCell numeric className="max-sm:hidden">{rupiah(expected)}</TableCell><TableCell numeric>{rupiah(sum(live))}</TableCell><TableCell numeric className="max-sm:hidden">{rupiah(sum(live) - expected)}</TableCell>
              {editable && <TableCell className="max-sm:hidden" />}
            </TableRow>
          </TableFooter>
        </Table>
      </Panel>

      {batch.status === "draft" && mine && (
        <ConsoleSection id="ajukan-batch" title="Ajukan untuk persetujuan">
          <KeepForm action={submitBatchAction.bind(null, id)} className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end [&>[role=alert]]:col-span-full" data-testid="submit-batch">
            <div className="grid gap-1.5">
              <Label htmlFor="submit-reason">Alasan pengajuan</Label>
              <Input id="submit-reason" name="reason" required minLength={5} maxLength={500} />
            </div>
            <SubmitButton pendingText="Mengajukan…" disabled={breaks.length > 0 || live.length === 0}>Ajukan untuk persetujuan</SubmitButton>
          </KeepForm>
        </ConsoleSection>
      )}
      {batch.status === "pending_approval" && (
        <ConsoleSection id="menunggu-batch" title="Persetujuan" data-testid="pending-batch">
          <ApprovalStep
            request={request}
            facts={[["Batch", `${angka(live.length)} baris, ${rupiah(sum(live))}`], ["Referensi", batch.evidenceRef]]}
            run={applyBatchAction.bind(null, id)}
            runLabel="Terapkan batch"
            confirm={{ title: `Terapkan batch #${id}?`, message: `${angka(live.length)} pesanan, ${rupiah(sum(live))}. Dana penjual dilepas dan tidak bisa ditarik kembali.` }}
            ask={<p className="text-sm">Persetujuannya ditolak, dibatalkan, atau kedaluwarsa. Batalkan batch ini, lalu siapkan ulang dari bukti yang sama.</p>}
          />
        </ConsoleSection>
      )}
    </section>
  );
}
