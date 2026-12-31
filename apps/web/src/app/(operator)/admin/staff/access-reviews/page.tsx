import { Capped, Pager } from "@/components/pager";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection, Panel } from "@/components/console-section";
import { Disclosure } from "@/components/disclosure";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { TickAll, TickedCount } from "@/components/ticked";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { byArea, capabilityLabel, GRANT_SOURCE_LABEL } from "@/lib/console-labels";
import { allowed } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { savedText } from "@/lib/governance";
import { pageOf, parsePage } from "@/lib/paging";
import { accessReviewList, breakGlassReviewQueue, hasPlatformCap } from "@bukalaris/db";
import Link from "next/link";
import { AccessDenied } from "../../access-denied";
import { GrantRow } from "../grant-row";
import { reviewBreakGlassAction, reviewGrantsAction } from "./actions";

export const metadata = { title: "Review akses" };

const PATH = "/admin/staff/access-reviews";
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function AccessReviewsPage({ searchParams }: PageProps<"/admin/staff/access-reviews">) {
  const g = await consoleGate("/admin/staff/access-reviews");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const { error, saved } = sp;
  const rows = await allowed(accessReviewList(g.op));
  if (rows === undefined) return <AccessDenied capability="access.review" />;
  const ended = await allowed(breakGlassReviewQueue(g.op));
  const canRevoke = await hasPlatformCap(g.op, "staff.manage");

  const statusFilter = ["pending", "reviewed"].includes(first(sp.status)) ? first(sp.status) : "";
  const q = first(sp.q).trim();
  const qLower = q.toLowerCase();
  const people = [...Map.groupBy(rows, (r) => r.operatorUserId).values()].map((grants) => ({ ...grants[0]!, grants, reviewed: grants.filter((r) => r.lastDecision).length }))
    .filter((p) => !qLower || `${p.name} ${p.email} ${p.grants.map((r) => `${r.capability} ${capabilityLabel(r.capability)}`).join(" ")}`.toLowerCase().includes(qLower));
  const finished = (p: (typeof people)[number]) => p.reviewed === p.grants.length;
  const pendingCount = people.filter((p) => !finished(p)).length;
  const list = pageOf(people.filter((p) => statusFilter === "" || finished(p) === (statusFilter === "reviewed")), parsePage(sp.page));
  const tabHref = (st: string, to = 1) => {
    const p = new URLSearchParams();
    if (st) p.set("status", st);
    if (q) p.set("q", q);
    if (to > 1) p.set("page", String(to));
    return p.size ? `${PATH}?${p}` : PATH;
  };
  const here = tabHref(statusFilter, list.page);
  const filtered = Boolean(statusFilter || q);
  const opened = list.rows.find((p) => !p.own && !finished(p)) ?? list.rows[0];

  return (
    <section className="grid gap-6">
      <PageHeader back={{ href: "/admin/staff", label: "Staf dan izin" }} title="Review akses" />
      <Notice error={error} saved={saved} savedText={savedText(saved)} />

      <FilterTabs
        label="Filter status review"
        current={statusFilter}
        items={[
          { value: "", label: "Semua staf", count: people.length, href: tabHref("") },
          { value: "pending", label: "Belum selesai", count: pendingCount, href: tabHref("pending") },
          { value: "reviewed", label: "Selesai ditinjau", count: people.length - pendingCount, href: tabHref("reviewed") },
        ]}
      />
      <ListToolbar action={PATH} keep={{ status: statusFilter || undefined }} search={{ value: q, placeholder: "Nama, email, atau izin", label: "Cari staf" }} />

      {list.rows.length === 0 ? (
        <EmptyState
          filtered={filtered}
          title={filtered ? "Tidak ada staf yang cocok" : "Tidak ada izin untuk ditinjau"}
          action={filtered ? <Link href={PATH} className={buttonVariants({ variant: "outline", size: "sm" })}>Tampilkan semua</Link> : undefined}
        />
      ) : (
        <Panel className="gap-0">
          <ul className="divide-y" aria-label="Staf untuk ditinjau">
            {list.rows.map((p) => (
              <li key={p.operatorUserId} className="py-1" data-testid={`review-${p.email}`}>
                <Disclosure title={<span className="[overflow-wrap:anywhere]">{p.name} <span className="font-normal text-muted-foreground">{p.email}</span></span>} meta={`${p.reviewed} dari ${p.grants.length} ditinjau`} open={p === opened}>
                  <form className="group/review grid gap-5 pb-4" aria-label={`Izin ${p.name}`}>
                    <CsrfField />
                    {byArea(p.grants).map(({ area, items }) => (
                      <fieldset key={area} className="grid gap-1">
                        <legend className="text-xs font-medium text-muted-foreground">{area}</legend>
                        <ul className="divide-y">{items.map((r) => <GrantRow key={r.capability} {...r} tick={!p.own} note={`diberikan ${tanggal(r.grantedAt)} (${r.source ? (GRANT_SOURCE_LABEL[r.source] ?? r.source) : "sumber tidak tercatat"}), ${r.lastDecision ? `ditinjau ${tanggal(r.lastDecision.at)} (${r.lastDecision.decision === "confirmed" ? "tetap" : "dicabut"})` : "belum ditinjau"}`} />)}</ul>
                      </fieldset>
                    ))}
                    {p.own ? (
                      <p className="text-muted-foreground">Izinmu sendiri ditinjau oleh orang lain.</p>
                    ) : (
                      <div className="flex flex-wrap items-end gap-2 border-t bg-card pt-3 group-has-[input[name=capabilities]:checked]/review:sticky group-has-[input[name=capabilities]:checked]/review:bottom-0 group-has-[input[name=capabilities]:checked]/review:z-10 group-has-[input[name=capabilities]:checked]/review:-mx-4 group-has-[input[name=capabilities]:checked]/review:rounded-b-xl group-has-[input[name=capabilities]:checked]/review:px-4 group-has-[input[name=capabilities]:checked]/review:py-3 group-has-[input[name=capabilities]:checked]/review:shadow-[0_-6px_16px_-6px_rgba(24,27,52,0.12)] sm:group-has-[input[name=capabilities]:checked]/review:-mx-6 sm:group-has-[input[name=capabilities]:checked]/review:px-6">
                        <div className="grid min-w-0 flex-1 basis-56 gap-1.5"><Label htmlFor={`alasan-${p.operatorUserId}`}>Alasan</Label><Input id={`alasan-${p.operatorUserId}`} name="reason" required minLength={5} maxLength={500} /></div>
                        <TickAll name="capabilities" label="Centang semua" />
                        <SubmitButton formAction={reviewGrantsAction.bind(null, p.operatorUserId, "confirmed", here)} pendingText="Menyimpan…">Tetap berlaku<TickedCount name="capabilities" /></SubmitButton>
                        {canRevoke && <ConfirmSubmit formAction={reviewGrantsAction.bind(null, p.operatorUserId, "revoked", here)} variant="outline" title="Cabut izin yang dicentang?" message={`Semua sesi ${p.name} berakhir.`} confirmLabel="Cabut">Cabut<TickedCount name="capabilities" /></ConfirmSubmit>}
                      </div>
                    )}
                  </form>
                </Disclosure>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="staf" name="review" href={(n) => tabHref(statusFilter, n)} />

      <ConsoleSection id="darurat" title="Akses darurat yang sudah berakhir" empty={!ended?.length && "Tidak ada yang menunggu tinjauan."}>
        {ended && (
          <ul className="divide-y text-sm">
            {ended.map((e) => (
              <li key={e.id} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <span className="[overflow-wrap:anywhere]">
                  #{e.id} · kasus <span className="font-mono">{e.caseId}</span> · {e.capabilities.map(capabilityLabel).join(", ")} · berakhir{" "}
                  <time dateTime={e.expiresAt.toISOString()}>{tanggal(e.expiresAt)}</time>
                  {e.state === "revoked" ? " (dicabut)" : ""}
                </span>
                {e.requestedBy !== g.userId ? (
                  <form action={reviewBreakGlassAction.bind(null, e.id, here)}>
                    <CsrfField />
                    <SubmitButton variant="outline" pendingText="Menyimpan…">Tandai ditinjau</SubmitButton>
                  </form>
                ) : (
                  <span className="text-xs text-muted-foreground">Peminta tidak meninjau sendiri.</span>
                )}
              </li>
            ))}
          </ul>
        )}
        <Capped shown={ended?.length ?? 0} cap={50}>yang lain muncul setelah sebagian ditinjau</Capped>
      </ConsoleSection>
    </section>
  );
}
