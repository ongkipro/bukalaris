import { EmptyState } from "@/components/empty-state";
import { ListToolbar } from "@/components/list-toolbar";
import { Pager } from "@/components/pager";
import { SortHead } from "@/components/sort-head";
import { SortMenu } from "@/components/sort-menu";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { billingStateTone, lockedLabel, storeBillingLabel } from "@/lib/billing";
import { tanggal } from "@/lib/format";
import { parsePage } from "@/lib/paging";
import { BILLING_STORE_SORTS, billingStores, STORE_BILLING_STATES, type OperatorScope } from "@bukalaris/db";
import { CreditCardIcon } from "lucide-react";
import Link from "next/link";

const SORT_LABEL = { ends: "Segera habis", name: "Nama toko", id: "Terlama terdaftar" } as const;

/** SA-09, tab Toko: the subscription of every store. */
export async function StoresTab({ op, params }: { op: OperatorScope; params: Record<string, string | string[] | undefined> }) {
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const state = STORE_BILLING_STATES.find((s) => s === params.state);
  const sort = BILLING_STORE_SORTS.find((s) => s === params.sort) ?? "ends";
  const list = await billingStores(op, { q, state, sort, page: parsePage(params.page) });
  const href = (n = 1, by: string = sort) => `/admin/billing?${new URLSearchParams({ tab: "toko", ...(q && { q }), ...(state && { state }), ...(by !== "ends" && { sort: by }), ...(n > 1 && { page: String(n) }) })}`;
  const detail = (id: number) => `/admin/stores/${id}`;
  return (
    <div className="grid gap-4" id="toko">
      <ListToolbar
        action="/admin/billing"
        keep={{ tab: "toko", sort: sort === "ends" ? undefined : sort }}
        search={{ value: q, label: "Cari toko", placeholder: "Cari nama, slug, atau ID toko" }}
        filters={[{ name: "state", label: "Status", icon: <CreditCardIcon />, value: state ?? "", options: STORE_BILLING_STATES.map((s) => ({ value: s, label: storeBillingLabel[s], count: list.counts[s] })) }]}
        found={{ count: list.total, noun: "toko" }}
      >
        <SortMenu value={sort} options={BILLING_STORE_SORTS.map((s) => ({ value: s, label: SORT_LABEL[s], href: href(1, s) }))} />
      </ListToolbar>
      {list.stores.length === 0 ? (
        q || state ? <EmptyState filtered title="Tidak ada toko yang cocok" action={<Link href="/admin/billing?tab=toko" className={buttonVariants({ variant: "outline" })}>Lihat semua toko</Link>} /> : <EmptyState title="Belum ada toko" />
      ) : (
        <Table cards stickyHeader>
          <caption className="sr-only">Langganan per toko</caption>
          <TableHeader>
            <TableRow>
              <SortHead href={href(1, "name")} active={sort === "name" && "ascending"}>Toko</SortHead>
              <TableHead>Langganan</TableHead>
              <SortHead href={href(1, "ends")} active={sort === "ends" && "ascending"}>Aktif sampai</SortHead>
              <TableHead>Ditangguhkan operator</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.stores.map((r) => (
              <TableRow key={r.storeId} href={detail(r.storeId)} data-testid="billing-store-row">
                <TableCell place="name" className="whitespace-normal">
                  <Link href={detail(r.storeId)} className="inline-flex min-h-6 items-center font-medium underline-offset-4 [overflow-wrap:anywhere] hover:underline">{r.name}</Link>
                  <span className="block text-xs text-muted-foreground tabular-nums [overflow-wrap:anywhere]">/{r.slug} · #{r.storeId}</span>
                </TableCell>
                <TableCell place="state"><StatusBadge label={storeBillingLabel[r.state]} tone={billingStateTone[r.state]} /></TableCell>
                <TableCell place={r.suspendedAt ? undefined : "fact"}>{r.lockedAt ? <>{lockedLabel(r.state)} <time dateTime={r.lockedAt.toISOString()}>{tanggal(r.lockedAt)}</time></> : <><span className="text-muted-foreground sm:hidden">Aktif sampai </span>{r.coveredUntil ? <time dateTime={r.coveredUntil.toISOString()}>{tanggal(r.coveredUntil)}</time> : "tanpa batas"}</>}</TableCell>
                <TableCell place={r.suspendedAt ? "fact" : undefined}>{r.suspendedAt ? <><span className="text-muted-foreground sm:hidden">Ditangguhkan </span>{tanggal(r.suspendedAt)}</> : "–"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="toko" href={(n) => href(n)} />
    </div>
  );
}
