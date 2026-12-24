import { Code } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { ListToolbar } from "@/components/list-toolbar";
import { PageHeader } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { parsePage } from "@/lib/paging";
import { domainReason, domainStatus } from "@/lib/status";
import { consoleDomains, DOMAIN_PAGE } from "@bukalaris/db";
import Link from "next/link";
import { AccessDenied } from "../access-denied";

export const metadata = { title: "Domain toko" };

/** SA-19: every domain a store claimed, what the provider last said of it and when. Read only: the store's owner adds and removes (SC-18, T-15). */
export default async function DomainsPage({ searchParams }: PageProps<"/admin/domains">) {
  const g = await consoleGate("/admin/domains");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { q: rawQ, page: rawPage } = await searchParams;
  const q = typeof rawQ === "string" ? rawQ.trim().slice(0, 100) : "";
  const page = parsePage(rawPage);
  const list = await allowed(consoleDomains(g.op, { q, page }));
  if (list === undefined) return <AccessDenied capability="tenants.manage" />;
  const href = (p: number) => {
    const query = new URLSearchParams({ ...(q && { q }), ...(p > 1 && { page: String(p) }) });
    return query.size ? `/admin/domains?${query}` : "/admin/domains";
  };
  return (
    <section className="grid gap-6">
      <PageHeader title="Domain toko" badge={!list.on ? <StatusBadge label="Nonaktif" tone="secondary" /> : undefined} description={list.on ? undefined : "Domain sendiri belum dinyalakan di server ini."} />
      {(list.total > 0 || q || page > 1) && <ListToolbar action="/admin/domains" search={{ value: q, label: "Cari domain", placeholder: "Domain atau toko" }} found={{ count: list.total, noun: "domain" }} />}
      {list.rows.length === 0 ? (
        q || page > 1 ? (
          <EmptyState kind="none" title="Tidak ada domain yang cocok" action={<Link href="/admin/domains" className={buttonVariants({ variant: "outline" })}>Lihat semua</Link>} />
        ) : (
          <EmptyState title="Belum ada toko yang memakai domain sendiri" />
        )
      ) : (
        <Table stickyHeader cards aria-label="Domain toko">
          <TableHeader>
            <TableRow>
              <TableHead>Domain</TableHead>
              <TableHead>Toko</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Provider</TableHead>
              <TableHead>Terakhir dicek</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.rows.map((d) => (
              <TableRow key={d.id} href={`/admin/stores/${d.storeId}`} data-testid={`domain-${d.host}`}>
                <TableCell place="name" className="font-medium whitespace-normal"><span className="[overflow-wrap:anywhere]">{d.host}</span></TableCell>
                <TableCell className="whitespace-normal"><Link href={`/admin/stores/${d.storeId}`} className="underline-offset-4 hover:underline">{d.storeName}</Link></TableCell>
                <TableCell place="state" className="whitespace-normal">
                  <StatusBadge {...domainStatus(d)} />
                  {d.state !== "active" && d.reason && <span className="mt-1 block text-xs text-muted-foreground">{domainReason[d.reason]}</span>}
                  {d.hostnameState && <span className="mt-1 block text-xs text-muted-foreground sm:hidden"><Code>{d.hostnameState} / {d.certificateState}</Code></span>}
                </TableCell>
                <TableCell className="whitespace-normal">{d.hostnameState ? <Code>{d.hostnameState} / {d.certificateState}</Code> : "–"}</TableCell>
                <TableCell place="fact" className="whitespace-normal text-muted-foreground"><span className="sm:hidden">{d.storeName} · </span>{d.checkedAt ? <time dateTime={d.checkedAt.toISOString()}>{tanggal(d.checkedAt)}</time> : "Belum dicek"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager page={page} pages={Math.max(1, Math.ceil(list.total / DOMAIN_PAGE))} total={list.total} noun="domain" href={href} />
    </section>
  );
}
