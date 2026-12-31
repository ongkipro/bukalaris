import { duration } from "@/components/charts/geometry.mts";
import { OrderStatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Thumb } from "@/components/thumb";
import { buttonVariants } from "@/components/ui/button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { angka, rupiah } from "@/lib/format";
import { coverSrc, coverThumb } from "@/lib/media-thumb";
import { paymentShortLabel, type Hue } from "@/lib/status";
import { allowedActions, FLOW_STAGES, type FlowOrder, type FlowStage, type OrderStatus, type SellerWork } from "@bukalaris/db";
import { cn } from "cn";
import { CircleCheckIcon, MessageCircleIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cityOf } from "../orders/status";
import { homeOrderAction } from "./actions";
import { FlowBoard, type BoardStage } from "./flow-board";

const STAGE: Record<FlowStage, { label: string; hue: Hue; href: string }> = {
  confirm: { label: "Konfirmasi", hue: "confirm", href: "/seller/orders?tab=konfirmasi" },
  process: { label: "Proses", hue: "new", href: "/seller/orders?status=placed" },
  ship: { label: "Kirim", hue: "process", href: "/seller/orders?status=processing" },
  road: { label: "Di jalan", hue: "ship", href: "/seller/orders?status=shipped" },
  done: { label: "Selesai", hue: "done", href: "/seller/orders?status=completed" },
};
const TRANSFERS = "/seller/orders?tab=belum-bayar&bukti=1";
const UNPAID_TRANSFERS = "/seller/orders?status=awaiting_payment&payment=bank_transfer";
/** Two words under a photo; the opened order has the full status. */
const STATE: Partial<Record<OrderStatus, string>> = { awaiting_confirmation: "Cek COD", on_hold: "Ditahan", awaiting_payment: "Transfer", placed: "Baru", processing: "Siap kirim", shipped: "Di jalan", completed: "Sampai" };
/** Work that is not a step of an order, each number the length of the list it opens (D-55). */
const OTHER: readonly { key: "shipProblems" | "refundsOpen" | "returnsOpen" | "parcelsReturning" | "parcelsStuck" | "lowStock" | "reviewsWaiting" | "abandonedCarts"; label: string; href: string; /** Minutes the oldest one waits. */ oldest?: "returningOldestMin" | "stuckOldestMin" }[] = [
  { key: "shipProblems", label: "Paket bermasalah", href: "/seller/orders/ship?state=problem" },
  { key: "parcelsReturning", label: "Balik ke toko", href: "/seller/orders/ship?state=returning", oldest: "returningOldestMin" },
  { key: "parcelsStuck", label: "Tidak bergerak", href: "/seller/orders/ship?state=stuck", oldest: "stuckOldestMin" },
  { key: "refundsOpen", label: "Perlu refund", href: "/seller/orders/returns?tab=refund" },
  { key: "returnsOpen", label: "Retur perlu dicek", href: "/seller/orders/returns?tab=dicek" },
  { key: "lowStock", label: "Stok habis", href: "/seller/inventory?tab=habis&status=active" },
  { key: "reviewsWaiting", label: "Ulasan menunggu", href: "/seller/customers/reviews?status=waiting" },
  { key: "abandonedCarts", label: "Keranjang ditinggal", href: "/seller/customers/carts?tab=belum" },
];
const EXITS: readonly { status: OrderStatus; label: string }[] = [{ status: "cancelled", label: "Dibatalkan" }, { status: "returned", label: "Dikembalikan" }];
/** One unit is enough under a photo. */
const age = (min: number) => (min < 60 ? `${min} mnt` : min < 1440 ? `${Math.floor(min / 60)} jam` : `${angka(Math.floor(min / 1440))} hari`);
const who = (o: FlowOrder) => o.buyerFirstName ?? "Pembeli";

type Props = { flow: Record<FlowStage, FlowOrder[]>; counts: Record<OrderStatus, number>; work: SellerWork; chats: ReadonlyMap<number, string>; fulfil: boolean; /** The period of the page, to come back to it. */ query: string };

/** What waits for the seller, whatever the period: an old unanswered order never hides behind "today" (D-55). */
export function OrderFlow({ flow, counts, work, chats, fulfil, query }: Props) {
  const count: Record<FlowStage, number> = { confirm: work.confirmCod + work.onHold + work.transferToCheck, process: work.toProcess, ship: work.toShip, road: counts.shipped, done: counts.completed };
  // Transfers to check have a list of their own: with both kinds waiting the stage names two lists, each with the number of rows it opens.
  const toConfirm = [{ count: work.confirmCod + work.onHold, label: "perlu konfirmasi", href: STAGE.confirm.href }, { count: work.transferToCheck, label: "transfer perlu dicek", href: TRANSFERS }].filter((l) => l.count > 0);
  const listsOf = (s: FlowStage) => (s === "confirm" && toConfirm.length > 0 ? toConfirm.map((l) => (toConfirm.length === 1 ? { ...l, label: "pesanan di daftar" } : l)) : [{ count: count[s], label: "pesanan di daftar", href: STAGE[s].href }]);
  const stages: BoardStage[] = FLOW_STAGES.map((key) => ({
    key, ...STAGE[key], href: listsOf(key)[0]!.href, count: count[key], lists: listsOf(key),
    orders: flow[key].map((o) => ({
      id: o.id, name: who(o), state: STATE[o.status] ?? "", age: age(o.minutes), amount: rupiah(o.billIdr), seed: o.items[0]?.productId ?? o.id,
      src: o.items[0] ? coverThumb(o.items[0].productId, o.items[0].cover ?? undefined) : null,
      panel: <OpenOrder order={o} chat={chats.get(o.id)} fulfil={fulfil} query={query} />,
    })),
  }));
  const waiting = FLOW_STAGES.slice(0, 3).find((s) => count[s] > 0);
  const any = Object.values(counts).some((n) => n > 0);
  const done = any ? <p data-testid="work-done" className="flex items-center gap-2 font-medium"><CircleCheckIcon aria-hidden className="size-4 shrink-0 text-success" />Beres. Tidak ada yang menunggu.</p> : <p data-testid="work-done" className="font-medium">Pesanan pertamamu muncul di sini.</p>;
  const empty: Record<FlowStage, ReactNode> = {
    confirm: waiting ? <p className="font-medium">Tidak ada yang perlu dikonfirmasi.</p> : done,
    process: <p className="font-medium">Tidak ada yang perlu diproses.</p>,
    ship: <p className="font-medium">Tidak ada paket yang perlu dikirim.</p>,
    road: <p className="font-medium">Tidak ada paket di jalan.</p>,
    done: <p className="font-medium">Belum ada pesanan yang selesai.</p>,
  };
  const other = OTHER.filter((q) => work[q.key] > 0);
  // Nothing to do here but wait. The list of unpaid transfers holds the ones with a proof too, so the number opens it only when there are none.
  const quiet: CountRow[] = [
    ...(work.transferWaiting > 0 ? [{ key: "transferWaiting", label: "Menunggu transfer", n: work.transferWaiting, ...(work.transferToCheck === 0 && { href: UNPAID_TRANSFERS }) }] : []),
    ...EXITS.filter((e) => counts[e.status] > 0).map((e) => ({ key: e.status, label: e.label, n: counts[e.status], href: `/seller/orders?status=${e.status}` })),
  ];
  return (
    <section aria-labelledby="flow-heading" data-panel className="overflow-hidden rounded-xl bg-card">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 pt-4 pb-3 lg:px-5">
        <h2 id="flow-heading" className="scroll-mt-24 text-base font-semibold">Alur pesanan</h2>
        {work.oldestWaitingMin !== null && <Link href={`/seller/orders?status=${work.oldestWaitingStatus}&sort=oldest`} className="inline-flex min-h-6 items-center text-sm text-muted-foreground tabular-nums underline-offset-4 hover:text-foreground hover:underline max-sm:min-h-11" data-testid="oldest-waiting">Terlama menunggu {duration(work.oldestWaitingMin)}</Link>}
      </div>
      <FlowBoard stages={stages} start={waiting ?? "confirm"} empty={empty} />
      {(other.length > 0 || quiet.length > 0) && (
        <div className="flex flex-wrap justify-between gap-x-8 px-3 py-2 text-sm lg:px-5">
          {other.length > 0 && <Counts label="Perlu dicek" rows={other.map(({ oldest, ...q }) => ({ ...q, n: work[q.key], oldestMin: oldest && work[oldest] }))} strong />}
          {quiet.length > 0 && <Counts label="Lainnya" rows={quiet} />}
        </div>
      )}
    </section>
  );
}

type CountRow = { key: string; label: string; n: number; /** Left out when no list holds exactly these. */ href?: string; oldestMin?: number | null | undefined };
const Counts = ({ label, rows, strong = false }: { label: string; rows: readonly CountRow[]; strong?: boolean }) => (
  <ul aria-label={label} className="flex flex-wrap gap-x-5">
    {rows.map((r) => {
      const look = cn("inline-flex min-h-9 items-center gap-1.5 max-sm:min-h-11", !strong && "text-muted-foreground");
      const text = <>{r.label} <span className={cn("font-semibold tabular-nums", strong && "text-warning")}>{angka(r.n)}</span>{typeof r.oldestMin === "number" && <span className="text-xs text-muted-foreground tabular-nums">terlama {age(r.oldestMin)}</span>}</>;
      return <li key={r.key} data-testid={`count-${r.key}`}>{r.href ? <Link href={r.href} className={cn(look, "underline-offset-4 hover:underline")}>{text}</Link> : <span className={look}>{text}</span>}</li>;
    })}
  </ul>
);

/** One order of the flow: what was bought, by whom, for how much, and the one next step. */
function OpenOrder({ order: o, chat, fulfil, query }: { order: FlowOrder; chat: string | undefined; fulfil: boolean; query: string }) {
  const titles = o.items.map((i) => i.title).join(", ");
  return (
    <article aria-label={`Pesanan #${o.id}`} data-testid="flow-order" className="grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-4 sm:grid-cols-[auto_minmax(0,1fr)] xl:grid-cols-[auto_minmax(0,1fr)_13rem]">
      <div className="flex gap-2">
        {o.items.map((i) => <Thumb key={i.productId} seed={i.productId} src={coverSrc(i.productId, i.cover, 480)} className="aspect-square h-auto w-22 min-w-0 shrink rounded-lg sm:w-28 xl:w-40" />)}
      </div>
      <div className="grid min-w-0 content-start justify-items-start gap-1.5">
        <OrderStatusBadge status={o.status} className="bg-card!" />
        <h3 className="text-xl font-semibold tracking-tight text-balance [overflow-wrap:anywhere]"><Link href={`/seller/orders/${o.id}`} className="underline-offset-4 hover:underline">{who(o)}{o.area && `, ${cityOf(o.area)}`}</Link></h3>
        <p className="line-clamp-2 text-sm">{titles || "Pesanan"}{o.more > 0 && `, dan ${angka(o.more)} produk lain`}</p>
        <p className="text-sm text-(--hue-ink) tabular-nums">#{o.id} · {duration(o.minutes)}</p>
      </div>
      <div className="grid content-between gap-4 sm:max-xl:col-span-2 sm:max-xl:grid-cols-2 sm:max-xl:items-center">
        <p className="flex items-baseline gap-x-2 xl:grid"><span className="text-2xl font-semibold tracking-tight tabular-nums"><span className="sr-only">Tagihan </span>{rupiah(o.billIdr)}</span> <span className="text-sm">{paymentShortLabel[o.method]}</span></p>
        <div className="grid gap-2 max-xl:grid-cols-2 max-[22rem]:grid-cols-1">
          <Step order={o} fulfil={fulfil} query={query} />
          {chat && <a href={chat} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "lg", className: "max-lg:h-11" })}><MessageCircleIcon data-icon="inline-start" aria-hidden />Chat pembeli<span className="sr-only"> pesanan #{o.id} di WhatsApp</span></a>}
        </div>
      </div>
    </article>
  );
}

/** Confirming and starting to process need nothing else, so they happen here; the rest opens the order at its actions. */
function Step({ order: { id, status, hasPhysical }, fulfil, query }: { order: FlowOrder; fulfil: boolean; query: string }) {
  const sr = <span className="sr-only"> pesanan #{id}</span>;
  const step = !fulfil ? undefined : status === "awaiting_confirmation" ? "confirm" : allowedActions(status, hasPhysical).includes("process") ? "process" : undefined;
  if (step)
    return (
      <form action={homeOrderAction.bind(null, id, step, query)} className="grid">
        <CsrfField />
        <SubmitButton size="lg" pendingText="Menyimpan…" className="max-lg:h-11">{step === "confirm" ? "Konfirmasi" : "Proses"}{sr}</SubmitButton>
      </form>
    );
  const label = fulfil ? { processing: "Kirim", on_hold: "Tinjau", awaiting_payment: "Cek transfer" }[status as string] : undefined;
  return <Link href={`/seller/orders/${id}${label ? "#actions" : ""}`} className={buttonVariants({ variant: label ? "default" : "outline", size: "lg", className: "max-lg:h-11" })}>{label ?? (status === "shipped" ? "Lacak" : "Lihat")}{sr}</Link>;
}
