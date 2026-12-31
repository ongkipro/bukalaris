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
import { storeBillingLabel } from "@/lib/billing";
import { CASE_STATUS_LABEL } from "@/lib/console-labels";
import { ISSUE_STATUS_LABEL } from "@/lib/governance";
import { angka, menunggu, rupiah, tanggal, tanggalSaja } from "@/lib/format";
import { inlineLinkClass } from "@/lib/ui";
import { consoleDashboard, consoleNavigation, gatewayEnabled, supportContact, transferAccount, type PlatformCapability } from "@bukalaris/db";
import { CircleCheckIcon, CreditCardIcon, PlusIcon, StoreIcon, TriangleAlertIcon } from "lucide-react";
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


/** A source that failed to load: an alert-coloured sentence, never a number (zero and "unavailable" must never look alike). */
const UNREAD = "Gagal dibaca. Ini bukan berarti 0.";
const Failed = () => <EmptyState kind="failed" />;
const seeAll = buttonVariants({ variant: "link", size: "sm", className: "h-6 px-0 max-sm:min-h-11" });

export default async function AdminDashboardPage({ searchParams }: PageProps<"/admin">) {
  const g = await consoleGate("/admin");
  if (!g.ok) return <AccessDenied capability={g.capability} open={consoleNavigation((await operator()).caps, { gateway: gatewayEnabled() }).flatMap((group) => group.items)} />;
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
  // G-01: what a seller needs to pay a subscription by transfer. While one is empty, the payment page of every store ends in a dead end.
  const support = supportContact();
  const reads = d.caps.includes("billing.read");
  const noAccount = reads && !gatewayEnabled() && !(await transferAccount(g.op.exec));
  const missing = [
    ...(noAccount ? [<>Rekening tujuan langganan belum diisi, jadi penjual belum bisa membayar. <Link href="/admin/billing?tab=paket#rekening" className={inlineLinkClass}>Isi rekening</Link></>] : []),
    ...(reads && !support.whatsapp && !support.email ? ["Kontak bantuan (WhatsApp atau email) belum dipasang di server, jadi penjual belum bisa menghubungi tim."] : []),
  ];
  const scheduler = d.jobs.state === "ok" ? d.jobs.data.scheduler : null;
  const warnings = [
    ...(scheduler && scheduler.state !== "ok" ? [<>{scheduler.lastTickAt ? <>Pekerja sistem berhenti atau terlambat, terakhir jalan <time dateTime={scheduler.lastTickAt.toISOString()}>{tanggal(scheduler.lastTickAt)}</time>.</> : "Pekerja sistem belum pernah jalan."} Email, pengiriman, dan tagihan bisa tertahan. <Link href="/admin/ops" className={inlineLinkClass}>Periksa sistem</Link></>] : []),
    ...(d.terms.state === "ok" && d.terms.data.draft ? [<>Syarat penjual masih draf, jadi pengiriman asli belum bisa dibuka. <Link href="/admin/settings#terms" className={inlineLinkClass}>Tinjau syarat</Link></>] : []),
    ...(d.dunning.state === "ok" && d.dunning.data.forgotten ? [<>Email tagihan otomatis masih mati, jadi penjual tidak dikabari sebelum Seller Admin terkunci. <Link href="/admin/billing?tab=paket&panel=cron#kontrol" className={inlineLinkClass}>Nyalakan</Link></>] : []),
  ];
  const tiles = [
    ...tile(d.claims, { key: "claims", label: "Transfer perlu dicek", action: "Cek", href: "/admin/billing?status=claimed", testId: "card-claims" }, (x) => ({ count: x.count, note: age(x.oldest) })),
    ...tile(d.fakturs, { key: "fakturs", label: "Faktur mendesak", action: "Buat", href: "/admin/billing/faktur?view=due", testId: "card-fakturs" }, (x) => ({ count: x.count, note: x.late > 0 ? `${angka(x.late)} lewat batas` : "Batasnya 7 hari lagi atau kurang" })),
    ...(noAccount ? [{ key: "payment-details", label: "Data pembayaran kurang", action: "Lengkapi", href: "/admin/billing?tab=paket#rekening", testId: "card-payment-details", count: 1 }] : []),
    ...tile(d.approvals, { key: "approvals", label: "Persetujuan", action: "Putuskan", href: "/admin/approvals", testId: "card-approvals" }, (x) => ({ count: x.pending, note: age(x.oldest) })),
    ...tile(d.ready, { key: "ready", label: "Siap dijalankan", action: "Jalankan", href: "/admin/approvals?tab=ready", testId: "card-ready" }, (x) => ({ count: x.count, note: age(x.oldest) })),
    ...perStatus(d.cases, { key: "cases", noun: "Kasus", action: "Tangani", href: "/admin/cases" }, CASE_STATUS_LABEL),
    ...tile(d.risk, { key: "risk", label: "Risiko toko", action: "Tinjau", href: "/admin/risk", testId: "card-risk" }, (x) => ({ count: x.flags, note: age(x.oldest) })),
    ...tile(d.unready, { key: "unready", label: "Belum siap jualan", action: "Bantu", href: "/admin/stores?group=unready", testId: "card-unready" }, (x) => ({ count: x.count })),
    ...tile(d.jobs, { key: "jobs", label: "Job gagal", action: "Perbaiki", href: "/admin/ops", testId: "card-jobs" }, (x) => ({ count: x.dead + x.unknown, note: age(x.oldestFailedAt) })),
    ...tile(d.arrears, { key: "arrears", label: "Toko menunggak komisi", action: "Tinjau", href: "/admin/affiliates/arrears", testId: "card-arrears" }, (x) => ({ count: x.count, note: age(x.oldest) })),
    ...perStatus(d.issues, { key: "issues", noun: "Laporan", action: "Baca", href: "/admin/issues" }, ISSUE_STATUS_LABEL),
  ];
  const queues = [d.claims, d.fakturs, d.approvals, d.ready, d.cases, d.risk, d.unready, d.jobs, d.arrears, d.issues].some((c) => c.state !== "hidden");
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

      {(warnings.length > 0 || missing.length > 0) && (
        <div className="grid gap-1.5 rounded-lg bg-warning-soft px-4 py-3 text-sm">
          {warnings.length > 0 && (
            <ul className="grid gap-1.5" data-testid="home-warnings">
              {warnings.map((text, i) => <li key={i} className="flex items-start gap-2.5"><TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden /><span className="min-w-0">{text}</span></li>)}
            </ul>
          )}
          {missing.length > 0 && (
            <ul id="data-pembayaran" className="grid gap-1.5" data-testid="payment-details-missing">
              {missing.map((text, i) => <li key={i} className="flex items-start gap-2.5"><TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden /><span className="min-w-0">{text}</span></li>)}
            </ul>
          )}
        </div>
      )}

      {tiles.length > 0 ? <ActionTiles items={tiles} /> : queues && warnings.length === 0 && (
        <p className="flex items-center gap-2 text-sm font-medium" data-testid="queues-done"><CircleCheckIcon className="size-4 text-success" aria-hidden />Beres. Tidak ada yang menunggu.</p>
      )}

      {d.stores.state === "ok" && d.stores.data.total > 0 && (
        <StageRibbon
          id="journey-heading"
          title="Perjalanan toko"
          data-testid="stores-billing"
          action={d.subscriptions.state !== "hidden" && <Link href="/admin/billing?tab=toko" className={seeAll}>Semua langganan</Link>}
          stages={[
            ...([["trial", d.stores.data.billing.trial, "new"], ["active", d.stores.data.billing.active, "done"], ["past_due", d.stores.data.billing.pastDue, "confirm"], ["suspended", d.stores.data.billing.suspended, "stop"], ["vip", d.stores.data.billing.vip, "hold"]] as const)
              .map(([key, n, hue]) => ({ key, label: storeBillingLabel[key], value: angka(n), quiet: n === 0, hue, href: `/admin/stores?billing=${key}` })),
            ...(d.stores.data.billing.none > 0 ? [{ key: "none", label: "Tanpa langganan", value: angka(d.stores.data.billing.none), hue: "hold" as const }] : []),
          ]}
        />
      )}

      {d.orders.state !== "hidden" && <OrdersSection card={d.orders} now={asOf} />}

      {d.subscriptions.state !== "hidden" && <SubscriptionsSection d={d} />}

      {d.stores.state !== "hidden" && (
        <ConsoleSection id="stores-heading" title="Toko" data-testid="card-stores" action={<Link href="/admin/stores" className={seeAll}>Semua toko</Link>}>
          <div className="grid items-start gap-x-10 gap-y-4 lg:grid-cols-2">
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
              <div data-testid="card-new-stores">
                <MoneyRows rows={[
                  { key: "new", label: <span className="font-medium">Baru, 30 hari</span>, value: angka(d.newStores.data.count), href: "/admin/stores?group=new" },
                  ...d.newStores.data.latest.map((x) => ({ key: String(x.id), part: true, label: x.name, href: `/admin/stores/${x.id}`, value: <time dateTime={x.createdAt.toISOString()}>{tanggalSaja(x.createdAt)}</time> })),
                ]} />
              </div>
            )}
          </div>
        </ConsoleSection>
      )}

      {planned.length > 0 && (
        // Quiet pointer to legacy finance pages whose live figures are read on those pages rather than rendered here as 0 (SA-14).
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>Uang yang masih dipegang Bukalaris:</span>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {planned.map((p) => (
              <li key={p.title} data-testid={`card-planned-${p.capability.replace(/\./g, "-")}`}>
                <Link href={p.href} className="inline-flex min-h-6 items-center text-foreground underline underline-offset-4 max-sm:min-h-11">{p.title}</Link>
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
          <div className="grid min-w-0 gap-1.5">
            <Total label="Nilai pesanan: uang penjual, bukan pendapatan Bukalaris" value={quiet ? <span className="text-muted-foreground">{rupiah(o.valueIdr)}</span> : rupiah(o.valueIdr)} href={sellers} data-testid="orders-value" />
            {quiet && <p className="text-sm text-muted-foreground">Belum ada pesanan toko aktif dalam {o.days} hari terakhir.</p>}
          </div>
          <MoneyRows
            data-testid="orders-top"
            rows={[
              { key: "stores", label: <span className="font-medium">Toko dengan pesanan</span>, value: o.sellingStores === 0 ? <span className="text-muted-foreground">{angka(o.sellingStores)}</span> : angka(o.sellingStores), href: sellers },
              ...o.top.map((t) => ({ key: String(t.storeId), part: true, label: t.name, href: `/admin/stores/${t.storeId}`, count: angka(t.orders), value: rupiah(t.valueIdr) })),
              ...(o.orders > 0 ? [{ key: "cod", label: "Dibayar di tempat (COD)", value: `${angka(Math.round((o.cod / o.orders) * 100))}%` }] : []),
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
  const mutedZero = (n: number, text: string) => (n === 0 ? <span className="text-muted-foreground">{text}</span> : text);
  const sub = d.subscriptions.state === "ok" ? d.subscriptions.data : null;
  const allZero = sub !== null && sub.recurringIdr === 0 && sub.paying === 0 && sub.comped === 0 && sub.vip === 0 && sub.endingSoon === 0 && sub.trialEnded === 0 && sub.pending.count === 0 && sub.received.count === 0 && (!month || (month.paid.count === 0 && month.invoiced.count === 0));
  return (
    <ConsoleSection id="subscriptions-heading" title="Langganan" data-testid="card-subscriptions" action={<Link href="/admin/billing" className={seeAll}>Semua tagihan</Link>}>
      {!sub ? <Failed /> : (
        <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
          <div className="grid min-w-0 content-start gap-6">
            <Total label="Per bulan dari toko yang membayar, sebelum PPN" value={mutedZero(sub.recurringIdr, rupiah(sub.recurringIdr))} {...(stores && { href: "/admin/stores?group=paying" })} />
            {allZero ? (
              <p className="text-sm text-muted-foreground text-pretty">Belum ada toko yang membayar langganan. Tagihan terbit saat masa coba selesai atau dibuat manual. <Link href="/admin/billing?tab=paket" className={inlineLinkClass}>Atur paket</Link></p>
            ) : (
              <MoneyRows
                rows={[
                  { key: "paying", label: "Toko membayar", value: mutedZero(sub.paying, angka(sub.paying)), ...(stores && { href: "/admin/stores?group=paying" }) },
                  { key: "comped", label: "Toko masa gratis", value: mutedZero(sub.comped, angka(sub.comped)), ...(stores && { href: "/admin/stores?group=comp" }) },
                  { key: "vip", label: "Toko VIP, tanpa tagihan", value: mutedZero(sub.vip, angka(sub.vip)), ...(stores && { href: "/admin/stores?billing=vip" }) },
                  { key: "ending", label: "Habis dalam 7 hari", value: mutedZero(sub.endingSoon, angka(sub.endingSoon)), ...(stores && { href: "/admin/stores?group=ending&sort=ends" }) },
                  { key: "converted", label: "Membayar setelah masa coba", value: sub.trialEnded ? `${angka(sub.trialPaid)} dari ${angka(sub.trialEnded)}` : "–" },
                ]}
              />
            )}
          </div>
          <div className="grid min-w-0 content-start gap-6">
            <MoneyRows
              rows={[
                { key: "pending", label: "Belum dibayar", count: bills(sub.pending.count), value: mutedZero(sub.pending.totalIdr, rupiah(sub.pending.totalIdr)), href: "/admin/billing?status=pending", testId: "invoices-pending" },
                ...(month ? [
                  { key: "month-paid", label: "Dibayar bulan ini, sebelum PPN", count: bills(month.paid.count), value: mutedZero(month.paid.dppIdr, rupiah(month.paid.dppIdr)) },
                  ...(!allZero ? [{ key: "month-billed", label: "Ditagih bulan ini, sebelum PPN", count: bills(month.invoiced.count), value: mutedZero(month.invoiced.dppIdr, rupiah(month.invoiced.dppIdr)) }] : []),
                  ...(month.ppn ? [
                    { key: "ppn-paid", label: "PPN dibayar bulan ini", value: mutedZero(month.ppn.paidIdr, rupiah(month.ppn.paidIdr)) },
                    ...(!allZero ? [{ key: "ppn-billed", label: "PPN ditagih bulan ini", value: mutedZero(month.ppn.invoicedIdr, rupiah(month.ppn.invoicedIdr)) }] : []),
                  ] : []),
                ] : []),
                { key: "received", label: "Diterima sejak awal, sebelum PPN", count: bills(sub.received.count), value: mutedZero(sub.received.dppIdr, rupiah(sub.received.dppIdr)), testId: "invoices-received" },
              ]}
            />
            {d.revenue.state === "error" && <Failed />}
          </div>
        </div>
      )}
    </ConsoleSection>
  );
}
