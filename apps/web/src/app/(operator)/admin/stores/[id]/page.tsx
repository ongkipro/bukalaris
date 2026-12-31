import { KeepForm } from "@/components/keep-form";
import { Capped } from "@/components/pager";
import { Code, ConsoleSection, KpiStrip, Nothing, SectionNav } from "@/components/console-section";
import { MoneyRows } from "@/components/money-rows";
import { Disclosure } from "@/components/disclosure";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Timeline } from "@/components/timeline";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { consoleGate } from "@/lib/console-gate";
import { auditLabel, capabilityLabel, CASE_STATUS_LABEL, CASE_STATUS_TONE, reasonText } from "@/lib/console-labels";
import { allowed } from "@/lib/context";
import { billingStateTone, daysUntil, lockedLabel, storeBillingLabel } from "@/lib/billing";
import { angka, rupiah, tanggal, tanggalIso, tanggalSaja } from "@/lib/format";
import { savedText } from "@/lib/governance";
import { roleLabel, storeStatusLabel, storeStatusTone, themeName, type StoreStatus } from "@/lib/status";
import { storefrontUrl } from "@/lib/storefront";
import { consoleStorePanel, getStoreDetail, hasPlatformCap, listStores, OPEN_CASE_STATUSES, openOwnerEmails, storeCases, storeOrders, storeStatusHistory, wibWindow, type OwnerInvitation } from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "../../access-denied";
import { OpenCasePanel } from "../../cases/open-case-panel";
import { besideOn, LIST_PARAMS, openedFrom } from "../../opened-from";
import { reinviteOwnerAction } from "../actions";
import { storeListFilter } from "../list-filter";
import { ContactOwner, OwnerEmail } from "./contact-owner";
import { CustomTheme } from "./custom-theme";
import { StoreIdentity } from "./identity";
import { TeamNotes } from "./notes";
import { StoreReadiness } from "./readiness";
import { StoreStatusStep } from "./status-step";
import { SubscriptionHistory } from "./subscription-history";

const storeStatusName = (s: string) => storeStatusLabel[s as StoreStatus] ?? s;

/** Neighbouring audit rows that say the same are one line with a count here; every record stays its own row in the audit. */
function sameTogether<T extends { id: number; action: string; reason: string | null; actorUserId: string; outcome: string | null }>(rows: readonly T[]) {
  const out: { row: T; count: number }[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (last && last.row.action === row.action && last.row.reason === row.reason && last.row.actorUserId === row.actorUserId && last.row.outcome === row.outcome) last.count += 1;
    else out.push({ row, count: 1 });
  }
  return out;
}

/** Where the owner's invitation stands, from the invitation and what the mail provider said about its mail. */
function InvitationState({ invitation: i }: { invitation: OwnerInvitation }) {
  const until = <time dateTime={i.expiresAt.toISOString()}>{tanggal(i.expiresAt)}</time>;
  if (i.state === "undelivered") return <span className="text-destructive">Undangan ke {i.email} {i.bounced ? "ditolak alamat tujuan" : "gagal dikirim"}.</span>;
  if (i.state === "expired") return <span className="text-destructive">Undangan ke {i.email} kedaluwarsa {until}.</span>;
  return <>Undangan ke {i.email} menunggu sampai {until}.{!i.mailed && " Terkirimnya email belum terkonfirmasi."}</>;
}

export default async function StoreDetailPage({ params, searchParams }: PageProps<"/admin/stores/[id]">) {
  const g = await consoleGate("/admin/stores/[id]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { id } = await params;
  const { error, saved, back } = await searchParams;
  const storeId = /^[0-9]{1,15}$/.test(id) ? Number(id) : NaN;
  const s = Number.isSafeInteger(storeId) ? await allowed(getStoreDetail(g.op, storeId)) : null;
  if (s === undefined) return <AccessDenied capability="tenants.read" />;
  if (!s) notFound();
  const [history, cases, canVerify, canCase, panel, sold] = await Promise.all([
    allowed(storeStatusHistory(g.op, storeId)),
    allowed(storeCases(g.op, storeId)),
    hasPlatformCap(g.op, "tenants.verify"),
    hasPlatformCap(g.op, "cases.write"),
    consoleStorePanel(g.op, storeId),
    storeOrders(g.op, storeId),
  ]);
  const canReveal = g.caps.includes("accounts.reveal");
  const owners = s.members.filter((m) => m.role === "owner");
  const ownerEmails = canReveal ? await openOwnerEmails(g.op, owners.map((m) => m.userId)) : new Map<string, { email: string; expiresAt: Date }>();
  const openCases = (cases ?? []).filter((c) => (OPEN_CASE_STATUSES as readonly string[]).includes(c.status)).map((c) => ({ ...c, caseNumber: c.caseNumber! }));
  const from = openedFrom(back, "/admin/stores", LIST_PARAMS.stores);
  const beside = besideOn((await listStores(g.op, storeListFilter(from.sp, g.caps.includes("billing.read")).filter)).stores, storeId);
  const billing = panel.subscription.state === "ok" ? panel.subscription.data : null;
  const month = "30 hari terakhir";
  const counts = [
    { label: "Produk", value: angka(s.counts.products) },
    { label: "Pesanan", value: angka(s.counts.orders) },
    { label: "Anggota", value: angka(s.counts.members) },
    { label: "Koleksi", value: angka(s.counts.collections) },
    { label: "Halaman", value: angka(s.counts.pages) },
    { label: "Gambar", value: angka(s.counts.images) },
  ];
  const home = await storefrontUrl(s.slug);
  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: from.href, label: "Semua toko" }}
        neighbours={from.beside(beside, (x) => `/admin/stores/${x}`)}
        title={s.name}
        badge={
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <StatusBadge label={storeStatusLabel[s.status]} tone={storeStatusTone[s.status]} />
            {s.pausedUntil && <StatusBadge label={`Tutup sampai ${tanggalIso(s.pausedUntil)}`} tone="warning" />}
            {billing && <StatusBadge label={storeBillingLabel[billing.state]} tone={billingStateTone[billing.state]} />}
          </span>
        }
        description={
          <>
            ID <span className="font-mono">{s.id}</span> · <a href={home} className="break-words underline underline-offset-4">{home}</a> · tema {themeName(s.theme)} · dibuat{" "}
            <time dateTime={s.createdAt.toISOString()}>{tanggal(s.createdAt)}</time>
          </>
        }
      />
      <Notice
        error={error}
        saved={saved}
        savedText={
          saved === "created"
            ? `Toko dibuat. ${s.members.length ? "Pemiliknya sudah punya akun dan langsung terhubung." : "Undangan dikirim ke email pemilik."}`
            : savedText(saved)
        }
      />

      <KpiStrip
        label="Angka toko"
        items={[
          { label: "Pesanan 30 hari", value: angka(sold.orders), note: "tanpa batal dan pesanan uji", testId: "store-orders-30" },
          { label: "Nilai pesanan", value: rupiah(sold.valueIdr), note: `${month}, termasuk yang batal, uang penjual` },
          { label: "Batal dan retur", value: `${angka(sold.cancelled)} · ${angka(sold.returned)}`, note: month },
          ...(billing ? [{ label: "Sisa masa coba", value: billing.state === "trial" && billing.coveredUntil ? `${angka(daysUntil(billing.coveredUntil))} hari` : "–", note: billing.state === "trial" && billing.coveredUntil ? `sampai ${tanggalSaja(billing.coveredUntil)}` : billing.graceEndsAt ? `${storeBillingLabel[billing.state]}, ${lockedLabel(billing.state).toLowerCase()} ${tanggalSaja(billing.graceEndsAt)}` : billing.coveredUntil ? `${storeBillingLabel[billing.state]}, ${billing.coveredUntil > new Date() ? "sampai" : "berakhir"} ${tanggalSaja(billing.coveredUntil)}` : `${storeBillingLabel[billing.state]}, tanpa batas` }] : []),
        ]}
      />

      <nav aria-label="Tautan tata kelola toko" className="flex flex-wrap items-center gap-2 text-sm">
        {canVerify && <Link href={`/admin/stores/${s.id}/verification`} className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:min-h-11" })}>Catatan verifikasi (opsional)</Link>}
        <Link href={`/admin/risk?q=${encodeURIComponent(s.name)}`} className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:min-h-11" })}>Tanda risiko</Link>
        {g.caps.includes("finance.read") ? (
          <Link href={`/admin/stores/${s.id}/ledger`} className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:min-h-11" })} data-testid="ledger-link">Buku besar toko</Link>
        ) : (
          <span className="text-muted-foreground" data-testid="ledger-denied">Buku besar toko butuh izin {capabilityLabel("finance.read")}.</span>
        )}
      </nav>

      <SectionNav
        items={[
          ["anggota", "Anggota"],
          ["kesiapan", "Kesiapan"],
          ["identitas", "Identitas"],
          ["catatan", "Catatan"],
          ["kasus", "Kasus"],
          ["riwayat", "Riwayat"],
          ["audit", "Audit"],
          ...(g.caps.includes("tenants.manage") ? [["status-toko", s.status === "active" ? "Tangguhkan" : "Aktifkan"] as const] : []),
        ]}
      />

      {/* The contact, then the subscription; what the team keeps; the histories last (U-09). On a phone the parts stand in this order. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr]">
        <div className="grid min-w-0 gap-6">
          <ConsoleSection id="anggota" title="Pemilik dan anggota" description="Kontak disamarkan.">
            {s.members.length === 0 ? (
              <div className="grid gap-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2" data-testid="owner-invitation">
                  <p className="min-w-0 flex-1 basis-60 [overflow-wrap:anywhere]">Toko ini belum punya anggota. {s.invitation ? <InvitationState invitation={s.invitation} /> : "Tidak ada undangan terbuka."}</p>
                  {s.invitation && g.caps.includes("tenants.manage") && (
                    <KeepForm action={reinviteOwnerAction.bind(null, s.id, "last")}>
                      <SubmitButton variant="outline" size="sm" pendingText="Mengirim…">Kirim ulang</SubmitButton>
                    </KeepForm>
                  )}
                </div>
                {g.caps.includes("tenants.manage") && (
                  <Disclosure title={s.invitation ? "Kirim ke email lain" : "Kirim undangan"} open={s.invitation?.state !== "waiting" && s.invitation?.state !== "expired"}>
                    <KeepForm action={reinviteOwnerAction.bind(null, s.id, "typed")} className="grid gap-2 sm:max-w-md" data-testid="reinvite-owner">
                      <Label htmlFor="ownerEmail">Email pemilik</Label>
                      <Input id="ownerEmail" name="ownerEmail" type="email" required autoComplete="off" aria-describedby="reinvite-help" />
                      <p id="reinvite-help" className="text-xs text-muted-foreground">Undangan sebelumnya langsung batal.</p>
                      <SubmitButton variant="outline" className="sm:w-fit" pendingText="Mengirim…">Kirim undangan pemilik</SubmitButton>
                    </KeepForm>
                  </Disclosure>
                )}
              </div>
            ) : (
              <ul className="divide-y text-sm">
                {s.members.map((m) => (
                  <li key={m.userId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3" data-testid={m.role === "owner" ? "store-owner" : undefined}>
                    <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
                      <span className="flex flex-wrap items-center gap-2 font-medium">{m.name} <Badge variant="outline">{roleLabel[m.role]}</Badge></span>
                      {ownerEmails.has(m.userId) ? <OwnerEmail {...ownerEmails.get(m.userId)!} /> : <span className="text-muted-foreground">{m.email}</span>}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      {canReveal && m.role === "owner" && !ownerEmails.has(m.userId) && <ContactOwner storeId={s.id} userId={m.userId} name={m.name} panel={`hubungi-${owners.indexOf(m) + 1}`} openCases={openCases} openCaseHref={canCase && "?panel=kasus"} />}
                      {g.caps.includes("accounts.read") && <Link href={`/admin/accounts/seller/${m.userId}`} className="inline-flex min-h-6 items-center font-medium underline underline-offset-4 max-sm:min-h-11">Lihat akun<span className="sr-only"> {m.name}</span></Link>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </ConsoleSection>
        </div>

        <div className="grid min-w-0 gap-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <StoreReadiness storeId={s.id} storeName={s.name} panel={panel} />

          {/* Inventory counts, not KPIs: no period, no trend, nothing to misread (UI-7). */}
          <ConsoleSection id="isi" title="Isi toko sekarang"><MoneyRows rows={counts.map((c) => ({ key: c.label, ...c }))} /></ConsoleSection>
        </div>

        <div className="grid min-w-0 gap-6 lg:col-start-1">
          <StoreIdentity store={s} orders={s.counts.orders} canManage={g.caps.includes("tenants.manage")} />

          <CustomTheme store={s} canManage={g.caps.includes("tenants.manage")} />

          <TeamNotes storeId={s.id} notes={panel.notes} canWrite={g.caps.includes("tenants.manage")} />

          <ConsoleSection id="kasus" title="Kasus untuk toko ini" action={canCase && <OpenCasePanel label="Buka kasus untuk toko ini" subjectKind="store" subjectId={String(s.id)} back={`/admin/stores/${s.id}`} />}>
            {cases && cases.length > 0 ? (
              <ul className="divide-y text-sm">
                {cases.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <span className="min-w-0 [overflow-wrap:anywhere]"><Link href={`/admin/cases/${c.id}`} className="inline-flex min-h-6 items-center font-mono underline underline-offset-4 max-sm:min-h-11">{c.caseNumber}</Link> · {c.title}</span>
                    <StatusBadge label={CASE_STATUS_LABEL[c.status] ?? c.status} tone={CASE_STATUS_TONE[c.status] ?? "outline"} />
                  </li>
                ))}
              </ul>
            ) : (
              <Nothing>{cases === undefined ? <>Kasus butuh izin {capabilityLabel("cases.read")}.</> : "Belum ada kasus."}</Nothing>
            )}
            <Capped shown={cases?.length ?? 0} cap={20}>sisanya di <Link href={`/admin/cases?q=${encodeURIComponent(String(s.id))}`} className="underline underline-offset-4">halaman Kasus</Link></Capped>
          </ConsoleSection>
        </div>
      </div>

      <div className="grid min-w-0 gap-6 lg:grid-cols-2">
        <ConsoleSection id="riwayat" title="Riwayat status">
          {!history || history.length === 0 ? (
            <Nothing>{history === undefined ? <>Riwayat butuh izin {capabilityLabel("tenants.read")}.</> : "Belum ada riwayat."}</Nothing>
          ) : (
            <ol className="divide-y text-sm">
              {history.map((h) => (
                <li key={h.id} className="grid gap-0.5 py-3 [overflow-wrap:anywhere]">
                  <span className="font-medium">{h.fromStatus ? `${storeStatusName(h.fromStatus)} menjadi ${storeStatusName(h.toStatus)}` : storeStatusName(h.toStatus)} · {reasonText(h.reasonCode)}</span>
                  {h.reasonNote && <span className="text-muted-foreground">{h.reasonNote}</span>}
                  <Code>{h.fromStatus ?? "—"} → {h.toStatus} ({h.reasonCode})</Code>
                  <time dateTime={h.createdAt.toISOString()} className="text-xs text-muted-foreground">{tanggal(h.createdAt)}</time>
                </li>
              ))}
            </ol>
          )}
          <Capped shown={history?.length ?? 0} cap={50}>semuanya tercatat di audit</Capped>
        </ConsoleSection>

        <SubscriptionHistory history={panel.billingHistory} />
      </div>

      <ConsoleSection id="audit" title="Audit terbaru" action={s.audit && <Link href={`/admin/audit?storeId=${s.id}&from=${encodeURIComponent(wibWindow(7).from.toISOString())}`} className={buttonVariants({ variant: "link", size: "sm", className: "h-6 px-0 max-sm:min-h-11" })}>Semua audit toko ini</Link>}>
        {s.audit === null ? (
          <Nothing>Riwayat audit butuh izin {capabilityLabel("audit.read")}.</Nothing>
        ) : s.audit.length === 0 ? (
          <Nothing>Belum ada catatan.</Nothing>
        ) : (
          <Timeline
            label="Audit toko ini"
            items={sameTogether(s.audit).map(({ row, count }) => ({ key: String(row.id), at: row.createdAt, text: <><span className="font-medium">{auditLabel(row.action) ?? row.action}</span>{count > 1 && <span className="text-muted-foreground"> · {angka(count)} kali</span>}</>, note: row.reason && <span className="text-muted-foreground">{row.reason}</span> }))}
          />
        )}
      </ConsoleSection>

      {g.caps.includes("tenants.manage") && <StoreStatusStep store={s} cases={cases} />}
    </section>
  );
}
