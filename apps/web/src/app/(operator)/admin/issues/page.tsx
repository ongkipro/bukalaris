import { DateRange } from "@/components/date-range";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { OlderPager } from "@/components/pager";
import { SortMenu } from "@/components/sort-menu";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { tanggal } from "@/lib/format";
import { log } from "@/lib/log";
import { ISSUE_CATEGORY_LABEL, ISSUE_SEVERITY_LABEL, ISSUE_SEVERITY_TONE, ISSUE_STATUS_LABEL, ISSUE_STATUS_TONE } from "@/lib/governance";
import { consoleIssues, DAY_MS, DomainError, ISSUE_CATEGORIES, ISSUE_SEVERITIES, ISSUE_STATUSES, jakartaDate, staffChoices, type IssuePage } from "@bukalaris/db";
import { DownloadIcon, FileTextIcon, FlagIcon, ScrollTextIcon, TagIcon, UserIcon } from "lucide-react";
import Link from "next/link";
import { ZodError } from "zod";
import { AccessDenied } from "../access-denied";
import { openedAt } from "../opened-from";
import { takeIssueAction } from "./actions";
import { issueListFilter } from "./list-filter";

export const metadata = { title: "Laporan masalah" };

export default async function IssuesPage({ searchParams }: PageProps<"/admin/issues">) {
  const g = await consoleGate("/admin/issues");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const { error: failed, saved } = sp;
  const { values, filter } = issueListFilter(sp);
  const staff = await staffChoices(g.op, "ops.issues.manage", "ops.issues.manage");
  let data: IssuePage | undefined;
  let error: string | undefined;
  try {
    data = await consoleIssues(g.op, filter);
  } catch (err) {
    if (err instanceof ZodError || err instanceof DomainError) error = "Filter ini tidak valid.";
    else await log("error", "issue source unavailable", { module: "admin.issues", operation: "consoleIssues", error_name: err instanceof Error ? err.name : "unknown" });
  }
  const params = new URLSearchParams(values);
  params.delete("cursor");
  const hasFilter = Object.keys(values).some((k) => k !== "cursor" && k !== "sort");
  const exported = new URLSearchParams(filter);
  exported.delete("cursor");
  const totalCount = data ? data.counts.reduce((sum, r) => sum + r.count, 0) : undefined;
  const tabHref = (statusValue: string) => {
    const p = new URLSearchParams(params);
    if (statusValue) p.set("status", statusValue);
    else p.delete("status");
    return p.size ? `/admin/issues?${p}` : "/admin/issues";
  };

  const sortHref = (sort: string) => {
    const p = new URLSearchParams(params);
    if (sort === "newest") p.delete("sort");
    else p.set("sort", sort);
    return p.size ? `/admin/issues?${p}` : "/admin/issues";
  };
  const now = new Date();
  const today = jakartaDate(now);
  const periods = [["", "Semua waktu"], [today, "Hari ini"], ...[7, 30, 90].map((n) => [jakartaDate(new Date(now.getTime() - (n - 1) * DAY_MS)), `${n} hari terakhir`])].map(([from, label]) => {
    const p = new URLSearchParams(params);
    p.delete("from");
    p.delete("to");
    if (from) { p.set("from", from); p.set("to", today); }
    return { value: from!, label: label!, href: p.size ? `/admin/issues?${p}` : "/admin/issues" };
  });
  // The dates in force, as days: an older link may carry an exact time, or only one end.
  const dayOf = (v: string | undefined) => { const at = v ? new Date(v) : undefined; return at && !Number.isNaN(at.getTime()) ? jakartaDate(at) : ""; };
  const [fromDay, toDay] = [dayOf(filter.from), dayOf(filter.to)];
  const here = `/admin/issues${Object.keys(values).length ? `?${new URLSearchParams(values)}` : ""}`;
  const options = (labels: Record<string, string>, of: readonly string[]) => of.map((value) => ({ value, label: labels[value] ?? value }));

  return (
    <section className="grid min-w-0 gap-6">
      <PageHeader
        title="Laporan masalah"
        description="Setiap pembacaan dan ekspor tercatat di audit."
        more={data ? (["csv", "json"] as const).map((format) => ({ label: `Unduh ${format.toUpperCase()}`, icon: <DownloadIcon />, href: `/admin/issues/export?${exported}&format=${format}`, external: true })) : []}
      />
      <Notice error={failed} saved={saved} savedText="Laporan sekarang kamu pegang." />

      <div className="grid gap-4">
      {data && (
        <FilterTabs
          label="Filter status laporan"
          current={values.status ?? ""}
          items={[
            { value: "", label: "Semua", href: tabHref(""), count: totalCount! },
            ...ISSUE_STATUSES.map((s) => ({
              value: s as string,
              label: ISSUE_STATUS_LABEL[s] ?? s,
              href: tabHref(s),
              count: data.counts.find((r) => r.status === s)?.count ?? 0,
            })),
          ]}
        />
      )}
      {((totalCount ?? 0) > 0 || hasFilter) && (
      <ListToolbar
        action="/admin/issues"
        keep={{ status: values.status, sort: values.sort, from: values.from, to: values.to }}
        search={{ value: values.q ?? "", label: "Cari deskripsi", placeholder: "Cari deskripsi" }}
        filters={[
          { name: "severity", label: "Tingkat", icon: <FlagIcon />, value: values.severity ?? "", options: options(ISSUE_SEVERITY_LABEL, ISSUE_SEVERITIES) },
          { name: "assigneeId", label: "Penanggung jawab", icon: <UserIcon />, value: values.assigneeId ?? "", options: [{ value: "unassigned", label: "Belum ada" }, ...staff.map((s) => ({ value: s.userId, label: s.userId === g.op.userId ? `${s.name} (kamu)` : s.name }))] },
          { name: "pageId", label: "Halaman", icon: <FileTextIcon />, value: values.pageId ?? "", options: (data?.pages ?? []).map((p) => ({ value: p.pageId, label: `${p.title} (${p.pageId})` })) },
          { name: "category", label: "Jenis", icon: <TagIcon />, value: values.category ?? "", options: options(ISSUE_CATEGORY_LABEL, ISSUE_CATEGORIES) },
          { name: "hasLog", label: "Tautan log", icon: <ScrollTextIcon />, value: values.hasLog ?? "", options: [{ value: "yes", label: "Ada" }, { value: "no", label: "Tidak ada" }] },
        ]}
      >
        <DateRange
          action="/admin/issues"
          presets={periods}
          current={!fromDay && !toDay ? "" : toDay === today ? fromDay : "custom"}
          from={fromDay || toDay}
          to={toDay || (fromDay && today)}
          today={today}
          keep={[...params].filter(([k]) => k !== "from" && k !== "to")}
        />
        <SortMenu value={values.sort === "severity" ? "severity" : "newest"} options={[{ value: "newest", label: "Terbaru", href: sortHref("newest") }, { value: "severity", label: "Paling parah", href: sortHref("severity") }]} />
      </ListToolbar>
      )}
      </div>

      {!data && !error && <EmptyState kind="failed" title="Laporan gagal dibaca. Ini bukan berarti antrean kosong." />}
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3.5 py-2.5 text-sm text-destructive">
          {error} <Link href="/admin/issues" className="font-medium underline underline-offset-4">Hapus filter</Link>
        </p>
      )}
      {data && (
        <>
          {data.items.length === 0 ? (
            <EmptyState
              filtered={hasFilter}
              title={hasFilter ? "Tidak ada laporan yang cocok dengan filter" : "Belum ada laporan masalah"}
              action={
                hasFilter ? (
                  <Link href="/admin/issues" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Hapus filter
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <Table stickyHeader cards aria-label="Laporan masalah">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[52%]">Laporan</TableHead>
                  <TableHead>Tingkat</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Penanggung jawab</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((r) => (
                  <TableRow key={r.id} href={openedAt(`/admin/issues/${r.id}`, here)} data-testid="issue-row">
                    <TableCell place="name" className="whitespace-normal [overflow-wrap:anywhere]">
                      <Link className="line-clamp-2 font-medium underline-offset-4 hover:underline" href={openedAt(`/admin/issues/${r.id}`, here)}>{r.description}</Link>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        #{r.id} · {r.pageTitle} ({r.pageId}) · <time dateTime={r.createdAt.toISOString()}>{tanggal(r.createdAt)}</time>
                      </span>
                    </TableCell>
                    <TableCell place="fact"><StatusBadge label={ISSUE_SEVERITY_LABEL[r.severity] ?? r.severity} tone={ISSUE_SEVERITY_TONE[r.severity] ?? "secondary"} /></TableCell>
                    <TableCell place="state"><StatusBadge label={ISSUE_STATUS_LABEL[r.status] ?? r.status} tone={ISSUE_STATUS_TONE[r.status] ?? "secondary"} /></TableCell>
                    <TableCell place="step" className="whitespace-normal">
                      {r.assigneeId ? (r.assigneeId === g.op.userId ? "Kamu" : (data.people[r.assigneeId] ?? "Staf yang sudah pergi")) : (
                        <form action={takeIssueAction.bind(null, r.id, here, "list")}>
                          <CsrfField />
                          <SubmitButton variant="outline" size="sm" pendingText="Mengambil…">Ambil sendiri<span className="sr-only"> laporan #{r.id}</span></SubmitButton>
                        </form>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <OlderPager newest={values.cursor ? `/admin/issues${params.size ? `?${params}` : ""}` : undefined} older={data.nextCursor !== null ? `/admin/issues?${new URLSearchParams([...params, ["cursor", String(data.nextCursor)]])}` : undefined} noun="laporan" labels={["Kembali ke awal", "Laporan berikutnya"]} />
        </>
      )}
    </section>
  );
}
