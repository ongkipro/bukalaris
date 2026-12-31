import { AskButton } from "@/components/ask-button";
import { Pager } from "@/components/pager";
import { parsePage } from "@/lib/paging";
import { Code, Facts } from "@/components/console-section";
import { Disclosure } from "@/components/disclosure";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { KeepForm } from "@/components/keep-form";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { APPROVAL_INBOX, approvalFacts, approvalPage, timeLeft } from "./shared";
import { consoleGate } from "@/lib/console-gate";
import { APPROVAL_ACTION_LABEL, APPROVAL_STATUS, targetLabel } from "@/lib/console-labels";
import { tanggal } from "@/lib/format";
import { log } from "@/lib/log";
import { inlineLinkClass } from "@/lib/ui";
import { APPROVALS_PAGE_SIZE, approvalInbox, TRANSFER_ACTIONS, type InboxTab } from "@bukalaris/db";
import Link from "next/link";
import { AccessDenied } from "../access-denied";
import { cancelApprovalAction, decideApprovalAction } from "./actions";

export const metadata = { title: "Persetujuan" };

const TABS: [InboxTab, string][] = [
  ["waiting", "Menunggu saya"],
  ["ready", "Siap dijalankan"],
  ["mine", "Permintaan saya"],
  ["decided", "Sudah diputuskan"],
];

export default async function ApprovalsPage({ searchParams }: PageProps<"/admin/approvals">) {
  const g = await consoleGate("/admin/approvals");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { error, saved, tab: rawTab, q: rawQ, page: rawPage } = await searchParams;
  const tab: InboxTab = TABS.some(([t]) => t === rawTab) ? (rawTab as InboxTab) : "waiting";
  const q = typeof rawQ === "string" ? rawQ.trim().slice(0, 100) : "";
  const actionKeys = q ? Object.entries(APPROVAL_ACTION_LABEL).filter(([, label]) => label.toLowerCase().includes(q.toLowerCase())).map(([key]) => key) : [];
  let inbox: Awaited<ReturnType<typeof approvalInbox>> | null = null;
  try {
    inbox = await approvalInbox(g.op, tab, { q, actionKeys, page: parsePage(rawPage) });
  } catch (err) {
    await log("error", "approval source unavailable", { module: "admin.approvals", operation: "approvalInbox", error_name: err instanceof Error ? err.name : "unknown" });
  }
  const shown = inbox?.items ?? null;
  const firstReady = shown?.find((a) => a.own && a.status === "approved")?.id; // one filled button on the page
  const names = inbox?.names ?? { people: {}, stores: {} };
  const tabHref = (t: InboxTab, page = 1, search = q) => {
    const query = new URLSearchParams({ ...(t !== "waiting" && { tab: t }), ...(search && { q: search }), ...(page > 1 && { page: String(page) }) });
    return `/admin/approvals${query.size ? `?${query}` : ""}`;
  };

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Persetujuan"
        description={tab === "waiting" && !!shown?.length ? <span id="stepup">Keputusan butuh verifikasi dua langkah dalam 5 menit terakhir. <Link href="/login?next=/admin/approvals" className={inlineLinkClass}>Masuk lagi</Link></span> : "Tindakan sensitif perlu disetujui orang kedua sebelum pemohon menjalankannya."}
      />
      <Notice error={error} saved={saved} savedText={saved === "cancelled" ? "Permintaan dibatalkan." : "Keputusan tersimpan. Pemohon yang menjalankannya."} />
      <div className="grid gap-4">
        <FilterTabs label="Daftar persetujuan" current={tab} items={TABS.map(([t, label]) => ({ value: t, label, href: tabHref(t), count: inbox?.counts[t] }))} />
        {inbox && (inbox.total > 0 || q) && (
          <ListToolbar
            action="/admin/approvals"
            keep={{ tab: tab === "waiting" ? undefined : tab }}
            search={{ value: q, label: "Cari persetujuan", placeholder: "Cari ID, tindakan, target, atau alasan" }}
          />
        )}
      </div>
      {shown === null ? (
        <EmptyState kind="failed" title="Persetujuan gagal dibaca. Mungkin ada yang menunggu." />
      ) : shown.length === 0 ? (
        q ? (
          <EmptyState filtered title={`Tidak ada persetujuan yang cocok dengan “${q}”`} action={<Link href={tabHref(tab, 1, "")} className={buttonVariants({ variant: "outline" })}>Reset pencarian</Link>} />
        ) : (
          <EmptyState kind="done" title={tab === "waiting" ? "Tidak ada yang menunggu persetujuanmu" : tab === "ready" ? "Tidak ada yang siap kamu jalankan" : tab === "mine" ? "Belum ada permintaan darimu" : "Belum ada keputusan"} />
        )
      ) : (
        <ul className="divide-y rounded-xl bg-card px-4 sm:px-6" data-panel>
          {shown.map((a, at) => {
            const [label, tone] = APPROVAL_STATUS[a.status] ?? [a.status, "secondary" as const];
            const action = (APPROVAL_ACTION_LABEL[a.actionKey] ?? a.actionKey).toLowerCase();
            const store = a.targetKind === "store" ? names.stores[a.targetId] : undefined;
            const open = a.status === "pending" || a.status === "approved";
            const facts = <div data-testid="approval-facts"><Facts columns={3} items={approvalFacts(a, names)} /></div>;
            return (
              <li key={a.id} id={`permintaan-${a.id}`} className="grid min-w-0 scroll-mt-20 gap-4 py-5" data-testid={`approval-${a.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="grid min-w-0 flex-1 basis-72 gap-0.5">
                    <h2 className="font-semibold [overflow-wrap:anywhere]">
                      {a.own ? "Kamu" : (a.requesterName ?? "Akun yang sudah dihapus")} meminta {action}{` untuk ${store ?? names.people[a.targetId] ?? (a.invoiceNumber && `tagihan ${a.invoiceNumber}`) ?? `${targetLabel(a.targetKind).toLowerCase()} ${a.targetId}`}`}
                    </h2>
                    <p className="text-sm [overflow-wrap:anywhere]">{a.reason}</p>
                    <p className="text-xs text-muted-foreground">
                      #<span data-testid="approval-id">{a.id}</span> · <time dateTime={a.createdAt.toISOString()}>{tanggal(a.createdAt)}</time>
                      {a.deciderName && <> · diputuskan {a.deciderName}</>}
                    </p>
                  </div>
                  <span className="flex flex-wrap items-center gap-2">
                    <StatusBadge label={label} tone={tone} />
                    {open && <time dateTime={a.expiresAt.toISOString()} className="text-xs font-medium text-foreground">{timeLeft(a.expiresAt)}</time>}
                    {a.own && a.status === "approved" && <Link href={approvalPage(a)} className={buttonVariants({ size: "sm", variant: a.id === firstReady ? "default" : "outline", className: "max-sm:h-11" })}>Buka untuk menjalankan</Link>}
                    {tab === "waiting" && approvalPage(a) !== APPROVAL_INBOX && <Link href={approvalPage(a)} className={buttonVariants({ size: "sm", variant: "outline", className: "max-sm:h-11" })}>Lihat datanya<span className="sr-only"> untuk permintaan #{a.id}</span></Link>}
                  </span>
                </div>
                {open ? facts : <Disclosure title="Isi permintaan">{facts}</Disclosure>}
                <details className="text-xs text-muted-foreground">
                  <summary className="flex min-h-6 w-fit cursor-pointer items-center py-1 underline-offset-4 hover:underline max-sm:min-h-11">Teks tersimpan dan sidiknya</summary>
                  <div className="grid gap-2 py-2">
                    <Code>{a.actionKey} · {a.targetKind} · {a.capability} · {a.requestedBy}</Code>
                    <pre data-testid="payload" className="max-h-56 overflow-auto rounded-lg bg-canvas px-3.5 py-2.5 font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">{a.payloadCanonical}</pre>
                    <p className="[overflow-wrap:anywhere]">SHA-256: <span className="font-mono">{a.payloadSha256}</span></p>
                  </div>
                </details>
                {TRANSFER_ACTIONS.test(a.actionKey) && <p className="text-xs text-muted-foreground">Kamu melihat rekening ini. Itu tercatat.</p>}
                {a.status === "pending" && tab === "waiting" && (
                  <KeepForm action={decideApprovalAction.bind(null, a.id, tabHref(tab, inbox?.page), at > 0 ? (shown[at + 1]?.id ?? null) : null)} className="grid gap-2.5">
                    <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
                      <div className="grid gap-1.5">
                        <Label htmlFor={`reason-${a.id}`}>Alasan keputusan</Label>
                        <Input id={`reason-${a.id}`} name="reason" required minLength={5} maxLength={500} aria-describedby="stepup" />
                      </div>
                      <SubmitButton name="decision" value="approve" variant={at === 0 ? "default" : "outline"} pendingText="Menyimpan…" className="max-sm:h-11">Setujui</SubmitButton>
                      <SubmitButton name="decision" value="reject" variant="outline" pendingText="Menyimpan…" className="max-sm:h-11">Tolak</SubmitButton>
                    </div>
                  </KeepForm>
                )}
                {a.own && open && (tab === "mine" || tab === "ready") && (
                  <div>
                    <AskButton
                      action={cancelApprovalAction.bind(null, a.id, tabHref(tab, inbox?.page))}
                      label="Batalkan permintaan"
                      title={`Batalkan permintaan #${a.id}?`}
                      message="Permintaan ini tidak bisa disetujui atau dijalankan lagi. Kalau masih perlu, minta lagi dari awal."
                      ask={{ name: "reason", label: "Alasan", placeholder: "Tercatat di audit" }}
                    />
                  </div>
                )}
                {a.status === "pending" && tab === "mine" && <p className="text-sm text-muted-foreground" data-testid="own-note">Menunggu orang kedua. Kamu tidak bisa menyetujui permintaanmu sendiri.</p>}
              </li>
            );
          })}
        </ul>
      )}
      {inbox && <Pager page={inbox.page} pages={inbox.pages} total={inbox.total} size={APPROVALS_PAGE_SIZE} noun="persetujuan" href={(n) => tabHref(tab, n)} />}
    </section>
  );
}
