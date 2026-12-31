import { Pager } from "@/components/pager";
import { pageOf, parsePage } from "@/lib/paging";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleGate } from "@/lib/console-gate";
import { capabilityLabel } from "@/lib/console-labels";
import { allowed } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { staffList } from "@bukalaris/db";
import { ClipboardCheckIcon, ShieldAlertIcon, ShieldOffIcon } from "lucide-react";
import Link from "next/link";
import { AccessDenied } from "../access-denied";
import { openedAt } from "../opened-from";
import { isSensitive } from "./grant-row";

export const metadata = { title: "Staf dan izin" };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function StaffPage({ searchParams }: PageProps<"/admin/staff">) {
  const g = await consoleGate("/admin/staff");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const rows = await allowed(staffList(g.op));
  if (rows === undefined) return <AccessDenied capability="staff.read" />;
  const sp = await searchParams;
  const statusFilter = first(sp.status);
  const noMfa = first(sp.mfa) === "none";
  const q = first(sp.q).trim();
  const qLower = q.toLowerCase();

  // Every count is the number of rows its link opens, so it follows the search and the other filter.
  const found = rows.filter((s) => !qLower || `${s.email} ${s.name} ${s.userId} ${s.grants.map((gr) => `${gr.capability} ${capabilityLabel(gr.capability)}`).join(" ")}`.toLowerCase().includes(qLower));
  const inTab = (s: (typeof rows)[number]) => (statusFilter !== "active" && statusFilter !== "deactivated") || s.status === statusFilter;
  const people = found.filter((s) => !noMfa || !s.mfaEnrolled);
  const activeCount = people.filter((s) => s.status === "active").length;
  const list = pageOf(people.filter(inTab), parsePage(sp.page));
  const visible = list.rows;

  const tabHref = (st: string, to = 1) => {
    const p = new URLSearchParams();
    if (st) p.set("status", st);
    if (q) p.set("q", q);
    if (noMfa) p.set("mfa", "none");
    if (to > 1) p.set("page", String(to));
    return p.size ? `/admin/staff?${p}` : "/admin/staff";
  };
  const filtered = Boolean(statusFilter || q || noMfa);

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Staf dan izin"
        action={
          <>
            <Link href="/admin/staff/access-reviews" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <ClipboardCheckIcon data-icon="inline-start" aria-hidden />Review akses
            </Link>
            <Link href="/admin/staff/break-glass" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <ShieldAlertIcon data-icon="inline-start" aria-hidden />Akses darurat
            </Link>
          </>
        }
      />

      {rows.length > 0 && (
        <>
          <FilterTabs
            label="Filter status staf"
            current={statusFilter === "active" || statusFilter === "deactivated" ? statusFilter : ""}
            items={[
              { value: "", label: "Semua", count: people.length, href: tabHref("") },
              { value: "active", label: "Aktif", count: activeCount, href: tabHref("active") },
              { value: "deactivated", label: "Dinonaktifkan", count: people.length - activeCount, href: tabHref("deactivated") },
            ]}
          />
          <ListToolbar
            action="/admin/staff"
            keep={{ status: statusFilter || undefined }}
            search={{ value: q, placeholder: "Nama, email, atau izin", label: "Cari staf" }}
            filters={[{ name: "mfa", label: "Verifikasi dua langkah", icon: <ShieldOffIcon />, value: noMfa ? "none" : "", options: [{ value: "none", label: "Belum aktif", count: found.filter((s) => inTab(s) && !s.mfaEnrolled).length }] }]}
          />
        </>
      )}

      {visible.length === 0 ? (
        <EmptyState
          filtered={filtered}
          title={filtered ? "Tidak ada staf yang cocok" : "Belum ada staf"}
          action={filtered ? <Link href="/admin/staff" className={buttonVariants({ variant: "outline", size: "sm" })}>Tampilkan semua</Link> : undefined}
        >
          {!filtered && "Staf ditambahkan oleh tim teknis lewat pengaturan server."}
        </EmptyState>
      ) : (
        <Table cards stickyHeader aria-label="Daftar staf">
          <TableHeader>
            <TableRow>
              <TableHead>Staf</TableHead>
              <TableHead>Izin</TableHead>
              <TableHead>Sesi terbaru</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((s) => {
              const sensitive = s.grants.filter((gr) => isSensitive(gr.capability)).length;
              return (
                <TableRow key={s.userId} href={openedAt(`/admin/staff/${s.userId}`, tabHref(statusFilter, list.page))} data-testid={`staf-${s.email}`}>
                  <TableCell place="name" className="whitespace-normal [overflow-wrap:anywhere]">
                    <Link href={openedAt(`/admin/staff/${s.userId}`, tabHref(statusFilter, list.page))} className="inline-block min-h-6 font-medium underline-offset-4 hover:underline">{s.name}</Link>
                    <span className="block text-xs text-muted-foreground">{s.email}</span>
                  </TableCell>
                  <TableCell place="fact" className="tabular-nums">{s.grants.length} izin{sensitive > 0 && <span className="text-muted-foreground">, {sensitive} sensitif</span>}<span className="text-muted-foreground sm:hidden"> · {s.lastSessionAt ? tanggal(s.lastSessionAt) : "tidak sedang masuk"}</span></TableCell>
                  <TableCell className="text-muted-foreground">{s.lastSessionAt ? <time dateTime={s.lastSessionAt.toISOString()}>{tanggal(s.lastSessionAt)}</time> : "Tidak sedang masuk"}</TableCell>
                  <TableCell place="state">
                    <span className="flex flex-wrap gap-1.5">
                      <StatusBadge label={s.status === "active" ? "Aktif" : "Dinonaktifkan"} tone={s.status === "active" ? "success" : "destructive"} />
                      {!s.mfaEnrolled && <StatusBadge label="Tanpa verifikasi dua langkah" tone="warning" />}
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="staf" href={(n) => tabHref(statusFilter, n)} />
    </section>
  );
}
