import { ShowNumbers, TrendChart } from "@/components/charts/trend-chart";
import { ConsoleSection } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ActionTiles, type ActionTile } from "@/components/action-tiles";
import { HomeBand } from "@/components/home-band";
import { MoneyRows, Total } from "@/components/money-rows";
import { StageRibbon } from "@/components/stage-ribbon";
import { buttonVariants } from "@/components/ui/button";
import { consoleGate } from "@/lib/console-gate";
import { allowed, operator } from "@/lib/context";
import { invoiceStatusLabel, storeBillingLabel } from "@/lib/billing";
import { CASE_STATUS_LABEL } from "@/lib/console-labels";
import { ISSUE_STATUS_LABEL } from "@/lib/governance";
import { angka, menunggu, rupiah, tanggal, tanggalSaja } from "@/lib/format";
import { consoleDashboard, consoleNavigation, issuePageIdentity, type PlatformCapability } from "@bukalaris/db";
import { CircleAlertIcon, CircleCheckIcon, CreditCardIcon, PlusIcon, StoreIcon } from "lucide-react";
import { cn } from "cn";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccessDenied } from "./access-denied";

// A layout's title template applies to child segments only, so the dashboard (same segment as the layout) names itself in full.
export const metadata = { title: { absolute: "Ringkasan — Bukalaris Owner" } };

// Legacy platform-held money sources (D-27) whose live figures live on their own pages, never rendered here as 0 (UX-22 SA-14).
const PLANNED: { capability: PlatformCapability; title: string; href: string }[] = [
  { capability: "finance.read", title: "Saldo penjual dan kewajiban", href: "/admin/money" },
  { capability: "payouts.process", title: "Antrean pencairan dan refund", href: "/admin/payouts" },
];

/** Two panels to a row, equally high; one that is left alone takes the row. */
const PAIR = "grid gap-6 lg:grid-cols-2 lg:*:last:odd:col-span-2";

/** A source that failed to load: an alert-coloured sentence, never a number (zero and "unavailable" must never look alike). */
const UNREAD = "Gagal dibaca. Ini bukan berarti 0.";
const Failed = () => (
  <p className="flex items-start gap-1.5 text-sm font-medium text-destructive">
    <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
    <span>{UNREAD}</span>
  </p>
);
const seeAll = buttonVariants({ variant: "link", size: "sm", className: "h-6 px-0" });

export default async function AdminDashboardPage({ searchParams }: PageProps<"/admin">) {
  const g = await consoleGate("/admin");
  if (!g.ok) return <AccessDenied capability={g.capability} open={consoleNavigation((await operator()).caps).flatMap((group) => group.items)} />;
  const d = await allowed(consoleDashboard(g.op, { days: (await searchParams).days === "30" ? 30 : 7 }));
  if (d === undefined) return <AccessDenied capability="dashboard.read" />;
  const asOf = d.asOf;
  const planned = PLANNED.filter((p) => d.caps.includes(p.capability));
  const age = (d: Date | null) => d && <time dateTime={d.toISOString()}>{menunggu(d, asOf)}</time>;
  /** The queues that hold something, or could not be read; an empty one and one this operator may not see are left out. */
  const tile = <T,>(card: { state: "hidden" } | { state: "error" } | { state: "ok"; data: T }, look: Omit<ActionTile, "count" | "error" | "note">, read: (data: T) => { count: number; note?: ReactNode }): ActionTile[] => {
    if (card.state === "hidden") return [];
    if (card.state === "error") return [{ ...look, error: UNREAD }];
    const tile = read(card.data);
    return tile.count > 0 ? [{ ...look, ...tile }] : [];
  };
  /** A queue whose list has one tab per status: one tile per tab, so its number is the number of rows it opens. */
  const perStatus = (card: typeof d.cases | typeof d.issues, look: { key: string; noun: string; action: string; href: string }, names: Record<string, string>) =>
    card.state !== "ok" ? tile(card, { ...look, label: look.noun, testId: `card-${look.key}` }, () => ({ count: 0 })) : card.data.statuses.map((x): ActionTile => ({ key: `${look.key}-${x.status}`, label: `${look.noun} ${(names[x.status] ?? x.status).toLowerCase()}`, action: look.action, href: `${look.href}?status=${x.status}`, testId: `card-${look.key}-${x.status}`, count: x.count, note: age(x.oldest) }));
  const tiles = [
    ...tile(d.approvals, { key: "approvals", label: "Persetujuan", action: "Putuskan", href: "/admin/approvals", testId: "card-approvals" }, (x) => ({ count: x.pending, note: age(x.oldest) })),
    ...tile(d.ready, { key: "ready", label: "Siap dijalankan", action: "Jalankan", href: "/admin/approvals?tab=ready", testId: "card-ready" }, (x) => ({ count: x.count, note: age(x.oldest) })),
    ...perStatus(d.cases, { key: "cases", noun: "Kasus", action: "Tangani", href: "/admin/cases" }, CASE_STATUS_LABEL),
    ...tile(d.risk, { key: "risk", label: "Risiko toko", action: "Tinjau", href: "/admin/risk", testId: "card-risk" }, (x) => ({ count: x.flags, note: age(x.oldest) })),
    ...tile(d.unready, { key: "unready", label: "Belum siap jualan", action: "Bantu", href: "/admin/stores?group=unready", testId: "card-unready" }, (x) => ({ count: x.count })),
    ...tile(d.jobs, { key: "jobs", label: "Job gagal", action: "Perbaiki", href: "/admin/ops", testId: "card-jobs" }, (x) => ({ count: x.dead + x.unknown, note: age(x.oldestFailedAt) })),
    ...perStatus(d.issues, { key: "issues", noun: "Laporan", action: "Baca", href: "/admin/issues" }, ISSUE_STATUS_LABEL),
  ];
  const queues = [d.approvals, d.ready, d.cases, d.risk, d.unready, d.jobs, d.issues].some((c) => c.state !== "hidden");
  const reports = (d.issues.state === "ok" && d.issues.data.pages.length > 0) || (d.risk.state === "ok" && d.risk.data.top.length > 0);
  const platform = d.stores.state !== "hidden" || d.subscriptions.state !== "hidden";

  return (
    <section className="grid gap-6">
      <HomeBand
        title="Ringkasan"
        note={<>Data per <time dateTime={d.asOf.toISOString()}>{tanggal(d.asOf)}</time></>}
        shortcuts={[
          ...(d.caps.includes("tenants.manage") ? [{ href: "/admin/stores/new", label: "Buat toko", icon: <PlusIcon /> }] : []),
          ...(d.stores.state !== "hidden" ? [{ href: "/admin/stores", label: "Toko", icon: <StoreIcon /> }] : []),
          ...(d.revenue.state !== "hidden" ? [{ href: "/admin/billing", label: "Langganan", icon: <CreditCardIcon /> }] : []),
        ]}
      />

      {tiles.length > 0 ? <ActionTiles items={tiles} /> : queues && (
        <p className="flex items-center gap-2 text-sm font-medium" data-testid="queues-done"><CircleCheckIcon className="size-4 text-success" aria-hidden />Beres. Tidak ada yang menunggu.</p>
      )}

      {d.stores.state === "ok" && d.stores.data.total > 0 && (
        <StageRibbon
          id="journey-heading"
          title="Perjalanan toko"
          data-testid="stores-billing"
          action={d.subscriptions.state !== "hidden" && <Link href="/admin/billing?tab=toko" className={seeAll}>Semua langganan</Link>}
          stages={[
            ...([["trial", d.stores.data.billing.trial, "new"], ["active", d.stores.data.billing.active, "done"], ["past_due", d.stores.data.billing.pastDue, "confirm"], ["suspended", d.stores.data.billing.suspended, "stop"]] as const)
              .map(([key, n, hue]) => ({ key, label: storeBillingLabel[key], value: angka(n), quiet: n === 0, hue, href: `/admin/stores?billing=${key}` })),
            ...(d.stores.data.billing.none > 0 ? [{ key: "none", label: "Tanpa langganan", value: angka(d.stores.data.billing.none), hue: "hold" as const }] : []),
          ]}
        />
      )}

      {reports && <div className={PAIR}>
      {d.issues.state === "ok" && d.issues.data.pages.length > 0 && (
        // Page names, not ARCH-5 screen codes: the code stays in the link target and on the queue page.
        <ConsoleSection id="issues-heading" title="Halaman yang dilaporkan">
          <ul className="-mx-2 grid text-sm">
            {d.issues.data.pages.map((r) => {
              const title = issuePageIdentity(r.pageId).title;
              return (
                <li key={r.pageId}>
                  <Link className="flex min-h-10 items-center justify-between gap-3 rounded-lg px-2 py-1.5 font-medium transition-colors hover:bg-muted" href={`/admin/issues?pageId=${r.pageId}`}>
                    <span className="min-w-0">{title === "Tidak terpetakan" ? `Halaman tidak terpetakan (${r.pageId})` : title}</span>
                    <span className="shrink-0 font-normal tabular-nums text-muted-foreground">{r.open} terbuka</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </ConsoleSection>
      )}

      {d.risk.state === "ok" && d.risk.data.top.length > 0 && (
        // Rule names and store counts: the stores themselves are on the queue page (SA-14).
        <ConsoleSection id="risk-heading" title="Risiko terbanyak">
          <ul className="-mx-2 grid text-sm">
            {d.risk.data.top.map((r) => (
              <li key={r.key} className="relative flex min-h-10 items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted">
                <Link href={`/admin/risk?q=${encodeURIComponent(r.rule)}`} className="after:absolute after:inset-0 after:rounded-lg">{r.rule}</Link>
                <span className="tabular-nums text-muted-foreground">{r.stores} toko</span>
              </li>
            ))}
          </ul>
        </ConsoleSection>
      )}

      </div>}

      {d.orders.state !== "hidden" && <OrdersSection card={d.orders} now={asOf} />}

      {d.subscriptions.state !== "hidden" && <SubscriptionsSection d={d} />}

      {(d.stores.state !== "hidden" || d.invoices.state !== "hidden") && (
        <div className={cn(PAIR, "items-start")}>
          {d.stores.state !== "hidden" && (
            <ConsoleSection id="stores-heading" title="Toko" data-testid="card-stores" action={<Link href="/admin/stores" className={seeAll}>Semua toko</Link>}>
              {d.stores.state === "error" ? <Failed /> : (
                <MoneyRows
                  data-testid="stores-status"
                  rows={[
                    { key: "active", label: "Aktif", value: angka(d.stores.data.active), href: "/admin/stores?status=active" },
                    { key: "suspended", label: "Ditangguhkan", value: angka(d.stores.data.suspended), href: "/admin/stores?status=suspended" },
                    { key: "total", label: "Jumlah", value: angka(d.stores.data.total), href: "/admin/stores" },
                  ]}
                />
              )}
              {d.newStores.state === "error" ? <Failed /> : d.newStores.state === "ok" && (
                <div className="grid gap-1" data-testid="card-new-stores">
                  <MoneyRows rows={[
                    { key: "new", label: <span className="font-medium">Baru, 30 hari</span>, value: angka(d.newStores.data.count), href: "/admin/stores?group=new" },
                    ...d.newStores.data.latest.map((x) => ({ key: String(x.id), part: true, label: x.name, href: `/admin/stores/${x.id}`, value: <time dateTime={x.createdAt.toISOString()}>{tanggalSaja(x.createdAt)}</time> })),
                  ]} />
                </div>
              )}
            </ConsoleSection>
          )}
          {d.invoices.state !== "hidden" && (
            <ConsoleSection id="invoices-heading" title="Tagihan terbaru" data-testid="card-invoices" empty={d.invoices.state === "ok" && d.invoices.data.length === 0 && "Belum ada tagihan."} action={<Link href="/admin/billing" className={seeAll}>Semua tagihan</Link>}>
              {d.invoices.state === "error" ? <Failed /> : (
                <MoneyRows rows={d.invoices.data.map((i) => ({ key: i.id, label: i.storeName, href: `/admin/billing/invoices/${i.id}`, count: i.kind === "comp" ? "Masa gratis" : invoiceStatusLabel[i.status], value: rupiah(i.totalIdr) }))} />
              )}
            </ConsoleSection>
          )}
        </div>
      )}

      {planned.length > 0 && (
        // Quiet pointer to legacy finance pages whose live figures are read on those pages rather than rendered here as 0 (SA-14).
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>Uang yang masih dipegang Bukalaris:</span>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {planned.map((p) => (
              <li key={p.title} data-testid={`card-planned-${p.capability.replace(/\./g, "-")}`}>
                <Link href={p.href} className="inline-flex min-h-6 items-center text-foreground underline underline-offset-4">{p.title}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!platform && !queues && planned.length === 0 && (
        <EmptyState title="Belum ada yang bisa ditampilkan" />
      )}
    </section>
  );
}

type Dashboard = Awaited<ReturnType<typeof consoleDashboard>>;
type OrdersCard = Exclude<Dashboard["orders"], { state: "hidden" }>;
/** C23: what all stores sold together. The value is the sellers' money, so it says so right where it stands. */
function OrdersSection({ card, now }: { card: OrdersCard; now: Date }) {
  if (card.state === "error") return <ConsoleSection id="orders-heading" title="Pesanan semua toko" data-testid="card-orders"><Failed /></ConsoleSection>;
  const o = card.data;
  const sellers = `/admin/stores?group=selling&sort=orders${o.days === 7 ? "&days=7" : ""}`;
  const figure = (key: "orders" | "valueIdr" | "delivered" | "cancelled" | "returned", label: string, more: { testId?: string; down?: boolean } = {}) => ({
    key, label, unit: key === "valueIdr" ? "rupiah" as const : "angka" as const, total: o[key], previous: o.previous[key], values: o.daily.map((x) => x[key]), before: o.before.map((x) => x[key]), ...more,
  });
  // Nothing sold in both periods: the figures say it, a flat chart would only take the room.
  const quiet = [o, o.previous].every((x) => x.orders + x.delivered + x.cancelled + x.returned === 0);
  return (
    <ConsoleSection
      id="orders-heading"
      title="Pesanan semua toko"
      data-testid="card-orders"
      action={<><FilterTabs label="Rentang pesanan" current={String(o.days)} items={[{ value: "7", label: "7 hari", href: "/admin" }, { value: "30", label: "30 hari", href: "/admin?days=30" }]} />{!quiet && <ShowNumbers />}</>}
    >
      <div className={quiet ? undefined : "grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10"}>
        {!quiet && <TrendChart
          now={now}
          series={{
            granularity: "day", keys: o.daily.map((x) => x.day), previousDay: o.before[0]?.day,
            series: [
              figure("orders", "Pesanan", { testId: "orders-count" }), figure("valueIdr", "Nilai pesanan"), figure("delivered", "Terkirim"),
              figure("cancelled", "Batal", { down: true }), figure("returned", "Retur", { down: true }),
            ],
          }}
        />}
        <div className={quiet ? "grid min-w-0 items-start gap-x-10 gap-y-4 lg:grid-cols-2" : "grid min-w-0 content-start gap-4"}>
          <Total label="Nilai pesanan: uang penjual, bukan pendapatan Bukalaris" value={rupiah(o.valueIdr)} href={sellers} data-testid="orders-value" />
          <MoneyRows
            data-testid="orders-top"
            rows={[
              { key: "stores", label: <span className="font-medium">Toko dengan pesanan</span>, value: angka(o.sellingStores), href: sellers },
              ...o.top.map((t) => ({ key: String(t.storeId), part: true, label: t.name, href: `/admin/stores/${t.storeId}`, count: angka(t.orders), value: rupiah(t.valueIdr) })),
              { key: "cod", label: "Dibayar di tempat (COD)", value: o.orders ? `${angka(Math.round((o.cod / o.orders) * 100))}%` : "–" },
            ]}
          />
        </div>
      </div>
    </ConsoleSection>
  );
}

/** Everything about the subscriptions in one panel: what comes in and what is still open; the states of the stores stand on the ribbon. Free periods are never money. */
function SubscriptionsSection({ d }: { d: Dashboard }) {
  const bills = (n: number) => `${angka(n)} tagihan`;
  const stores = d.caps.includes("tenants.read");
  const month = d.revenue.state === "ok" ? d.revenue.data : null;
  return (
    <ConsoleSection id="subscriptions-heading" title="Langganan" data-testid="card-subscriptions" action={<Link href="/admin/billing" className={seeAll}>Semua tagihan</Link>}>
      {d.subscriptions.state !== "ok" ? <Failed /> : (
        <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
          <div className="grid min-w-0 content-start gap-6">
            <Total label="Per bulan dari toko yang membayar (DPP)" value={rupiah(d.subscriptions.data.recurringIdr)} />
            {d.subscriptions.data.months.some((m) => m.paidIdr > 0) && <TrendChart now={d.asOf} series={{ granularity: "month", keys: d.subscriptions.data.months.map((m) => m.month), series: [{ key: "paid", label: "Dibayar, 6 bulan (DPP)", unit: "rupiah", total: d.subscriptions.data.months.reduce((n, m) => n + m.paidIdr, 0), values: d.subscriptions.data.months.map((m) => m.paidIdr) }] }} />}
            <MoneyRows
              rows={[
                { key: "paying", label: "Toko membayar", value: angka(d.subscriptions.data.paying), ...(stores && { href: "/admin/stores?group=paying" }) },
                { key: "comped", label: "Toko masa gratis", value: angka(d.subscriptions.data.comped), ...(stores && { href: "/admin/stores?group=comp" }) },
                { key: "ending", label: "Habis dalam 7 hari", value: angka(d.subscriptions.data.endingSoon), ...(stores && { href: "/admin/stores?group=ending&sort=ends" }) },
                { key: "converted", label: "Membayar setelah masa coba", value: d.subscriptions.data.trialEnded ? `${angka(d.subscriptions.data.trialPaid)} dari ${angka(d.subscriptions.data.trialEnded)}` : "–" },
              ]}
            />
          </div>
          <div className="grid min-w-0 content-start gap-6">
            <MoneyRows
              rows={[
                { key: "pending", label: "Belum dibayar", count: bills(d.subscriptions.data.pending.count), value: rupiah(d.subscriptions.data.pending.totalIdr), href: "/admin/billing?status=pending", testId: "invoices-pending" },
                ...(month ? [
                  { key: "month-paid", label: "Dibayar bulan ini (DPP)", count: bills(month.paid.count), value: rupiah(month.paid.dppIdr) },
                  { key: "month-billed", label: "Ditagih bulan ini (DPP)", count: bills(month.invoiced.count), value: rupiah(month.invoiced.dppIdr) },
                  ...(month.ppn ? [{ key: "ppn-paid", label: "PPN dibayar bulan ini", value: rupiah(month.ppn.paidIdr) }, { key: "ppn-billed", label: "PPN ditagih bulan ini", value: rupiah(month.ppn.invoicedIdr) }] : []),
                ] : []),
                { key: "received", label: "Diterima sejak awal (DPP)", count: bills(d.subscriptions.data.received.count), value: rupiah(d.subscriptions.data.received.dppIdr), testId: "invoices-received" },
              ]}
            />
            {d.revenue.state === "error" && <Failed />}
          </div>
        </div>
      )}
    </ConsoleSection>
  );
}
