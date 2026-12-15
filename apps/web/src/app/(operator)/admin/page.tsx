import { PageHeader } from "@/components/page-header";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { consoleDashboard, issuePageIdentity, type PlatformCapability } from "@bukalaris/db";
import { cn } from "cn";
import { CircleAlertIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccessDenied } from "./access-denied";

// A layout's title template applies to child segments only, so the dashboard (same segment as the layout) names itself in full.
export const metadata = { title: { absolute: "Ringkasan — Bukalaris Owner" } };

// Cards of the planned sources. They are listed, with the capability that will gate them, so an operator sees what is not
// built yet instead of a zero (UX-22 SA-14: "no data yet" is never rendered as 0).
const PLANNED: { capability: PlatformCapability; title: string; href: string }[] = [
  { capability: "billing.read", title: "Pendapatan langganan", href: "/admin/billing" },
  { capability: "finance.read", title: "Saldo penjual dan kewajiban", href: "/admin/money" },
  { capability: "payouts.process", title: "Antrean pencairan dan refund", href: "/admin/payouts" },
  { capability: "cases.read", title: "Kasus terbuka", href: "/admin/cases" },
  { capability: "tenants.read", title: "Bendera risiko toko", href: "/admin/risk" },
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
  const todo = d.approvals.state !== "hidden" || d.jobs.state !== "hidden" || d.issues.state !== "hidden";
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
            {d.jobs.state !== "hidden" && (
              <Card title="Pekerjaan gagal" href="/admin/ops" testId="card-jobs" attention={jobsFailing}>
                {d.jobs.state === "error" ? (
                  <Failed text="Sumber pekerjaan tidak dapat dibaca. Ini bukan berarti 0." />
                ) : (
                  <>
                    <Value>{d.jobs.data.dead + d.jobs.data.unknown}</Value>
                    <p className="text-sm text-muted-foreground tabular-nums">{d.jobs.data.dead} gagal permanen, {d.jobs.data.unknown} hasil belum diketahui</p>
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
      {d.stores.state !== "hidden" && (
        <section aria-labelledby="platform-heading" className="grid gap-3">
          <h2 id="platform-heading" className="text-base font-semibold">Platform</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Card title="Toko" href="/admin/stores" testId="card-stores">
              {d.stores.state === "error" ? (
                <Failed text="Sumber toko tidak dapat dibaca. Ini bukan berarti 0." />
              ) : (
                <>
                  <Value>{d.stores.data.total}</Value>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {d.stores.data.active} aktif + {d.stores.data.suspended} ditangguhkan = {d.stores.data.total} toko
                  </p>
                </>
              )}
            </Card>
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
      {d.stores.state === "hidden" && !todo && planned.length === 0 && (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">Izin Anda saat ini tidak membuka kartu ringkasan apa pun. Menu di samping hanya menampilkan halaman yang boleh Anda buka.</p>
      )}
    </section>
  );
}
