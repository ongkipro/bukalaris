import { PageHeader } from "@/components/page-header";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { rupiah, tanggal, tanggalSaja } from "@/lib/format";
import { consoleDashboard, issuePageIdentity, type PlatformCapability } from "@bukalaris/db";
import { cn } from "cn";
import { CircleAlertIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccessDenied } from "./access-denied";

// A layout's title template applies to child segments only, so the dashboard (same segment as the layout) names itself in full.
export const metadata = { title: { absolute: "Ringkasan — Bukalaris Owner" } };

// Cards of the planned sources. They are listed, with the capability that will gate them, so an operator sees what is not
// built yet instead of a zero (UX-22 SA-14: "no data yet" is never rendered as 0). Both are legacy platform-held money (D-27).
const PLANNED: { capability: PlatformCapability; title: string; href: string }[] = [
  { capability: "finance.read", title: "Saldo penjual dan kewajiban", href: "/admin/money" },
  { capability: "payouts.process", title: "Antrean pencairan dan refund", href: "/admin/payouts" },
];

/** One overview tile: the page it opens, the value (largest), one line saying what it is made of (D-55). `attention` tints it. */
function Card({ title, children, href, testId, attention }: { title: string; children: ReactNode; href?: string; testId: string; attention?: boolean }) {
  return (
    <section aria-labelledby={`${testId}-t`} data-testid={testId} className={cn("grid content-start gap-1 rounded-lg border bg-card p-4", attention && "border-warning/50 bg-warning-soft")}>
      <h3 id={`${testId}-t`} className={cn("text-sm font-medium", attention ? "text-warning" : "text-muted-foreground")}>
        {href ? <Link href={href} className="underline-offset-4 hover:underline">{title}</Link> : title}
      </h3>
      {children}
    </section>
  );
}
const Value = ({ children }: { children: ReactNode }) => <p className="text-2xl font-bold tracking-[-0.02em] tabular-nums">{children}</p>;
/** A source that failed to load: an alert-coloured sentence, never a number (zero and "not built yet" look different). */
const Failed = ({ text }: { text: string }) => (
  <p className="flex items-start gap-1.5 text-sm font-medium text-destructive">
    <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
    {text}
  </p>
);

export default async function AdminDashboardPage() {
  const g = await consoleGate("/admin");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const d = await allowed(consoleDashboard(g.op));
  if (d === undefined) return <AccessDenied capability="dashboard.read" />;
  const planned = PLANNED.filter((p) => d.caps.includes(p.capability));
  const approvalsWaiting = d.approvals.state === "ok" && d.approvals.data.pending > 0;
  const jobsFailing = d.jobs.state === "ok" && d.jobs.data.dead + d.jobs.data.unknown > 0;
  const issuesOpen = d.issues.state === "ok" && d.issues.data.length > 0;
  const casesOpen = d.cases.state === "ok" && d.cases.data.open > 0;
  const flagsOpen = d.risk.state === "ok" && d.risk.data.flags > 0;
  const todo = [d.approvals, d.cases, d.risk, d.jobs, d.issues].some((c) => c.state !== "hidden");
  const platform = d.stores.state !== "hidden" || d.revenue.state !== "hidden";
  return (
    <section className="grid gap-8">
      <PageHeader title="Ringkasan" description={<>Angka dibaca langsung dari sumbernya, per <time dateTime={d.asOf.toISOString()}>{tanggal(d.asOf)}</time>. Kartu tanpa sumber tertulis &ldquo;Belum tersedia&rdquo;, bukan 0.</>} />
      {todo && (
        <section aria-labelledby="todo-heading" className="grid gap-3">
          <h2 id="todo-heading" className="text-base font-semibold">Perlu tindakan</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {d.approvals.state !== "hidden" && (
              <Card title="Persetujuan menunggu" href="/admin/approvals" testId="card-approvals" attention={approvalsWaiting}>
                {d.approvals.state === "error" ? (
                  <Failed text="Sumber persetujuan tidak dapat dibaca. Ini bukan berarti 0." />
                ) : (
                  <>
                    <Value>{d.approvals.data.pending}</Value>
                    <p className="text-sm text-muted-foreground">{d.approvals.data.oldest ? <>Tertua sejak <time dateTime={d.approvals.data.oldest.toISOString()}>{tanggal(d.approvals.data.oldest)}</time></> : "Tidak ada yang menunggu."}</p>
                  </>
                )}
              </Card>
            )}
            {d.cases.state !== "hidden" && (
              <Card title="Kasus terbuka" href="/admin/cases" testId="card-cases" attention={casesOpen}>
                {d.cases.state === "error" ? (
                  <Failed text="Sumber kasus tidak dapat dibaca. Ini bukan berarti 0." />
                ) : (
                  <>
                    <Value>{d.cases.data.open}</Value>
                    <p className="text-sm text-muted-foreground">{d.cases.data.oldest ? <>Tertua dibuka <time dateTime={d.cases.data.oldest.toISOString()}>{tanggal(d.cases.data.oldest)}</time></> : "Tidak ada kasus terbuka."}</p>
                  </>
                )}
              </Card>
            )}
            {d.risk.state !== "hidden" && (
              <Card title="Bendera risiko toko" href="/admin/risk" testId="card-risk" attention={flagsOpen}>
                {d.risk.state === "error" ? (
                  <Failed text="Sumber bendera risiko tidak dapat dibaca. Ini bukan berarti 0." />
                ) : (
                  <>
                    <Value>{d.risk.data.flags}</Value>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      {d.risk.data.flags === 0 ? "Tidak ada bendera yang perlu ditinjau." : `${d.risk.data.flags} bendera di ${d.risk.data.stores} toko. Bendera yang diakui tidak dihitung.`}
                    </p>
                    {d.risk.data.top.length > 0 && (
                      // Rule names and store counts only: the overview carries no store or seller identity (SA-14).
                      <ul className="grid gap-1 pt-1 text-sm">
                        {d.risk.data.top.map((r) => (
                          <li key={r.key} className="flex items-baseline justify-between gap-3">
                            <span>{r.rule}</span>
                            <span className="shrink-0 tabular-nums text-muted-foreground">{r.stores} toko</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </Card>
            )}
            {d.jobs.state !== "hidden" && (
              <Card title="Pekerjaan gagal" href="/admin/ops" testId="card-jobs" attention={jobsFailing}>
                {d.jobs.state === "error" ? (
                  <Failed text="Sumber pekerjaan tidak dapat dibaca. Ini bukan berarti 0." />
                ) : (
                  <>
                    <Value>{d.jobs.data.dead + d.jobs.data.unknown}</Value>
                    <p className="text-sm text-muted-foreground tabular-nums">{d.jobs.data.dead} gagal permanen, {d.jobs.data.unknown} hasil belum diketahui</p>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      Antrean: {d.jobs.data.pending} menunggu
                      {d.jobs.data.oldestDueAt ? <>, yang jatuh tempo tertua sejak <time dateTime={d.jobs.data.oldestDueAt.toISOString()}>{tanggal(d.jobs.data.oldestDueAt)}</time></> : null}.
                    </p>
                  </>
                )}
              </Card>
            )}
            {d.issues.state !== "hidden" && (
              <Card title="Laporan masalah terbuka" href="/admin/issues" testId="card-issues" attention={issuesOpen}>
                {d.issues.state === "error" ? (
                  <Failed text="Sumber laporan tidak dapat dibaca. Ini bukan berarti 0." />
                ) : d.issues.data.length === 0 ? (
                  <>
                    <Value>0</Value>
                    <p className="text-sm text-muted-foreground">Belum ada laporan terbuka.</p>
                  </>
                ) : (
                  // Page names, not ARCH-5 screen codes: the code stays in the link target and on the queue page.
                  <ul className="grid gap-1 pt-1 text-sm">
                    {d.issues.data.map((r) => {
                      const title = issuePageIdentity(r.pageId).title;
                      return (
                        <li key={r.pageId}>
                          <Link className="inline-flex min-h-6 items-baseline gap-1.5 underline underline-offset-4" href={`/admin/issues?pageId=${r.pageId}`}>
                            <span className="font-medium">{title === "Tidak terpetakan" ? `Halaman tidak terpetakan (${r.pageId})` : title}</span>
                            <span className="tabular-nums text-muted-foreground">{r.open} laporan</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            )}
          </div>
        </section>
      )}
      {platform && (
        <section aria-labelledby="platform-heading" className="grid gap-3">
          <h2 id="platform-heading" className="text-base font-semibold">Platform</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {d.stores.state !== "hidden" && (
              <Card title="Toko" href="/admin/stores" testId="card-stores">
                {d.stores.state === "error" ? (
                  <Failed text="Sumber toko tidak dapat dibaca. Ini bukan berarti 0." />
                ) : (
                  <>
                    <Value>{d.stores.data.total}</Value>
                    <p className="text-sm text-muted-foreground tabular-nums" data-testid="stores-status">
                      {d.stores.data.active} aktif + {d.stores.data.suspended} ditangguhkan = {d.stores.data.total} toko
                    </p>
                    {/* Billing state is its own slicing of the same stores: an operator suspension is not a billing state (PR-18). */}
                    <p className="text-sm text-muted-foreground tabular-nums" data-testid="stores-billing">
                      Langganan: {d.stores.data.billing.trial} masa coba + {d.stores.data.billing.active} aktif + {d.stores.data.billing.pastDue} lewat jatuh tempo + {d.stores.data.billing.suspended} ditangguhkan tagihan
                      {d.stores.data.billing.none > 0 ? ` + ${d.stores.data.billing.none} tanpa langganan` : ""} = {d.stores.data.total} toko
                    </p>
                  </>
                )}
              </Card>
            )}
            {d.revenue.state !== "hidden" && (
              <Card title="Pendapatan langganan bulan ini" href="/admin/billing" testId="card-revenue">
                {d.revenue.state === "error" ? (
                  <Failed text="Sumber tagihan langganan tidak dapat dibaca. Ini bukan berarti 0." />
                ) : (
                  <>
                    <Value>{rupiah(d.revenue.data.paid.dppIdr)}</Value>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      DPP dibayar dari {d.revenue.data.paid.count} tagihan sejak <time dateTime={d.revenue.data.since.toISOString()}>{tanggalSaja(d.revenue.data.since)}</time>.
                    </p>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      Ditagihkan bulan ini: {d.revenue.data.invoiced.count} tagihan, DPP {rupiah(d.revenue.data.invoiced.dppIdr)}.
                    </p>
                    {d.revenue.data.ppn && (
                      <p className="text-sm text-muted-foreground tabular-nums">
                        PPN terpisah: {rupiah(d.revenue.data.ppn.paidIdr)} dibayar, {rupiah(d.revenue.data.ppn.invoicedIdr)} ditagihkan.
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">Comp tidak dihitung sebagai pendapatan.</p>
                  </>
                )}
              </Card>
            )}
          </div>
        </section>
      )}
      {planned.length > 0 && (
        // Not data: a quiet list of pages whose numbers are not on the overview yet, so nothing here can be read as a zero.
        <section aria-labelledby="planned-heading" className="grid gap-2 rounded-lg bg-canvas p-4">
          <h2 id="planned-heading" className="text-sm font-semibold">Belum tersedia di sini</h2>
          <p className="text-sm text-muted-foreground">Angka halaman berikut belum dibaca untuk ringkasan. Buka halamannya untuk data langsung.</p>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {planned.map((p) => (
              <li key={p.title} data-testid={`card-planned-${p.capability.replace(/\./g, "-")}`}>
                <Link href={p.href} className="inline-flex min-h-6 items-center underline underline-offset-4">{p.title}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!platform && !todo && planned.length === 0 && (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">Izin Anda saat ini tidak membuka kartu ringkasan apa pun. Menu di samping hanya menampilkan halaman yang boleh Anda buka.</p>
      )}
    </section>
  );
}
