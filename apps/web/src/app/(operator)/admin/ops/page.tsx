import { Pager } from "@/components/pager";
import { parsePage } from "@/lib/paging";
import { AskButton } from "@/components/ask-button";
import { Code, ConsoleSection, KpiStrip, Nothing, Panel, SectionNav } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { RowMenu } from "@/components/row-menu";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleGate } from "@/lib/console-gate";
import { jobKindLabel, jobKindsNamed, MAIL_LABEL } from "@/lib/console-labels";
import { angka, tanggal } from "@/lib/format";
import { inlineLinkClass } from "@/lib/ui";
import { log } from "@/lib/log";
import { jobStatusLabel, jobStatusTone } from "@/lib/status";
import { consoleFailedJobs, consoleFunctionHealth, consoleJobHealth, consoleMailHealth, consoleWebhookHealth, operatorSignalHealth, REQUEUE_GROUP_MAX, retentionOverview, type ConsoleJobHealth, type DeadLetterPage, type FunctionHealthRow, type StoreSignalHealth, type WebhookSource } from "@bukalaris/db";
import { cn } from "cn";
import { CircleCheckIcon, CircleXIcon, RotateCcwIcon } from "lucide-react";
import Link from "next/link";
import { AccessDenied } from "../access-denied";
import { requeueGroupAction, requeueJobAction, resendMailsAction, resolveJobAction } from "./actions";
import { RetentionPanel, RetentionSection } from "./retention-section";

export const metadata = { title: "Kesehatan sistem" };

const SCHEDULER: Record<string, string> = { ok: "Berjalan", stale: "Terlambat", skewed: "Jam tidak cocok", absent: "Belum pernah berjalan" };
const CLEANUP: Record<ConsoleJobHealth["cleanup"]["state"], string> = { ok: "Berjalan", failing: "Gagal", stale: "Terlambat", skewed: "Jam tidak cocok", absent: "Belum pernah berhasil" };
const WEBHOOK_LABEL: Record<WebhookSource, string> = {
  "autolaris.callback": "Callback pembayaran AutoLaris",
  "mengantar.webhook": "Webhook status paket Mengantar",
};
const SIGNAL_LABEL: Record<StoreSignalHealth["provider"], string> = { meta: "Meta", tiktok: "TikTok", google: "Google" };
const RERUN = { name: "reason", label: "Alasan jalankan ulang", placeholder: "Tercatat di audit", minLength: 3, maxLength: 400 };
const EVIDENCE = { name: "evidence", label: "Bukti hasil di sistem pemilik", placeholder: "Tercatat di audit", minLength: 3, maxLength: 400 };
const FUNCTION_COLUMNS: readonly (readonly [string, (r: FunctionHealthRow) => number | string])[] = [
  ["Rendah", (r) => r.low],
  ["Sedang", (r) => r.medium],
  ["Tinggi", (r) => r.high],
  ["Menghambat", (r) => r.blocking],
  ["Tertua", (r) => age(r.oldestAgeMs)],
  ["7 hari", (r) => r.week],
  ["Error 24 jam", (r) => r.errors],
];
const age = (ms: number | null) => (ms === null ? "—" : ms < 60_000 ? `${Math.round(ms / 1000)} dtk` : `${Math.round(ms / 60_000)} mnt`);

export default async function OpsPage({ searchParams }: PageProps<"/admin/ops">) {
  const g = await consoleGate("/admin/ops");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { error, saved, jobStatus: rawJobStatus, q: rawQ, page: rawPage, panel, hari } = await searchParams;
  const jobStatus = rawJobStatus === "dead" || rawJobStatus === "unknown" ? rawJobStatus : "";
  const q = typeof rawQ === "string" ? rawQ.trim().slice(0, 100) : "";
  const kinds = q ? jobKindsNamed(q) : [];
  const canManage = g.caps.includes("ops.jobs.manage");
  // Staff who only run jobs again see the failed jobs, not the figures of `ops.read`.
  const canRead = g.caps.includes("ops.read");
  const canStores = g.caps.includes("tenants.read");

  let h: ConsoleJobHealth | null = null;
  let letters: DeadLetterPage | null = null;
  try {
    const wanted = { status: jobStatus || undefined, q, kinds, page: parsePage(rawPage) } as const;
    if (canRead) h = await consoleJobHealth(g.op, wanted);
    letters = h ? h.letters : await consoleFailedJobs(g.op, wanted);
  } catch (err) {
    await log("error", "job health source unavailable", { module: "admin.ops", operation: "consoleJobHealth", error_name: err instanceof Error ? err.name : "unknown" });
  }
  let webhooks: Awaited<ReturnType<typeof consoleWebhookHealth>> | null = null;
  if (canRead) try {
    webhooks = await consoleWebhookHealth(g.op);
  } catch (err) {
    await log("error", "webhook health source unavailable", { module: "admin.ops", operation: "consoleWebhookHealth", error_name: err instanceof Error ? err.name : "unknown" });
  }
  let mail: Awaited<ReturnType<typeof consoleMailHealth>> | null = null;
  if (canRead) try {
    mail = await consoleMailHealth(g.op);
  } catch (err) {
    await log("error", "mail health source unavailable", { module: "admin.ops", operation: "consoleMailHealth", error_name: err instanceof Error ? err.name : "unknown" });
  }
  let signals: StoreSignalHealth[] | null = null;
  if (canRead) try {
    signals = await operatorSignalHealth(g.op);
  } catch (err) {
    await log("error", "signal health source unavailable", { module: "admin.ops", operation: "operatorSignalHealth", error_name: err instanceof Error ? err.name : "unknown" });
  }
  let retention: Awaited<ReturnType<typeof retentionOverview>> | null = null;
  if (canManage) try {
    retention = await retentionOverview(g.op);
  } catch (err) {
    await log("error", "retention periods unavailable", { module: "admin.ops", operation: "retentionOverview", error_name: err instanceof Error ? err.name : "unknown" });
  }
  let functions: FunctionHealthRow[] | null = null;
  if (g.caps.includes("ops.issues.manage")) {
    try {
      functions = await consoleFunctionHealth(g.op);
    } catch {
      /* Source failure is shown separately, never as zero. */
    }
  }

  const jobTotal = (st?: "dead" | "unknown") => (letters?.counts ?? []).reduce((sum, c) => (!st || c.status === st ? sum + c.count : sum), 0);
  const groups = letters?.groups ?? [];
  const sum = <T,>(rows: readonly T[], of: (r: T) => number) => rows.reduce((n, r) => n + of(r), 0);
  const jobsHref = (n: number, status: string = jobStatus) => {
    const query = new URLSearchParams({ ...(status && { jobStatus: status }), ...(q && { q }), ...(n > 1 && { page: String(n) }) });
    return `/admin/ops${query.size ? `?${query}` : ""}`;
  };
  const here = jobsHref(letters?.page ?? 1);
  const narrowedJobs = !!(jobStatus || q);

  const hasSignal = (r: FunctionHealthRow) => r.low + r.medium + r.high + r.blocking + r.week + r.errors > 0;
  const active = functions?.filter(hasSignal) ?? [];
  const quiet = functions?.filter((r) => !hasSignal(r)) ?? [];
  const sections: (readonly [string, string])[] = [
    ["dead", "Job gagal"],
    ...(h ? [["lag", "Antrean"] as const] : []),
    ...(canRead ? [["webhooks", "Webhook"] as const, ["mail", "Email"] as const, ["signals", "Sinyal iklan"] as const] : []),
    ...(canManage ? [["retention", "Masa simpan"] as const] : []),
    ...(g.caps.includes("ops.issues.manage") ? [["function-health", "Fungsi"] as const] : []),
  ];

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Kesehatan sistem"
        description={h ? <>Per <time dateTime={h.asOf.toISOString()}>{tanggal(h.asOf)}</time></> : undefined}
        action={g.caps.includes("audit.read") && <Link href="/admin/audit?q=jobs." className={buttonVariants({ variant: "outline" })}>Riwayat tindakan</Link>}
      />
      <Notice error={error} saved={saved} savedText="Tersimpan dan tercatat di audit." />
      {letters === null ? (
        <EmptyState kind="failed" title="Kesehatan sistem gagal dibaca. Ini bukan berarti sistem sehat." />
      ) : (
        <>
          {h && <Panel>
            <KpiStrip
              label="Kesehatan sistem"
              items={[
                { label: "Penjadwal", value: <span data-testid="scheduler-state" className={cn("block pt-1 text-base leading-6", h.scheduler.state !== "ok" && "text-destructive")}>{SCHEDULER[h.scheduler.state] ?? h.scheduler.state}</span>, note: h.scheduler.lastTickAt && <>Terakhir <time dateTime={h.scheduler.lastTickAt.toISOString()}>{tanggal(h.scheduler.lastTickAt)}</time></> },
                {
                  label: "Pembersihan data",
                  value: <span data-testid="cleanup-state" className={cn("block pt-1 text-base leading-6 text-balance", h.cleanup.state !== "ok" && "text-destructive")}>{CLEANUP[h.cleanup.state]}</span>,
                  note: (h.cleanup.lastDoneAt || h.cleanup.lastFailedAt) && (
                    <>
                      {h.cleanup.lastDoneAt && <span className="block">Berhasil <time dateTime={h.cleanup.lastDoneAt.toISOString()}>{tanggal(h.cleanup.lastDoneAt)}</time></span>}
                      {h.cleanup.lastFailedAt && <span className="block">Gagal <time dateTime={h.cleanup.lastFailedAt.toISOString()}>{tanggal(h.cleanup.lastFailedAt)}</time></span>}
                    </>
                  ),
                },
                { label: "Job gagal", value: angka(jobTotal("dead")), note: jobTotal("unknown") > 0 && `${angka(jobTotal("unknown"))} belum diketahui hasilnya`, href: "#dead" },
                { label: "Antrean menunggu", value: angka(sum(h.lag, (r) => r.pending)), note: `Tertua ${age(h.lag.reduce<number | null>((max, r) => (r.oldestDueAgeMs === null ? max : Math.max(max ?? 0, r.oldestDueAgeMs)), null))}`, href: "#lag" },
                { label: "Email gagal, 24 jam", value: mail ? angka(sum(mail.rows, (r) => r.refused)) : "Gagal dibaca", note: mail && sum(mail.rows, (r) => r.unknown) > 0 && `${angka(sum(mail.rows, (r) => r.unknown))} belum diketahui`, href: "#mail" },
                { label: "Webhook ditolak, 24 jam", value: webhooks ? angka(sum(webhooks.rows, (r) => r.verificationFailures + r.otherRefusals)) : "Gagal dibaca", href: "#webhooks" },
                { label: "Sinyal iklan gagal, 7 hari", value: signals ? angka(sum(signals, (r) => r.failed)) : "Gagal dibaca", href: "#signals" },
              ]}
            />
          </Panel>}
          {sections.length > 1 && <SectionNav items={sections} />}
          <ConsoleSection id="dead" title="Job gagal">
            {(jobTotal() > 0 || narrowedJobs) && (
              <div className="grid gap-3">
                <FilterTabs
                  label="Filter status job"
                  current={jobStatus}
                  items={[
                    { value: "", label: "Semua", href: jobsHref(1, ""), count: jobTotal() },
                    { value: "dead", label: "Gagal permanen", href: jobsHref(1, "dead"), count: jobTotal("dead") },
                    { value: "unknown", label: "Hasil belum diketahui", href: jobsHref(1, "unknown"), count: jobTotal("unknown") },
                  ]}
                />
                <ListToolbar
                  key={jobStatus || "all"}
                  action="/admin/ops"
                  keep={{ jobStatus: jobStatus || undefined }}
                  search={{ value: q, label: "Cari job gagal", placeholder: "ID, jenis, atau pesan error" }}
                />
              </div>
            )}
            {groups.length === 0 ? (
              narrowedJobs ? (
                <EmptyState filtered title="Tidak ada job yang cocok dengan filter" action={<Link href="/admin/ops" className={buttonVariants({ variant: "outline" })}>Hapus filter</Link>} />
              ) : (
                <EmptyState kind="done" title="Tidak ada job gagal" />
              )
            ) : (
              <Table cards stickyHeader aria-label="Job gagal menurut error yang sama">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[55%]">Job dan error</TableHead>
                    <TableHead>Terakhir</TableHead>
                    <TableHead numeric>Jumlah</TableHead>
                    {canManage && <TableHead><span className="sr-only">Tindakan</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groups.map((l) => (
                    <TableRow key={l.key} data-testid={`jobs-${l.kind}`}>
                      <TableCell place="name" className="align-top whitespace-normal [overflow-wrap:anywhere]">
                        <details className="group">
                          <summary className="grid cursor-pointer gap-0.5 rounded-md">
                            <span className="flex flex-wrap items-center gap-x-2"><span className="font-medium">{jobKindLabel(l.kind)}</span><StatusBadge label={jobStatusLabel[l.status]} tone={jobStatusTone[l.status]} /></span>
                            <span className="line-clamp-1 text-xs text-muted-foreground group-open:line-clamp-none">{l.lastError ?? "Tanpa pesan error"}</span>
                          </summary>
                          <div className="grid gap-2 pt-2 text-xs">
                            <Code>{l.kind}</Code>
                            <ul className="grid gap-1.5">
                              {l.jobs.map((j) => (
                                <li key={j.id} data-testid={`job-${j.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                                  <span>#{j.id}</span>
                                  {j.storeId && (canStores ? <Link href={`/admin/stores/${j.storeId}`} className={inlineLinkClass}>{j.storeName ?? `Toko ${j.storeId}`}</Link> : <span>{j.storeName ?? `Toko ${j.storeId}`}</span>)}
                                  {j.mail && <span className="[overflow-wrap:anywhere]">{MAIL_LABEL[j.mail.kind]} ke {j.mail.to} <Code>mail:{j.mail.id}</Code></span>}
                                  <span className="text-muted-foreground"><time dateTime={j.updatedAt.toISOString()}>{tanggal(j.updatedAt)}</time>, {j.attempts} kali dicoba</span>
                                  {canManage && l.requeueable && l.count > 1 && (
                                    <RowMenu label={`Aksi lain untuk job #${j.id}`} items={[{ label: "Jalankan ulang", icon: <RotateCcwIcon />, action: requeueJobAction.bind(null, j.id, here), confirm: { title: `Jalankan ulang job #${j.id}?`, ask: RERUN } }]} />
                                  )}
                                  {canManage && l.status === "unknown" && (
                                    <RowMenu
                                      label={`Catat hasil job #${j.id}`}
                                      status={<Badge variant="outline" className="h-8 text-sm">Catat hasil</Badge>}
                                      items={[
                                        { label: "Efek terjadi", icon: <CircleCheckIcon />, action: resolveJobAction.bind(null, j.id, "effect_confirmed", here), confirm: { title: `Efek job #${j.id} terjadi?`, message: "Job ditutup dan tidak dijalankan lagi.", ask: EVIDENCE } },
                                        { label: "Efek tidak terjadi", icon: <CircleXIcon />, action: resolveJobAction.bind(null, j.id, "effect_absent", here), confirm: { title: `Efek job #${j.id} tidak terjadi?`, message: "Job dijalankan lagi. Pastikan efeknya memang belum ada, supaya tidak dobel.", ask: EVIDENCE } },
                                      ]}
                                    />
                                  )}
                                </li>
                              ))}
                            </ul>
                            {l.count > l.jobs.length && <p className="text-muted-foreground">{angka(l.jobs.length)} terbaru dari {angka(l.count)}. Yang lain bisa dicari dengan ID.</p>}
                          </div>
                        </details>
                      </TableCell>
                      <TableCell place="fact" className="align-top"><time dateTime={l.newestAt.toISOString()}>{tanggal(l.newestAt)}</time></TableCell>
                      <TableCell place="amount" numeric className="align-top font-medium">{angka(l.count)}</TableCell>
                      {canManage && (
                        <TableCell place="step" className="text-right align-top whitespace-normal">
                          {l.requeueable ? (
                            <AskButton action={l.count === 1 ? requeueJobAction.bind(null, l.jobs[0]!.id, here) : requeueGroupAction.bind(null, l.key, here)} label={`Jalankan ulang ${angka(Math.min(l.count, REQUEUE_GROUP_MAX))}`} icon={<RotateCcwIcon />} title={`Jalankan ulang ${angka(Math.min(l.count, REQUEUE_GROUP_MAX))} job ini?`} message={l.count > REQUEUE_GROUP_MAX ? `Paling banyak ${REQUEUE_GROUP_MAX} sekali jalan.` : undefined} ask={RERUN} />
                          ) : l.resendable ? (
                            <AskButton action={resendMailsAction.bind(null, l.key, here)} label={`Kirim ulang ${angka(Math.min(l.count, REQUEUE_GROUP_MAX))}`} icon={<RotateCcwIcon />} title={`Kirim ulang ${angka(Math.min(l.count, REQUEUE_GROUP_MAX))} email ini?`} message={`Penyedia menolak semuanya, jadi tidak ada yang terkirim. Bereskan dulu penyebabnya, supaya tidak ditolak lagi.${l.count > REQUEUE_GROUP_MAX ? ` Paling banyak ${REQUEUE_GROUP_MAX} sekali jalan.` : ""}`} ask={EVIDENCE} />
                          ) : l.status === "dead" && <span className="text-xs text-muted-foreground">Tidak bisa diulang</span>}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            <Pager page={letters.page} pages={letters.pages} total={letters.total} noun="kelompok" href={jobsHref} />
          </ConsoleSection>

          {h && <ConsoleSection id="lag" title="Antrean per jenis">
            {h.lag.length === 0 ? (
              <Nothing>Antrean kosong.</Nothing>
            ) : (
              <Table cards stickyHeader>
                <caption className="sr-only">Antrean job per jenis</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Jenis</TableHead>
                    <TableHead numeric>Menunggu</TableHead>
                    <TableHead numeric>Berjalan</TableHead>
                    <TableHead numeric>Gagal</TableHead>
                    <TableHead numeric>Belum diketahui</TableHead>
                    <TableHead numeric>Tertua</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {h.lag.map((r) => (
                    <TableRow key={`${r.kind}-${r.priority}`}>
                      <TableCell place="name" className="whitespace-normal"><span className="block font-medium">{jobKindLabel(r.kind)}</span><Code>{r.kind}</Code></TableCell>
                      <TableCell place="fact" numeric className="max-sm:text-left">
                        {r.pending}<span className="sm:hidden"> menunggu{([[r.running, "berjalan"], [r.dead, "gagal"], [r.unknown, "belum diketahui"]] as const).filter(([n]) => n > 0).map(([n, word]) => ` · ${n} ${word}`)}</span>
                      </TableCell>
                      <TableCell numeric>{r.running}</TableCell>
                      <TableCell numeric>{r.dead}</TableCell>
                      <TableCell numeric>{r.unknown}</TableCell>
                      <TableCell place="amount" numeric>{age(r.oldestDueAgeMs)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </ConsoleSection>}
        </>
      )}

      {canRead && <ConsoleSection id="webhooks" title="Webhook penyedia, 24 jam terakhir">
        {webhooks === null ? (
          <EmptyState kind="failed" />
        ) : (
          <>
            <Table cards data-testid="webhook-health">
              <caption className="sr-only">Webhook penyedia yang diterima dan ditolak dalam 24 jam terakhir</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Sumber</TableHead>
                  <TableHead numeric>Diterima</TableHead>
                  <TableHead numeric>Gagal verifikasi</TableHead>
                  <TableHead numeric>Ditolak lainnya</TableHead>
                  <TableHead>Terakhir diterima</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {webhooks.rows.map((r) => (
                  <TableRow key={r.source} data-testid={`webhook-${r.source}`}>
                    <TableCell place="name" className="font-medium whitespace-normal">{WEBHOOK_LABEL[r.source]}</TableCell>
                    <TableCell numeric place="amount">{angka(r.received)}<span className="sm:hidden"> diterima</span></TableCell>
                    <TableCell numeric place="fact" className="max-sm:text-left">{angka(r.verificationFailures)}<span className="sm:hidden"> gagal verifikasi · {angka(r.otherRefusals)} ditolak lainnya</span></TableCell>
                    <TableCell numeric>{angka(r.otherRefusals)}</TableCell>
                    <TableCell>{r.lastReceivedAt ? <time dateTime={r.lastReceivedAt.toISOString()}>{tanggal(r.lastReceivedAt)}</time> : "Belum pernah"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <details className="text-xs text-muted-foreground">
              <summary className="inline-flex min-h-6 w-fit cursor-pointer items-center py-1 underline-offset-4 hover:underline max-sm:min-h-11">Cara membaca angka penolakan</summary>
              <p className="mt-1 max-w-prose">Gagal verifikasi berarti tanda tangannya tidak cocok. Saat permintaan membanjir, angka sebenarnya bisa lebih tinggi.</p>
            </details>
          </>
        )}
      </ConsoleSection>}

      {canRead && <ConsoleSection id="mail" title="Email keluar, 24 jam terakhir">
        {mail === null ? (
          <EmptyState kind="failed" />
        ) : mail.rows.length === 0 ? (
          <Nothing>Belum ada email yang dibuat.</Nothing>
        ) : (
          <Table cards data-testid="mail-health">
            <caption className="sr-only">Email keluar dalam 24 jam terakhir menurut jenis dan hasilnya</caption>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-44">Jenis</TableHead>
                <TableHead numeric>Terkirim</TableHead>
                <TableHead numeric>Menunggu</TableHead>
                <TableHead numeric>Belum diketahui</TableHead>
                <TableHead numeric>Gagal atau ditolak</TableHead>
                <TableHead numeric className="sm:max-lg:hidden">Kedaluwarsa</TableHead>
                <TableHead>Terakhir terkirim</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mail.rows.map((r) => (
                <TableRow key={r.kind} data-testid={`mail-${r.kind}`}>
                  <TableCell place="name" className="min-w-44 font-medium whitespace-normal">{MAIL_LABEL[r.kind]}</TableCell>
                  <TableCell numeric place="amount">{angka(r.accepted)}<span className="sm:hidden"> terkirim</span></TableCell>
                  <TableCell numeric place="fact" className="whitespace-normal max-sm:text-left">{angka(r.pending)}<span className="sm:hidden"> menunggu · {angka(r.refused)} gagal · {angka(r.unknown)} belum diketahui{r.expired > 0 ? ` · ${angka(r.expired)} kedaluwarsa` : ""}</span></TableCell>
                  <TableCell numeric className={r.unknown > 0 ? "font-medium text-warning" : undefined}>{angka(r.unknown)}</TableCell>
                  <TableCell numeric className={r.refused > 0 ? "font-medium text-destructive" : undefined}>{angka(r.refused)}</TableCell>
                  <TableCell numeric className="sm:max-lg:hidden">{angka(r.expired)}</TableCell>
                  <TableCell>{r.lastAcceptedAt ? <time dateTime={r.lastAcceptedAt.toISOString()}>{tanggal(r.lastAcceptedAt)}</time> : "Belum pernah"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </ConsoleSection>}

      {canRead && <ConsoleSection id="signals" title="Sinyal iklan, 7 hari">
        {signals === null ? (
          <EmptyState kind="failed" />
        ) : signals.length === 0 ? (
          <Nothing>Belum ada toko yang memakai sinyal iklan.</Nothing>
        ) : (
          <Table cards data-testid="signal-health">
            <caption className="sr-only">Sinyal iklan per toko dan tujuan dalam 7 hari terakhir, yang gagal di atas</caption>
            <TableHeader>
              <TableRow>
                <TableHead>Toko</TableHead>
                <TableHead>Tujuan</TableHead>
                <TableHead numeric>Gagal</TableHead>
                <TableHead numeric>Menunggu</TableHead>
                <TableHead numeric>Terkirim</TableHead>
                <TableHead numeric className="sm:max-lg:hidden">Simulasi</TableHead>
                <TableHead>Terakhir terkirim</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {signals.map((r) => (
                <TableRow key={`${r.storeId}-${r.provider}`} data-testid="signal-row">
                  <TableCell place="name" className="min-w-36 font-medium whitespace-normal"><Link href={`/admin/stores/${r.storeId}`} className="inline-flex min-h-6 items-center [overflow-wrap:anywhere] underline-offset-4 hover:underline max-sm:min-h-11">{r.storeName}</Link></TableCell>
                  <TableCell place="state">{SIGNAL_LABEL[r.provider]}</TableCell>
                  <TableCell numeric place="amount" className={r.failed ? "font-semibold text-destructive" : undefined}>{angka(r.failed)}<span className="sm:hidden"> gagal</span></TableCell>
                  <TableCell numeric place="fact" className="whitespace-normal max-sm:text-left">{angka(r.pending)}<span className="sm:hidden"> menunggu · {angka(r.sent)} terkirim{r.simulated > 0 && ` · ${angka(r.simulated)} simulasi`}</span></TableCell>
                  <TableCell numeric>{angka(r.sent)}</TableCell>
                  <TableCell numeric className="sm:max-lg:hidden">{angka(r.simulated)}</TableCell>
                  <TableCell>{r.lastSentAt ? <time dateTime={r.lastSentAt.toISOString()}>{tanggal(r.lastSentAt)}</time> : "Belum pernah"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {signals?.length === 100 && <p className="text-xs text-muted-foreground">Hanya 100 baris, yang gagal lebih dulu.</p>}
      </ConsoleSection>}

      {canManage && (retention === null ? <ConsoleSection id="retention" title="Masa simpan data"><EmptyState kind="failed" /></ConsoleSection> : (
        <>
          <RetentionSection rows={retention} panel={panel} />
          <RetentionPanel op={g.op} rows={retention} panel={panel} asked={hari} />
        </>
      ))}

      {g.caps.includes("ops.issues.manage") && (
        <ConsoleSection id="function-health" title="Kesehatan fungsi per halaman">
          {functions === null ? (
            <EmptyState kind="failed" />
          ) : (
            <>
              {active.length === 0 ? <Nothing>Tidak ada laporan atau error dalam 7 hari terakhir.</Nothing> : <FunctionTable rows={active} canLogs={g.caps.includes("logs.read")} />}
              {quiet.length > 0 && (
                <details className="text-sm">
                  <summary className="inline-flex min-h-6 w-fit cursor-pointer items-center py-1 font-medium underline-offset-4 hover:underline max-sm:min-h-11">{quiet.length} halaman tanpa laporan dan error</summary>
                  <ul className="mt-2 grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
                    {quiet.map((r) => (
                      <li key={r.pageId}>
                        <Link className="inline-flex min-h-7 items-center text-muted-foreground underline-offset-4 hover:underline max-sm:min-h-11" href={`/admin/issues?pageId=${r.pageId}`}>{r.pageId} · {r.title}</Link>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </ConsoleSection>
      )}

      {canRead && <p className="text-sm text-muted-foreground" data-testid="backup-note">Backup belum terpantau di sini, jadi cek langsung di server.</p>}
    </section>
  );
}

function FunctionTable({ rows, canLogs }: { rows: FunctionHealthRow[]; canLogs: boolean }) {
  // A page with errors and no open report has nothing in the report list. No module filter: one page can stand for several modules.
  const cause = (r: FunctionHealthRow) => (canLogs && r.errors > 0 && r.low + r.medium + r.high + r.blocking === 0 ? "/admin/logs?range=24h&level=error" : `/admin/issues?pageId=${r.pageId}`);
  return (
    <Table cards stickyHeader>
      <caption className="sr-only">Laporan terbuka per halaman</caption>
      <TableHeader>
        <TableRow>
          <TableHead>Halaman</TableHead>
          {FUNCTION_COLUMNS.map(([label]) => <TableHead key={label} numeric>{label}</TableHead>)}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.pageId} href={cause(r)} data-testid={`health-${r.pageId}`}>
            <TableCell place="name" className="whitespace-normal">
              <Link className="inline-flex min-h-6 items-center font-medium underline-offset-4 hover:underline" href={cause(r)}>
                {r.pageId} · {r.title}
              </Link>
            </TableCell>
            {FUNCTION_COLUMNS.map(([label, value], i) => (
              <TableCell key={label} numeric place={i === 0 ? "fact" : undefined} className={i === 0 ? "max-sm:text-left" : undefined}>
                {i === 0 ? <><span className="max-sm:hidden">{value(r)}</span><span className="sm:hidden">{r.low + r.medium + r.high + r.blocking} terbuka{r.blocking > 0 && `, ${r.blocking} menghambat`} · {r.errors} error 24 jam</span></> : value(r)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
