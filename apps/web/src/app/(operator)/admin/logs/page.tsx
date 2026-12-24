import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { PageHeader } from "@/components/page-header";
import { OlderPager } from "@/components/pager";
import { Streamed } from "@/components/route-loading";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleGate } from "@/lib/console-gate";
import { logCodeLabel } from "@/lib/console-labels";
import { angka, hariLabel, jamDetik } from "@/lib/format";
import { log } from "@/lib/log";
import { DomainError, listSystemLogs, LOG_LEVELS, MODULE_MAP, type LogBar, type OperatorScope } from "@bukalaris/db";
import { BoxIcon, FlagIcon, HashIcon, PlugIcon, RefreshCwIcon, StoreIcon } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import { ZodError } from "zod";
import { AccessDenied } from "../access-denied";
import { fmtTime, LEVEL_LABEL, LevelBadge, providerLabel } from "./shared";

export const metadata = { title: "Log System" };

const RANGES = { "15m": ["15 menit", 15], "1h": ["1 jam", 60], "6h": ["6 jam", 360], "24h": ["24 jam", 1440] } as const;
type RangeKey = keyof typeof RANGES;
const FILTER_KEYS = ["q", "level", "module", "provider", "requestId", "storeId", "range", "from", "to", "cursor"] as const;

type Query = Record<(typeof FILTER_KEYS)[number], string>;
/** The page's query with some of its filters replaced or dropped. */
const search = (q: Query, over: Partial<Record<keyof Query, string | undefined>>) => {
  const p = new URLSearchParams();
  for (const k of FILTER_KEYS) {
    const v = k in over ? over[k] : q[k];
    if (v) p.set(k, v);
  }
  return p.size ? `?${p}` : "";
};
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
/** Explicit from/to freeze the window while paginating; otherwise the window is "now minus range". */
function timeWindow(from: string, to: string, range: RangeKey) {
  if (from && to) return { from, to };
  const now = Date.now();
  return { from: new Date(now - RANGES[range][1] * 60_000).toISOString(), to: new Date(now).toISOString() };
}

export default async function LogsPage({ searchParams }: PageProps<"/admin/logs">) {
  const g = await consoleGate("/admin/logs");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const q = Object.fromEntries(FILTER_KEYS.map((k) => [k, first(sp[k])])) as Query;
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Log System"
        action={
          <Link href={`/admin/logs${search(q, { from: undefined, to: undefined, cursor: undefined })}`} className={buttonVariants({ variant: "outline" })}>
            <RefreshCwIcon data-icon="inline-start" aria-hidden />Segarkan
          </Link>
        }
      />
      <Streamed shape="list">{events(g.op, q)}</Streamed>
    </section>
  );
}

async function events(op: OperatorScope, q: Query) {
  const range: RangeKey = q.range in RANGES ? (q.range as RangeKey) : "1h";
  const { from, to } = timeWindow(q.from, q.to, range);
  const hasFilter = Boolean(q.q || q.level || q.module || q.provider || q.requestId || q.storeId);
  const frozen = Boolean(q.from && q.to);

  type State =
    | { kind: "ok"; data: Awaited<ReturnType<typeof listSystemLogs>> }
    | { kind: "denied" }
    | { kind: "invalid"; message: string }
    | { kind: "unavailable" };
  let state: State;
  try {
    state = { kind: "ok", data: await listSystemLogs(op, { ...q, from, to, limit: 50 }) };
  } catch (err) {
    if (err instanceof DomainError && err.code === "forbidden") state = { kind: "denied" };
    else if (err instanceof DomainError) state = { kind: "invalid", message: err.message };
    else if (err instanceof ZodError) state = { kind: "invalid", message: err.issues[0]?.message ?? "Filter tidak valid." };
    else {
      // A failing source is reported as such, never as "no events" (PR-11, OBS-5).
      await log("error", "log source unavailable", { module: "admin.logs", operation: "listSystemLogs", error_name: err instanceof Error ? err.name : "unknown" });
      state = { kind: "unavailable" };
    }
  }

  const qs = (over: Partial<Record<keyof Query, string | undefined>>) => search(q, over);
  const back = encodeURIComponent(qs({}));

  return (
    <>
      {state.kind === "denied" ? (
        <AccessDenied capability="logs.read" />
      ) : (
        <>
          <div className="grid gap-4">
            <FilterTabs
              label="Rentang waktu"
              current={frozen ? "" : range}
              items={Object.entries(RANGES).map(([value, [label]]) => ({ value, label, href: `/admin/logs${qs({ range: value === "1h" ? undefined : value, from: undefined, to: undefined, cursor: undefined })}` }))}
            />
            <ListToolbar
              action="/admin/logs"
              keep={{ range: q.range, from: q.from, to: q.to }}
              search={{ value: q.q, label: "Cari di rentang waktu ini", placeholder: "Pesan, kode, atau request ID" }}
              filters={[
                { name: "level", label: "Level", icon: <FlagIcon />, value: q.level, options: LOG_LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l], ...(state.kind === "ok" && { count: state.data.levels[l] }) })) },
                { name: "module", label: "Modul", icon: <BoxIcon />, value: q.module, options: [...Object.entries(MODULE_MAP).map(([value, m]) => ({ value, label: m.label })), { value: "unknown", label: "Tidak terpetakan" }] },
                // Set by a link: a store in a row, a request in a report.
                ...(q.storeId ? [{ name: "storeId", label: "Toko", icon: <StoreIcon />, value: q.storeId, options: [{ value: q.storeId, label: (state.kind === "ok" && state.data.items[0]?.storeName) || `ID ${q.storeId}` }] }] : []),
                ...(q.provider ? [{ name: "provider", label: "Penyedia", icon: <PlugIcon />, value: q.provider, options: [{ value: q.provider, label: providerLabel(q.provider) }] }] : []),
                ...(q.requestId ? [{ name: "requestId", label: "Request ID", icon: <HashIcon />, value: q.requestId, options: [{ value: q.requestId, label: q.requestId }] }] : []),
              ]}
            />
          </div>

          {state.kind === "invalid" && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3.5 py-2.5 text-sm text-destructive">{state.message}</p>
          )}
          {state.kind === "unavailable" && (
            <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-destructive">
              <strong className="block font-semibold">Sumber log tidak tersedia.</strong>
              Ini bukan berarti tidak ada kejadian. Segarkan sebentar lagi.
            </p>
          )}
          {state.kind === "ok" && (
            <>
              <div className="grid gap-2">
                <Strip bars={state.data.bars} href={(b) => `/admin/logs${qs({ from: b.from.toISOString(), to: b.to.toISOString(), cursor: undefined })}`} />
                <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground" data-testid="freshness">
                  <span>{fmtTime(state.data.from)} – {fmtTime(state.data.to)}{frozen && <> · <Link href={`/admin/logs${qs({ from: undefined, to: undefined, cursor: undefined })}`} className="inline-flex min-h-6 items-center font-medium text-primary underline-offset-4 hover:underline">Kembali ke {RANGES[range][0]} terakhir</Link></>}</span>
                  <span>{state.data.items[0] ? `Terakhir diamati ${fmtTime(state.data.items[0].time)}` : "Belum ada kejadian teramati"}</span>
                </p>
              </div>
              {state.data.items.length === 0 ? (
                hasFilter ? (
                  <EmptyState filtered title="Tidak ada kejadian yang cocok dengan filter" data-testid="empty" action={<Link href="/admin/logs" className={buttonVariants({ variant: "outline", size: "sm" })}>Hapus filter</Link>}>
                    Coba rentang waktu yang lebih panjang.
                  </EmptyState>
                ) : (
                  <EmptyState title="Tidak ada kejadian di rentang ini" data-testid="empty" />
                )
              ) : (
                <Table stickyHeader cards aria-label="Kejadian log">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Waktu</TableHead>
                      <TableHead className="w-[55%]">Pesan</TableHead>
                      <TableHead>Level</TableHead>
                      <TableHead>Toko</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {state.data.items.map((e, i, all) => {
                      const day = hariLabel(e.time);
                      return (
                        <Fragment key={e.id}>
                          {(i === 0 || day !== hariLabel(all[i - 1]!.time)) && <tr className="max-sm:block"><th scope="rowgroup" colSpan={4} data-day-head className="bg-background px-3 pt-4 pb-1 text-left text-xs font-medium text-muted-foreground max-sm:block">{day}</th></tr>}
                          <TableRow href={`/admin/logs/${e.id}?back=${back}`}>
                            <TableCell place="fact" className="text-muted-foreground tabular-nums"><time dateTime={e.time.toISOString()} title={fmtTime(e.time)}>{jamDetik(e.time)}</time></TableCell>
                            <TableCell place="name" className="whitespace-normal [overflow-wrap:anywhere]">
                              <Link href={`/admin/logs/${e.id}?back=${back}`} className="line-clamp-2 font-medium underline-offset-4 hover:underline" aria-label={`Detail kejadian ${e.id}: ${e.message.slice(0, 60)}`}>{e.message}</Link>
                              <span className="block text-xs text-muted-foreground">{MODULE_MAP[e.module]?.label ?? e.module}{e.code && <> · {logCodeLabel(e.code)} <span className="font-mono">{e.code}</span></>}</span>
                            </TableCell>
                            <TableCell place="state"><LevelBadge level={e.level} /></TableCell>
                            <TableCell place="amount" className="whitespace-normal">
                              {e.storeId && <Link href={`/admin/logs${qs({ storeId: String(e.storeId), cursor: undefined })}`} aria-label={`Hanya kejadian ${e.storeName ?? `toko ${e.storeId}`}`} className="inline-flex min-h-6 items-center underline-offset-4 hover:underline">{e.storeName ?? `ID ${e.storeId}`}</Link>}
                            </TableCell>
                          </TableRow>
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
              <OlderPager newest={q.cursor ? `/admin/logs${qs({ cursor: undefined })}` : undefined} older={state.data.nextCursor ? `/admin/logs${qs({ cursor: state.data.nextCursor, from: state.data.from.toISOString(), to: state.data.to.toISOString() })}` : undefined} noun="log" />
            </>
          )}
        </>
      )}
    </>
  );
}

/** How many events, over the time of the list: a bar opens the list of its own from and to. SVG attributes only, because the CSP refuses `style=`. */
function Strip({ bars, href }: { bars: readonly LogBar[]; href: (b: LogBar) => string }) {
  const top = Math.max(1, ...bars.map((b) => b.count));
  const tall = (n: number) => (n ? Math.max(3, (n / top) * 46) : 0);
  return (
    <svg viewBox={`0 0 ${bars.length * 10} 48`} preserveAspectRatio="none" role="group" aria-label="Jumlah kejadian menurut waktu" className="h-12 w-full border-b" data-testid="log-strip">
      {bars.map((b, i) => b.count > 0 && (
        <a key={i} href={href(b)} aria-label={`${jamDetik(b.from)} sampai ${jamDetik(b.to)}: ${angka(b.count)} kejadian${b.bad ? `, ${angka(b.bad)} error` : ""}`} className="group/bar outline-none">
          <rect x={i * 10} y="0" width="10" height="48" className="fill-transparent group-hover/bar:fill-primary/5 group-focus-visible/bar:fill-primary/20" />
          <rect x={i * 10 + 1.5} y={48 - tall(b.count)} width="7" height={tall(b.count)} className="fill-primary/40" />
          {b.bad > 0 && <rect x={i * 10 + 1.5} y={48 - tall(b.bad)} width="7" height={tall(b.bad)} className="fill-destructive" />}
        </a>
      ))}
    </svg>
  );
}
