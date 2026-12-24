import { ConsoleSection, Nothing, Panel } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleGate } from "@/lib/console-gate";
import { log } from "@/lib/log";
import { DomainError, getSystemLog, logWindowAround } from "@bukalaris/db";
import Link from "next/link";
import { AccessDenied } from "../../access-denied";
import { fmtTime, LevelBadge, safeBack } from "../shared";

export const metadata = { title: "Detail log" };

// Keys already projected into their own rows above are not repeated here.
const PROJECTED = new Set(["code", "route", "store_id", "operation", "request_id", "module", "page_id", "digest"]);
function extraFields(fields: Record<string, string | number | boolean>) {
  const rest = Object.entries(fields).filter(([k]) => !PROJECTED.has(k));
  return rest.length ? rest.map(([k, v]) => `${k}=${String(v)}`).join(" · ") : "—";
}

export default async function LogDetailPage({ params, searchParams }: PageProps<"/admin/logs/[id]">) {
  const g = await consoleGate("/admin/logs/[id]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const op = g.op;
  const { id: rawId } = await params;
  const backHref = safeBack((await searchParams).back);
  const id = /^\d{1,16}$/.test(rawId) ? Number(rawId) : -1;

  let detail: Awaited<ReturnType<typeof getSystemLog>> | undefined;
  let state: "ok" | "denied" | "unavailable" = "ok";
  try {
    detail = await getSystemLog(op, id);
  } catch (err) {
    if (err instanceof DomainError && err.code === "forbidden") state = "denied";
    else {
      await log("error", "log source unavailable", { module: "admin.logs.detail", operation: "getSystemLog", error_name: err instanceof Error ? err.name : "unknown" });
      state = "unavailable";
    }
  }

  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader
        back={{ href: backHref, label: "Kembali ke daftar" }}
        title="Detail kejadian"
        badge={detail ? <LevelBadge level={detail.event.level} /> : undefined}
        description={detail ? `Modul ${detail.event.module} · ${fmtTime(detail.event.time)}` : undefined}
      />
      {state === "denied" && <AccessDenied capability="logs.read" />}
      {state === "unavailable" && (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-destructive">
          <strong className="block font-semibold">Sumber log tidak tersedia.</strong>Coba lagi sebentar lagi.
        </p>
      )}
      {state === "ok" && !detail && (
        <EmptyState kind="none" title="Kejadian tidak ditemukan atau sudah melewati masa simpan" action={<Link href={backHref} className={buttonVariants({ variant: "outline", size: "sm" })}>Kembali ke daftar</Link>} />
      )}
      {state === "ok" && detail && (
        <>
          <Panel>
            <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 [overflow-wrap:anywhere]">
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">ID kejadian</dt>
                <dd className="flex flex-wrap items-center gap-2 font-mono break-all">
                  {detail.event.id} <CopyButton value={String(detail.event.id)} label="ID kejadian" />
                </dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Waktu</dt>
                <dd><time dateTime={detail.event.time.toISOString()}>{fmtTime(detail.event.time)}</time></dd>
              </div>
              <div className="grid gap-0.5 sm:col-span-2">
                <dt className="text-xs text-muted-foreground">Pesan</dt>
                <dd className="min-w-0 font-medium [overflow-wrap:anywhere]" data-testid="message">{detail.event.message}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Kode</dt>
                <dd className="font-mono break-all">{detail.event.code ?? "—"}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Modul / operasi</dt>
                <dd className="font-mono break-all">
                  {detail.event.module}
                  {detail.event.operation ? ` · ${detail.event.operation}` : ""}
                </dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Rute</dt>
                <dd className="font-mono break-all">{detail.event.route ?? "—"}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Request ID</dt>
                <dd className="flex flex-wrap items-center gap-2 font-mono break-all" data-testid="request-id">
                  {detail.event.requestId ?? "—"}
                  {detail.event.requestId && <CopyButton value={detail.event.requestId} label="Request ID" />}
                </dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Toko</dt>
                <dd>{detail.event.storeId ? <Link href={`/admin/stores/${detail.event.storeId}`} className="inline-flex min-h-6 items-center underline underline-offset-4">{detail.storeName ?? `ID ${detail.event.storeId}`}</Link> : "—"}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Lingkungan / rilis</dt>
                <dd className="font-mono break-all">
                  {detail.event.environment} · {detail.event.release ?? "rilis tidak diketahui"}
                </dd>
              </div>
              <div className="grid gap-0.5 sm:col-span-2">
                <dt className="text-xs text-muted-foreground">Data tambahan</dt>
                <dd className="font-mono text-xs break-all">{extraFields(detail.event.fields)}</dd>
              </div>
            </dl>
          </Panel>

          <ConsoleSection id="map-heading" title="Halaman atau modul">
            {detail.mapping ? (
              <p className="text-sm">
                <span className="font-mono font-medium">{detail.event.pageId ?? detail.mapping.pageId}</span> · {detail.mapping.label}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Pemetaan tidak tersedia untuk modul <span className="font-mono">{detail.event.module}</span>.</p>
            )}
          </ConsoleSection>

          <ConsoleSection
            id="related-heading"
            title="Kejadian dengan request ID yang sama"
            action={
              detail.event.requestId && (
                <Link href={`/admin/logs?${new URLSearchParams({ requestId: detail.event.requestId, ...logWindowAround(detail.event.time) })}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  Lihat di daftar
                </Link>
              )
            }
          >
            {!detail.event.requestId ? (
              <Nothing>Kejadian ini tidak punya request ID.</Nothing>
            ) : detail.related.length === 0 ? (
              <Nothing>Tidak ada kejadian lain dengan request ID ini.</Nothing>
            ) : (
              <Table cards>
                <caption className="sr-only">Kejadian terkait</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Level</TableHead>
                    <TableHead>Modul</TableHead>
                    <TableHead>Pesan</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.related.map((e) => {
                    const href = `/admin/logs/${e.id}?back=${encodeURIComponent(backHref.slice("/admin/logs".length))}`;
                    return (
                      <TableRow key={e.id} href={href}>
                        <TableCell className="whitespace-normal text-muted-foreground">
                          <time dateTime={e.time.toISOString()}>{fmtTime(e.time)}</time>
                        </TableCell>
                        <TableCell data-label="Level"><LevelBadge level={e.level} /></TableCell>
                        <TableCell data-label="Modul" className="font-mono">{e.module}</TableCell>
                        <TableCell data-label="Pesan" className="whitespace-normal [overflow-wrap:anywhere] sm:max-w-md">
                          <Link href={href} className="inline-flex min-h-6 items-center font-medium underline-offset-4 hover:underline">
                            {e.message.length > 90 ? `${e.message.slice(0, 90)}…` : e.message}
                          </Link>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </ConsoleSection>
        </>
      )}
    </section>
  );
}
