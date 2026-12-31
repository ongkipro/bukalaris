import { KeepForm } from "@/components/keep-form";
import { Pager } from "@/components/pager";
import { listPages } from "@/lib/paging";
import { ApprovalStep } from "@/components/approval-step";
import { ConsoleSection, Nothing, SectionNav } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { BATCH_STATUS_LABEL, BATCH_STATUS_TONE } from "@/lib/finance";
import { angka, rupiah, tanggal } from "@/lib/format";
import { auditNames, CONSOLE_QUEUE_LIMIT, codAwaitingReconciliation, jakartaDate, manualCompletionCandidates, manualCompletionRequests, previewEvidence, reconciliationBatches, shippingReconciliationByAccount } from "@bukalaris/db";
import { FilePlus2Icon } from "lucide-react";
import Link from "next/link";
import { AccessDenied } from "../../access-denied";
import { applyManualCompleteAction, requestManualCompleteAction } from "./actions";
import { EvidenceForm } from "./evidence-form";
import { OrderPicker } from "./order-picker";
import { keepPanelClass } from "../../cases/open-case-panel";

export const metadata = { title: "Rekonsiliasi COD" };
const PATH = "/admin/money/cod-reconciliation";

const SAVED: Record<string, string> = {
  manual_requested: "Permintaan dikirim. Terapkan di sini setelah orang kedua menyetujui.",
  manual_done: "Pesanan selesai. Penjualan COD masuk Dana dalam Proses.",
};

export default async function CodReconciliationPage({ searchParams }: PageProps<"/admin/money/cod-reconciliation">) {
  const g = await consoleGate("/admin/money/cod-reconciliation");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const { error, saved } = sp;
  const canReconcile = g.caps.includes("payouts.reconcile");
  const canComplete = g.caps.includes("payouts.process");
  const account = typeof sp.account === "string" && /^[1-9]\d{0,14}$/.test(sp.account) ? Number(sp.account) : undefined;
  const [awaiting, batches, candidates, requests, accounts] = await Promise.all([
    canReconcile ? allowed(codAwaitingReconciliation(g.op, account)) : undefined,
    canReconcile ? allowed(reconciliationBatches(g.op)) : undefined,
    canComplete ? allowed(manualCompletionCandidates(g.op)) : undefined,
    canComplete ? manualCompletionRequests(g.op) : [],
    canReconcile ? allowed(shippingReconciliationByAccount(g.op)) : undefined,
  ]);
  const at = listPages(PATH, ["pesanan", "batch", "akun", "klaim"], sp, account ? { account: String(account) } : {});
  const waitingPage = at("pesanan", awaiting ?? [], "awaiting");
  const batchPage = at("batch", batches ?? [], "batches");
  const { people } = await auditNames(g.op.exec, batchPage.rows.flatMap((b) => [b.preparedBy, b.approvedBy]), []);
  const who = (id: string | null) => (id === g.userId ? "kamu" : (people[id ?? ""] ?? "staf yang sudah pergi"));
  const accountPage = at("akun", accounts ?? [], "per-akun");
  // A request about an order without a claim stands above the claims, so it can be run too.
  const claimed = new Set(candidates?.map((c) => c.orderId));
  const claimPage = at("klaim", [...requests.filter((r) => !claimed.has(r.orderId)).map((r) => ({ orderId: r.orderId, claim: null })), ...(candidates ?? []).map((c) => ({ orderId: c.orderId, claim: c }))], "manual");

  // Ticked orders arrive as lines paid in full, with the tracking number as the courier's reference; the operator reads and corrects them in the panel.
  const today = jakartaDate(new Date());
  const day = typeof sp.tanggal === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.tanggal) && sp.tanggal <= today ? sp.tanggal : today;
  const ticked = new Set([sp.order ?? []].flat());
  const text = (awaiting ?? []).filter((a) => ticked.has(String(a.orderId))).map((a) => `${a.orderId}; ${a.trackingNumber ?? a.orderId}; ${a.payableIdr}; ${day}`).join("\n");
  const initial = text ? { text, preview: await previewEvidence(g.op, text) } : {};

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Rekonsiliasi COD"
        action={canReconcile && (
          <SidePanel
            name="batch"
            title="Siapkan batch"
            description="Satu batch untuk satu akun pengiriman. Staf lain yang menyetujui."
            wide
            trigger={<><FilePlus2Icon data-icon="inline-start" aria-hidden />Siapkan batch</>}
          >
            <EvidenceForm key={text} initial={initial} />
          </SidePanel>
        )}
      />
      <Notice error={error} saved={typeof saved === "string" ? saved : undefined} savedText={typeof saved === "string" ? SAVED[saved] : undefined} />
      {(canReconcile || canComplete) && (
        <SectionNav
          items={[
            ...(canReconcile ? [["awaiting", "Belum direkonsiliasi"] as const, ["batches", "Batch"] as const, ["per-akun", "Per akun"] as const] : []),
            ...(canComplete ? [["manual", "Klaim penjual"] as const] : []),
          ]}
        />
      )}
      {!canReconcile ? (
        <AccessDenied capability="payouts.reconcile" />
      ) : (
        <>
          <ConsoleSection
            id="awaiting"
            title={`Terkirim, belum direkonsiliasi${account ? ` · akun #${account}` : ""}`}
            description={awaiting?.some((a) => !a.inBatch) && "Centang yang dibayar penuh di laporan kurir."}
            action={account && <Link href={`${PATH}#awaiting`} className={buttonVariants({ variant: "outline", size: "sm" })}>Semua akun</Link>}
            data-testid="cod-awaiting"
          >
            {!awaiting || awaiting.length === 0 ? (
              <Nothing>Tidak ada pesanan COD yang menunggu.</Nothing>
            ) : (
              <OrderPicker today={today} account={account}>
                <Table cards>
                  <caption className="sr-only">Pesanan COD terkirim yang belum direkonsiliasi, terlama di atas</caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10"><Checkbox data-row-pick="all" aria-label="Pilih semua pesanan di halaman ini" /></TableHead>
                      <TableHead>Pesanan</TableHead><TableHead>Terkirim</TableHead><TableHead>Batch</TableHead><TableHead numeric>Diharapkan</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {waitingPage.rows.map((a) => (
                      <TableRow key={a.orderId} data-testid={`awaiting-${a.orderId}`}>
                        <TableCell place="tick">{!a.inBatch && <Checkbox data-row-pick="" name="order" value={a.orderId} aria-label={`Pilih pesanan #${a.orderId}, dibayar penuh`} />}</TableCell>
                        <TableCell place="name" className="whitespace-normal [overflow-wrap:anywhere]"><span className="max-sm:block max-sm:truncate">#{a.orderId} <span className="text-muted-foreground">· {a.storeName}</span></span></TableCell>
                        <TableCell place="fact"><time dateTime={new Date(a.deliveredAt).toISOString()}>{tanggal(new Date(a.deliveredAt))}</time></TableCell>
                        <TableCell place="state">{a.inBatch ? <Link href={`${PATH}/${a.inBatch}`} className="inline-flex min-h-6 items-center underline underline-offset-4">Batch #{a.inBatch}</Link> : <span className="text-muted-foreground">Belum</span>}</TableCell>
                        <TableCell numeric place="amount">{rupiah(a.payableIdr)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  {awaiting.length < CONSOLE_QUEUE_LIMIT && (
                    <TableFooter><TableRow><TableCell colSpan={4}>{waitingPage.pages > 1 ? "Total semua halaman" : "Total"}</TableCell><TableCell numeric>{rupiah(awaiting.reduce((n, a) => n + a.payableIdr, 0))}</TableCell></TableRow></TableFooter>
                  )}
                </Table>
              </OrderPicker>
            )}
            <Pager page={waitingPage.page} pages={waitingPage.pages} total={waitingPage.total} noun="pesanan" href={waitingPage.href} />
            {awaiting?.length === CONSOLE_QUEUE_LIMIT && <p role="note" className="text-xs text-muted-foreground">Hanya 100 pesanan terlama yang tampil.</p>}
          </ConsoleSection>

          <ConsoleSection id="batches" title="Batch" data-testid="cod-batches">
            {!batches || batches.length === 0 ? (
              <Nothing>Belum ada batch.</Nothing>
            ) : (
              <ul className="divide-y text-sm">
                {batchPage.rows.map((b) => (
                  <li key={b.id} className="grid gap-1.5 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid={`batch-${b.id}`}>
                    <div className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
                      <Link href={`/admin/money/cod-reconciliation/${b.id}`} className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">
                        Batch #{b.id} · {b.evidenceRef}{b.shippingAccountId ? ` · akun #${b.shippingAccountId}` : ""}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        {b.itemCount} baris · disiapkan {who(b.preparedBy)}{b.approvedBy ? ` · disetujui ${who(b.approvedBy)}` : ""} · {tanggal(new Date(b.createdAt))}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      <span className="font-medium tabular-nums">{rupiah(b.evidenceTotalIdr)}</span>
                      <StatusBadge label={BATCH_STATUS_LABEL[b.status] ?? b.status} tone={BATCH_STATUS_TONE[b.status] ?? "secondary"} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Pager page={batchPage.page} pages={batchPage.pages} total={batchPage.total} noun="batch" href={batchPage.href} />
            {batches?.length === CONSOLE_QUEUE_LIMIT && <p role="note" className="text-xs text-muted-foreground">Hanya 100 batch terbaru yang tampil.</p>}
          </ConsoleSection>

          <ConsoleSection
            id="per-akun"
            title="Per akun pengiriman"
            data-testid="cod-accounts"
          >
            {!accounts || accounts.length === 0 ? (
              <Nothing>Belum ada akun yang dipakai pesanan.</Nothing>
            ) : (
              <Table cards>
                <caption className="sr-only">Rekonsiliasi per akun pengiriman</caption>
                <TableHeader><TableRow><TableHead>Akun</TableHead><TableHead numeric>Menunggu</TableHead><TableHead numeric>Nilai</TableHead><TableHead numeric>Batch terbuka</TableHead><TableHead numeric>Diterapkan</TableHead></TableRow></TableHeader>
                <TableBody>
                  {accountPage.rows.map((a) => (
                    <TableRow key={a.accountId} href={`${PATH}?account=${a.accountId}#awaiting`} data-testid={`cod-account-${a.accountId}`}>
                      <TableCell place="name" className="whitespace-normal [overflow-wrap:anywhere]">
                        <Link href={`${PATH}?account=${a.accountId}#awaiting`} className="font-medium underline-offset-4 hover:underline">{a.storeName}</Link>
                        <span className="block text-xs text-muted-foreground">Akun #{a.accountId} · {a.kind === "partner_managed" ? "mitra toko" : "induk"}</span>
                      </TableCell>
                      <TableCell numeric place="state" className="max-sm:text-left">{angka(a.awaitingOrders)}<span className="sm:hidden"> menunggu</span></TableCell>
                      <TableCell numeric place="amount">{rupiah(a.awaitingCodIdr)}</TableCell>
                      <TableCell numeric place="fact" className="max-sm:text-left">{angka(a.openBatches)}<span className="sm:hidden"> batch terbuka · {angka(a.appliedBatches)} diterapkan</span></TableCell>
                      <TableCell numeric>{angka(a.appliedBatches)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            <Pager page={accountPage.page} pages={accountPage.pages} total={accountPage.total} noun="akun" href={accountPage.href} />
          </ConsoleSection>
        </>
      )}

      {canComplete && (
        <ConsoleSection
          id="manual"
          title="Klaim diterima dari penjual"
          description="Klaim tidak menambah saldo tanpa bukti kurir dan persetujuan orang kedua."
          action={<ManualPanel name="manual" title="Selesaikan pesanan tanpa klaim" trigger="Pesanan tanpa klaim" />}
          data-testid="manual-completion"
        >
          {claimPage.total === 0 ? (
            <Nothing>Tidak ada klaim.</Nothing>
          ) : (
            <ul className="divide-y text-sm">
              {claimPage.rows.map(({ orderId, claim }) => {
                const request = requests.find((r) => r.orderId === orderId) ?? null;
                return (
                  <li key={orderId} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 py-3 [overflow-wrap:anywhere]" data-testid={`claim-${orderId}`}>
                    <span>#{orderId}{claim && <span className="text-muted-foreground"> · {claim.storeName} · {claim.method === "cod" ? "COD" : claim.method} · diklaim {tanggal(new Date(claim.claimedAt))}</span>}</span>
                    <ApprovalStep
                      request={request}
                      facts={request ? [["Bukti kurir", request.evidenceRef], ["Alasan", request.reason]] : []}
                      run={applyManualCompleteAction.bind(null, orderId)}
                      runLabel="Selesaikan pesanan"
                      confirm={{ title: `Selesaikan pesanan #${orderId}?`, message: "Penjualannya masuk Dana dalam Proses dan pesanan tidak bisa dikembalikan ke Dikirim." }}
                      ask={<ManualPanel name={`selesai-${orderId}`} orderId={orderId} title={`Selesaikan pesanan #${orderId}`} trigger="Minta selesaikan" />}
                    />
                  </li>
                );
              })}
            </ul>
          )}
          <Pager page={claimPage.page} pages={claimPage.pages} total={claimPage.total} noun="klaim" href={claimPage.href} />
          {candidates?.length === CONSOLE_QUEUE_LIMIT && <p role="note" className="text-xs text-muted-foreground">Hanya 100 klaim terlama yang tampil.</p>}
        </ConsoleSection>
      )}
    </section>
  );
}

function ManualPanel({ name, title, trigger, orderId }: { name: string; title: string; trigger: string; orderId?: number }) {
  return (
    <SidePanel name={name} title={title} description="Butuh bukti kurir dan persetujuan orang kedua." triggerVariant="outline" triggerSize="sm" trigger={trigger}>
      <KeepForm action={requestManualCompleteAction.bind(null, orderId ?? null)} className={keepPanelClass} aria-label={title}>
        <PanelBody>
          {!orderId && <div className="grid gap-1.5"><Label htmlFor="mc-order">Nomor pesanan</Label><Input id="mc-order" name="orderId" inputMode="numeric" required /></div>}
          <div className="grid gap-1.5"><Label htmlFor={`${name}-ref`}>Referensi bukti kurir</Label><Input id={`${name}-ref`} name="evidenceRef" required minLength={4} maxLength={160} /></div>
          <div className="grid gap-1.5"><Label htmlFor={`${name}-reason`}>Alasan</Label><Input id={`${name}-reason`} name="reason" required minLength={5} maxLength={500} /></div>
        </PanelBody>
        <PanelFooter><SubmitButton pendingText="Mengirim…">Minta persetujuan</SubmitButton></PanelFooter>
      </KeepForm>
    </SidePanel>
  );
}
