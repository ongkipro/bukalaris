import { Pager } from "@/components/pager";
import { SortHead } from "@/components/sort-head";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { RowMenu } from "@/components/row-menu";
import { Initial } from "@/components/store-switcher";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { daysUntil, lockedLabel, storeBillingLabel } from "@/lib/billing";
import { angka, tanggal, tanggalSaja } from "@/lib/format";
import { storeStatusLabel, storeStatusTone } from "@/lib/status";
import { storefrontHome } from "@/lib/storefront";
import { listStores, STORE_BILLING_STATES } from "@bukalaris/db";
import { BanIcon, CheckCircle2Icon, CreditCardIcon, ExternalLinkIcon, EyeIcon, PlusIcon, StoreIcon } from "lucide-react";
import Link from "next/link";
import { SortMenu } from "@/components/sort-menu";
import { AccessDenied } from "../access-denied";
import { reactivateStoreAction } from "./actions";
import { storeListFilter } from "./list-filter";
import { blockerText } from "./setup-steps";

export const metadata = { title: "Toko" };

const TABS = [
  { value: "", label: "Semua" },
  { value: "active", label: "Aktif" },
  { value: "suspended", label: "Ditangguhkan" },
] as const;

const SORT_LABEL = { last: "Pesanan terbaru", orders: "Pesanan terbanyak", ends: "Langganan segera habis", id: "Terlama terdaftar" } as const;
const GROUP_LABEL = { new: "Baru, 30 hari", selling: "Ada pesanan", paying: "Membayar", comp: "Masa gratis", ending: "Habis dalam 7 hari", unready: "Belum siap jualan", quiet: "Sepi 14 hari" } as const;

export default async function AdminStoresPage({ searchParams }: PageProps<"/admin/stores">) {
  const g = await consoleGate("/admin/stores");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const { error, saved } = sp;
  const canBilling = g.caps.includes("billing.read");
  const { filter, groups } = storeListFilter(sp, canBilling);
  const { q, billing, group, days, sort } = filter;
  const status = filter.status ?? "";
  const list = await allowed(listStores(g.op, filter));
  if (list === undefined) return <AccessDenied capability="tenants.read" />;
  const { stores: shown, counts } = list;
  const homes = new Map(await Promise.all(shown.map(async (s) => [s.id, await storefrontHome(s.slug)] as const)));
  const canManage = g.caps.includes("tenants.manage");
  const narrowed = !!(status || q || billing || group);
  const href = (nextStatus: string, to = 1, by: string = sort) => {
    const p = new URLSearchParams();
    if (nextStatus) p.set("status", nextStatus);
    if (q) p.set("q", q);
    if (billing) p.set("billing", billing);
    if (group) p.set("group", group);
    if (days === 7) p.set("days", "7");
    if (by !== "last") p.set("sort", by);
    if (to > 1) p.set("page", String(to));
    return p.size ? `/admin/stores?${p}` : "/admin/stores";
  };
  const here = href(status, list.page);
  const detail = (id: number) => `/admin/stores/${id}?back=${encodeURIComponent(here)}`;

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Toko"
        action={canManage && (
          <Link href="/admin/stores/new" className={buttonVariants()}>
            <PlusIcon data-icon="inline-start" aria-hidden />Buat toko
          </Link>
        )}
      />
      <Notice error={error} saved={saved} />
      {(counts.all > 0 || narrowed) && (
        <div className="grid gap-4">
          <FilterTabs
            label="Filter status toko"
            current={status}
            items={TABS.map((t) => ({
              value: t.value,
              label: t.label,
              href: href(t.value),
              count: counts[t.value || "all"],
            }))}
          />
          <ListToolbar
            key={status || "all"}
            action="/admin/stores"
            keep={{ status: status || undefined, sort: sort === "last" ? undefined : sort, days: days === 7 ? "7" : undefined }}
            search={{ value: q, label: "Cari toko", placeholder: "Cari nama, alamat link, atau ID toko" }}
            filters={[
              ...(canBilling ? [{ name: "billing", label: "Langganan", icon: <CreditCardIcon />, value: billing ?? "", options: STORE_BILLING_STATES.map((b) => ({ value: b, label: storeBillingLabel[b] })) }] : []),
              { name: "group", label: "Kelompok", icon: <StoreIcon />, value: group ?? "", options: groups.map((x) => ({ value: x, label: GROUP_LABEL[x] })) },
            ]}
            found={{ count: list.total, noun: "toko" }}
          >
            <SortMenu value={sort} options={(Object.keys(SORT_LABEL) as (keyof typeof SORT_LABEL)[]).filter((s) => s !== "ends" || canBilling).map((s) => ({ value: s, label: SORT_LABEL[s], href: href(status, 1, s) }))} />
          </ListToolbar>
        </div>
      )}
      {shown.length === 0 ? (
        narrowed ? (
          <EmptyState filtered title={q ? `Tidak ada toko yang cocok dengan “${q}”` : "Tidak ada toko yang cocok dengan filter"} action={<Link href="/admin/stores" className={buttonVariants({ variant: "outline" })}>Lihat semua toko</Link>} />
        ) : (
          <EmptyState title="Belum ada toko" action={canManage && <Link href="/admin/stores/new" className={buttonVariants({ variant: "outline" })}>Buat toko pertama</Link>} />
        )
      ) : (
        <Table stickyHeader cards>
          <caption className="sr-only">Daftar toko</caption>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[30%]">Toko</TableHead>
              {canBilling && <SortHead href={href(status, 1, "ends")} active={sort === "ends" && "ascending"}>Langganan</SortHead>}
              <SortHead numeric href={href(status, 1, "orders")} active={sort === "orders" && "descending"}>Pesanan {days} hari</SortHead>
              <SortHead className="sm:max-xl:hidden" href={href(status, 1, "last")} active={sort === "last" && "descending"}>Pesanan terakhir</SortHead>
              <TableHead numeric className="sm:max-xl:hidden">Produk</TableHead>
              <TableHead>Status</TableHead>
              <TableHead><span className="sr-only">Tindakan</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((s) => {
              const left = s.subscription?.until && s.subscription.until > new Date() ? daysUntil(s.subscription.until) : null;
              const badge = <StatusBadge label={storeStatusLabel[s.status]} tone={storeStatusTone[s.status]} />;
              const blocker = s.blocker && blockerText(s.blocker);
              // Suspending asks for the store's name, a reason and a case, so it opens the panel of the store's own page.
              const change = canManage && (s.status === "active"
                ? { label: "Tangguhkan", icon: <BanIcon />, href: `${detail(s.id)}&panel=tangguhkan` }
                : {
                    label: "Aktifkan kembali",
                    icon: <CheckCircle2Icon />,
                    action: reactivateStoreAction.bind(null, s.id, here),
                    confirm: {
                      title: `Aktifkan kembali toko "${s.name}"?`,
                      message: `Seller Admin dan toko online /${s.slug} terbuka lagi.`,
                      ask: { name: "reason", label: "Alasan pengaktifan kembali", placeholder: "Minimal 5 karakter, tercatat di audit" },
                    },
                  });
              return (
                <TableRow key={s.id} href={detail(s.id)}>
                  <TableCell place="name" className="whitespace-normal sm:min-w-48">
                    <span className="flex items-start gap-3">
                      <Initial name={s.name} className="mt-0.5 size-8 bg-accent text-accent-foreground max-sm:hidden" />
                      <span className="min-w-0">
                        <Link href={detail(s.id)} title={s.name} className="font-medium [overflow-wrap:anywhere] underline-offset-4 hover:underline">{s.name}</Link>
                        <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums [overflow-wrap:anywhere] max-sm:hidden">/{s.slug} · ID {s.id}</span>
                        {blocker && <span className={`mt-0.5 block text-xs ${blocker.stuck ? "text-destructive" : "text-warning"}`} data-testid="store-blocker">{blocker.text}</span>}
                      </span>
                    </span>
                  </TableCell>
                  {canBilling && (
                    <TableCell place="state" className="whitespace-normal" data-testid="store-subscription">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {s.status === "suspended" && <span className="sm:hidden">{badge}</span>}
                        {s.subscription ? (
                          <>
                            <span className={s.subscription.state === "past_due" || s.subscription.state === "suspended" ? "font-medium text-destructive" : undefined}>{storeBillingLabel[s.subscription.state]}</span>
                            {left !== null && left <= 7 && <Badge variant="warning">sisa {left} hari</Badge>}
                          </>
                        ) : "–"}
                      </span>
                      {s.subscription?.lockedAt ? <span className="block text-xs text-muted-foreground">{lockedLabel(s.subscription.state)} <time dateTime={s.subscription.lockedAt.toISOString()}>{tanggal(s.subscription.lockedAt)}</time></span> : s.subscription?.until && <span className="block text-xs text-muted-foreground max-sm:hidden">sampai <time dateTime={s.subscription.until.toISOString()}>{tanggalSaja(s.subscription.until)}</time></span>}
                    </TableCell>
                  )}
                  <TableCell numeric place="amount" data-testid="store-orders">
                    {angka(s.orders)} <span className="text-muted-foreground sm:hidden">pesanan</span>
                  </TableCell>
                  <TableCell place="fact" className="sm:max-xl:hidden">
                    <span className="text-muted-foreground sm:hidden">Pesanan terakhir: </span>
                    {s.lastOrderAt ? <time dateTime={s.lastOrderAt.toISOString()}>{tanggalSaja(s.lastOrderAt)}</time> : <span className="text-muted-foreground">Belum pernah</span>}
                  </TableCell>
                  <TableCell numeric className="sm:max-xl:hidden">{angka(s.products)}</TableCell>
                  <TableCell place={canBilling ? undefined : "state"}>
                    {change ? <RowMenu label={`Ubah status ${s.name}: ${storeStatusLabel[s.status]}`} status={badge} items={[change]} /> : badge}
                  </TableCell>
                  <TableCell place="menu" className="text-right">
                    <RowMenu
                      label={`Aksi lain untuk ${s.name}`}
                      items={[
                        { label: "Buka detail toko", icon: <EyeIcon />, href: detail(s.id) },
                        { label: "Lihat toko online", icon: <ExternalLinkIcon />, href: homes.get(s.id)!, external: true },
                        change,
                      ]}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="toko" href={(n) => href(status, n)} />
    </section>
  );
}
