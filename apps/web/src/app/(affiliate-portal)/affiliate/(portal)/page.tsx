import { CommissionAmount, CommissionPanel } from "./_commission";
import { ShowNumbers, TrendChart } from "@/components/charts/trend-chart";
import { Disclosure } from "@/components/disclosure";
import { inlineLinkClass } from "@/lib/ui";
import { Pager } from "@/components/pager";
import { listPages } from "@/lib/paging";
import { AskButton } from "@/components/ask-button";
import { CommissionSummary } from "@/components/commission-summary";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ActionTiles, type ActionTile } from "@/components/action-tiles";
import { HomeBand } from "@/components/home-band";
import { PanelBody, panelFormClass, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StageRibbon } from "@/components/stage-ribbon";
import { ConsoleSection, Facts, Panel } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { SELLER_PAYS_DISCLOSURE,
  affiliateAccountStatusLabel,
  portalCommissionLabel,
  commissionStatusTone,
  ledgerHref,
  membershipStatusLabel,
  membershipStatusTone,
  paymentMethodLabel,
  rateLabel,
  portalOutcomeLabel,
  responseOutcomeTone } from "@/lib/affiliate";
import { CsrfField } from "@/lib/auth-csrf-form";
import { affiliateSession, listPublicAffiliateStores, listPublicStoreContacts, listPublicStoreProducts, toAffiliateLogin } from "@/lib/context";
import { angka, bulanTahun, rupiah, tanggal, tanggalSaja } from "@/lib/format";
import { affiliateProgrammeLimits, currentAffiliateTerms, db, listOwnMemberships, ownAffiliateOverview, ownBankDetails, ownCommissionDays, ownCommissionLedger, sumCommissions, type StatementPayment, type CommissionStatus } from "@bukalaris/db";
import { storeLinks } from "@bukalaris/db/host";
import { FlagIcon, LandmarkIcon, LinkIcon, PlusIcon, StoreIcon, TicketIcon } from "lucide-react";
import { cn } from "cn";
import Link from "next/link";
import { applyToStoreAction, disputePaymentAction, respondPaymentAction } from "../actions";

export const metadata = { title: "Laporan & Toko — Portal Afiliasi" };

/** The home shows a few and links to the ledger (D-91). */
const LATEST = 5;
const MONTHS = 6;
const TREND_DAYS = 30;
/** The states of money that counts, in the order a commission goes through them, each with its own colour. */
const STATES = [["pending", "hold"], ["payable", "new"], ["paid", "ship"], ["confirmed", "done"], ["disputed", "stop"]] as const satisfies readonly (readonly [CommissionStatus, string])[];
const DAY = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Jakarta" });
const SAVED_LABEL: Record<string, string> = {
  applied_pending: "Pengajuan terkirim. Tunggu persetujuan penjual.",
  applied_active: "Langsung diterima di toko ini. Tautan promosi sudah bisa dibuat.",
  payment_confirmed: "Penerimaan pembayaran dikonfirmasi.",
  payment_disputed: "Sengketa tercatat dan bisa dilihat penjual.",
};

/** The store's own public addresses: its storefront and, when it published a number, WhatsApp. */
const StoreAddresses = ({ of: s, name }: { of: { slug: string; whatsapp: string | null }; name: string }) => (
  <span className="flex flex-wrap gap-x-4 text-xs font-normal">
    <a href={storeLinks(s.slug).storefront} target="_blank" rel="noopener noreferrer" aria-label={`Buka toko ${name}`} className={inlineLinkClass}>Buka toko</a>
    {s.whatsapp && <a href={`https://wa.me/${s.whatsapp}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${name}`} className={inlineLinkClass}>WhatsApp</a>}
  </span>
);

/** One transfer a seller recorded, or its reversal; the two answers stand under it while it waits for one. */
const Payment = ({ p, store }: { p: StatementPayment; store: string }) => (
  <li className="grid gap-3 py-4 first:pt-0 text-sm" data-testid={`aff-payment-${p.paymentId}`}>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="font-semibold [overflow-wrap:anywhere]">
          {store} ·{" "}
          {p.kind === "reversal" ? `Pembalikan #${p.paymentId} (untuk #${p.reversesPaymentId})` : `Pembayaran #${p.paymentId}`}
        </span>
        {p.reversedBy !== null && <StatusBadge label={`Dibatalkan (#${p.reversedBy})`} tone="outline" />}
        {p.response && (
          <StatusBadge
            label={portalOutcomeLabel[p.response.outcome] ?? p.response.outcome}
            tone={responseOutcomeTone[p.response.outcome] ?? "outline"}
            data-testid={`aff-payment-response-${p.paymentId}`}
          />
        )}
        {p.kind === "payment" && p.reversedBy === null && !p.response && (
          <StatusBadge label="Perlu ditanggapi" tone="warning" />
        )}
      </div>
      <span className="text-right font-semibold whitespace-nowrap tabular-nums">{rupiah(p.amountIdr)}</span>
    </div>
    <Facts
      columns={2}
      items={
        p.kind === "payment"
          ? [
              ["Metode & referensi", <span key="m">{paymentMethodLabel[p.method ?? ""] ?? p.method} · <span className="font-mono">{p.bankReference}</span></span>],
              ["Pengirim", `${p.payerBankCode} · ${p.payerAccountName}`],
              ["Rekening tujuan", <span key="p" className="font-mono">{p.payeeBankCode} {p.payeeAccountMasked}</span>],
              ["Waktu transfer", `${p.transferredAt ? tanggal(p.transferredAt) : "—"} · dicatat ${tanggal(p.recordedAt)}`],
              p.response
                ? ["Tanggapanmu", `${portalOutcomeLabel[p.response.outcome]} pada ${tanggal(p.response.at)}${p.response.reason ? ` — ${p.response.reason}` : ""}`]
                : null,
            ]
          : [
              ["Alasan pembalikan", p.reason],
              ["Dicatat", tanggal(p.recordedAt)],
            ]
      }
    />
    {p.kind === "payment" && p.reversedBy === null && !p.response && (
      <div className="flex flex-wrap items-center gap-2">
        <form action={respondPaymentAction} aria-label={`Konfirmasi pembayaran #${p.paymentId}`}>
          <CsrfField />
          <input type="hidden" name="paymentId" value={p.paymentId} />
          <input type="hidden" name="outcome" value="confirmed" />
          <ConfirmSubmit title={`Konfirmasi transfer ${rupiah(p.amountIdr)} diterima?`} message={`Referensi ${p.bankReference}. Tidak bisa diubah.`}>
            Konfirmasi diterima
          </ConfirmSubmit>
        </form>
        <AskButton
          danger
          action={disputePaymentAction.bind(null, p.paymentId)}
          label="Sengketakan"
          icon={<FlagIcon />}
          title={`Sengketakan pembayaran #${p.paymentId}?`}
          message="Sengketa tercatat dan dilihat penjual."
          ask={{ name: "reason", label: "Alasan sengketa", placeholder: "Misal: dana belum masuk atau nominal kurang", minLength: 3, maxLength: 300 }}
        />
      </div>
    )}
  </li>
);

export default async function AffiliateOverviewPage({ searchParams }: PageProps<"/affiliate">) {
  const s = await affiliateSession();
  if (!s) return toAffiliateLogin();
  if (!s.ctx.ok) return null; // the layout renders the denial notice
  const { affiliate } = s.ctx;
  const sp = await searchParams;
  const { error, saved } = sp;
  const savedKey = typeof saved === "string" ? saved : undefined;

  const [statement, ledger, days, memberships, notice, openStores, bank] = await Promise.all([
    ownAffiliateOverview(db(), affiliate.id),
    ownCommissionLedger(db(), affiliate.id, {}, { limit: LATEST }),
    ownCommissionDays(db(), affiliate.id, TREND_DAYS),
    listOwnMemberships(db(), affiliate.id),
    currentAffiliateTerms(db(), "notice"),
    listPublicAffiliateStores(),
    ownBankDetails(db(), affiliate.id),
  ]);

  const storeNames = new Map<number, string>();
  for (const m of memberships) storeNames.set(m.storeId, m.storeName);
  for (const st of statement.summary) storeNames.set(st.storeId, st.storeName);
  const joinedStoreIds = new Set(
    memberships.filter((m) => m.status === "active" || m.status === "pending").map((m) => m.storeId),
  );
  const eligibleStores = openStores.filter((st) => !joinedStoreIds.has(st.storeId));
  // A store named by a link that cannot be applied to leaves the choice open, never another store in its place.
  const preselected = sp.toko === undefined ? eligibleStores[0] : eligibleStores.find((st) => st.slug === sp.toko);
  const { figures } = ledger;
  /** What counts as income: everything but the cancelled. */
  const earned = (f: { month?: string; storeId?: number } = {}) => {
    const all = sumCommissions(figures, f), voided = sumCommissions(figures, { ...f, status: "void" });
    return { count: all.count - voided.count, idr: all.idr - voided.idr };
  };
  const months = [...new Set(figures.map((f) => f.month))].slice(0, MONTHS);
  const noticeParagraphs = notice.body.split("\n\n").filter(Boolean);
  // What needs the affiliate first (D-55): seller-recorded payments that wait for a confirmation or a dispute.
  const awaits = (p: (typeof statement.payments)[number]) => p.kind === "payment" && p.reversedBy === null && !p.response;
  const open = statement.payments.filter(awaits);
  const answered = statement.payments.filter((p) => !awaits(p));
  // One row per store: its membership, what it owes and what it has recorded so far.
  const owed = new Map(statement.summary.map((x) => [x.storeId, x]));
  const rows = [
    ...memberships.map((m) => ({ storeId: m.storeId, name: m.storeName, membership: m, sum: owed.get(m.storeId) })),
    ...statement.summary.filter((x) => !memberships.some((m) => m.storeId === x.storeId)).map((x) => ({ storeId: x.storeId, name: x.storeName, membership: undefined, sum: x })),
  ].map((x) => ({ ...x, earned: earned({ storeId: x.storeId }) })).sort((a, b) => (b.sum?.netOwedIdr ?? 0) - (a.sum?.netOwedIdr ?? 0) || b.earned.idr - a.earned.idr || a.name.localeCompare(b.name, "id"));
  const at = listPages("/affiliate", ["bayar", "riwayat", "koreksi", "anggota"], sp); // `toko` names the store a recruiting link brought along
  const payments = at("bayar", open, "aff-payments-heading");
  const history = at("riwayat", answered, "aff-history");
  const corrections = at("koreksi", statement.corrections, "aff-corrections-heading");
  const stores = at("anggota", rows, "aff-stores-heading");
  const contacts = new Map((await listPublicStoreContacts([...new Set([...stores.rows.map((x) => x.storeId), ...memberships.filter((m) => sp.panel === `toko-${m.membershipId}`).map((m) => m.storeId)])])).map((c) => [c.storeId, c]));
  const panelHref = (panel: string) => `/affiliate?${new URLSearchParams({ ...(stores.page > 1 && { anggota: String(stores.page) }), panel })}`;
  const storeOf = (id: number) => storeNames.get(id) ?? `Toko #${id}`;

  // One joined store beside the list: its rules, and the reason of the last decision (T-182).
  const shown = memberships.find((m) => sp.panel === `toko-${m.membershipId}`);
  const shownRules = shown && {
    ...(await affiliateProgrammeLimits(db())),
    store: openStores.find((st) => st.storeId === shown.storeId),
    special: (await listPublicStoreProducts(shown.storeId)).filter((p) => p.special),
    sum: owed.get(shown.storeId),
  };

  const tiles = [
    open.length > 0 && { key: "payments", label: "Pembayaran belum ditanggapi", action: "Tanggapi", href: "#aff-payments-heading", count: open.length, note: `${rupiah(open.reduce((n, p) => n + p.amountIdr, 0))} dari ${[...new Set(open.map((p) => storeOf(p.storeId)))].slice(0, 2).join(", ")}${new Set(open.map((p) => p.storeId)).size > 2 ? ", dan lainnya" : ""}` },
    !bank && { key: "bank", label: "Rekening penerima", action: "Isi rekening", href: "/affiliate/profile#profile-bank-heading", count: 1, value: "Isi rekening", note: "Penjual membayar ke rekening ini." },
    { key: "arrears", label: "Toko menunggak komisi", action: "Lihat", href: "#aff-stores-heading", count: statement.summary.filter((x) => x.inArrears).length },
    { key: "pending", label: "Menunggu persetujuan toko", action: "Lihat", href: "#aff-stores-heading", count: memberships.filter((m) => m.status === "pending").length },
  ].filter((t) => !!t && t.count > 0) as ActionTile[];

  return (
    <section className="grid gap-6">
      <HomeBand
        title={`Halo, ${affiliate.displayName}`}
        note={<>{DAY.format(new Date())} · {open.length > 0 ? <strong className="font-semibold text-foreground">{angka(open.length)} pembayaran perlu ditanggapi</strong> : "semua pembayaran sudah ditanggapi"}</>}
        shortcuts={[
          { href: "/affiliate/links#new-link-heading", label: "Buat tautan", icon: <LinkIcon /> },
          { href: "/affiliate/links#codes-heading", label: "Buat kode", icon: <TicketIcon /> },
          ...(affiliate.status === "active" ? [{ href: "/affiliate?panel=ajukan", label: "Ajukan ke toko", icon: <StoreIcon /> }] : []),
          { href: "/affiliate/profile#profile-bank-heading", label: bank ? "Ganti rekening" : "Isi rekening", icon: <LandmarkIcon /> },
        ]}
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      {affiliate.status !== "active" && (
        <aside role="alert" className="grid gap-1 rounded-lg bg-danger-soft px-4 py-3 text-sm text-destructive">
          <p className="font-semibold">Status akun afiliasi: {affiliateAccountStatusLabel[affiliate.status] ?? affiliate.status}.</p>
          {affiliate.statusReason && <p>Alasan: {affiliate.statusReason}</p>}
          <p className="text-xs">Tautan, kode, dan pengajuan baru berhenti sementara. Komisi yang sudah tercatat tetap ada.</p>
        </aside>
      )}

      {tiles.length > 0 && <div data-testid="affiliate-todo"><ActionTiles items={tiles} /></div>}

      {open.length > 0 && (
        <ConsoleSection id="aff-payments-heading" title="Pembayaran belum ditanggapi" data-testid="affiliate-payments-section">
          <ul className="divide-y">{payments.rows.map((p) => <Payment key={p.paymentId} p={p} store={storeOf(p.storeId)} />)}</ul>
          <Pager page={payments.page} pages={payments.pages} total={payments.total} noun="pembayaran" name="pembayaran" href={payments.href} />
        </ConsoleSection>
      )}

      {figures.length > 0 && (
        <StageRibbon
          id="aff-states-heading"
          title="Perjalanan komisi"
          data-testid="affiliate-states-section"
          stages={STATES.map(([status, hue]) => ({ status, hue, ...sumCommissions(figures, { status }) })).filter((x) => x.status !== "disputed" || x.count > 0).map((x) => ({
            key: x.status, hue: x.hue, label: portalCommissionLabel[x.status]!, value: rupiah(x.idr), quiet: x.count === 0, note: `${angka(x.count)} pesanan`, href: ledgerHref({ status: x.status }),
          }))}
        />
      )}

      {figures.length > 0 && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <ConsoleSection id="aff-trend-heading" title={`Komisi ${TREND_DAYS} hari terakhir`} action={<ShowNumbers />} data-testid="affiliate-trend-section">
            <TrendChart
              now={new Date()}
              compare={false}
              series={{
                granularity: "day",
                keys: days.map((d) => d.day),
                series: [
                  { key: "idr", label: "Komisi", unit: "rupiah", values: days.map((d) => d.idr), total: days.reduce((n, d) => n + d.idr, 0) },
                  { key: "count", label: "Pesanan", unit: "angka", values: days.map((d) => d.count), total: days.reduce((n, d) => n + d.count, 0) },
                ],
              }}
            />
          </ConsoleSection>
          <ConsoleSection
            id="aff-latest-heading"
            title="Komisi terbaru"
            className="text-sm"
            action={<Link href="/affiliate/commissions" className={inlineLinkClass}>Semua komisi</Link>}
            data-testid="affiliate-latest-section"
          >
            <ul className="-mx-2">
              {ledger.rows.map((l) => (
                <li key={l.commissionId} className={cn("relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-lg px-2 py-2 transition-colors hover:bg-muted", l.status === "void" && "text-muted-foreground")}>
                  <Link href={panelHref(`komisi-${l.commissionId}`)} scroll={false} className="min-w-0 truncate font-medium underline-offset-4 after:absolute after:inset-0 hover:underline">{l.storeName}</Link>
                  <span className="text-right tabular-nums"><CommissionAmount line={l} /></span>
                  <span className="text-xs text-muted-foreground">#{l.commissionId} · {tanggalSaja(l.createdAt)}</span>
                  <span className="justify-self-end"><StatusBadge label={portalCommissionLabel[l.status] ?? l.status} tone={commissionStatusTone[l.status] ?? "outline"} /></span>
                </li>
              ))}
            </ul>
          </ConsoleSection>
        </div>
      )}

      <div className={figures.length > 0 ? "grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : undefined}>
      <ConsoleSection
        id="aff-stores-heading"
        title="Toko"
        className="text-sm"
        action={affiliate.status === "active" && (
          <SidePanel name="ajukan" title="Ajukan ke toko" wide trigger={<><PlusIcon data-icon="inline-start" aria-hidden />Ajukan ke toko</>}>
            <form action={applyToStoreAction} className={panelFormClass} aria-label="Ajukan bergabung ke toko" data-testid="apply-store-form">
              <PanelBody>
                <CsrfField />
                <input type="hidden" name="noticeVersion" value={notice.version} />
                <div className="grid content-start gap-2">
                  <Label htmlFor="apply-store-select">Pilih toko yang membuka program</Label>
                  <NativeSelect id="apply-store-select" name="storeId" required defaultValue={String(preselected?.storeId ?? "")}>
                    <option value="">{eligibleStores.length > 0 ? "— Pilih toko —" : "Tidak ada toko baru di daftar"}</option>
                    {eligibleStores.map((st) => (
                      <option key={st.storeId} value={st.storeId}>
                        {st.name} ({st.slug}) · standar {rateLabel(st.defaultRateBps)}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="grid content-start gap-2">
                  <Label htmlFor="apply-channels">Kanal promosi, pisahkan dengan koma (opsional)</Label>
                  <Input id="apply-channels" name="channels" placeholder="Instagram @akun, TikTok @akun, YouTube" maxLength={500} />
                </div>
                <div className="grid content-start gap-2">
                  <Label htmlFor="apply-note">Catatan pengajuan untuk penjual (opsional)</Label>
                  <Textarea id="apply-note" name="note" rows={2} maxLength={500} aria-describedby="apply-note-help" />
                  <p id="apply-note-help" className="text-xs text-muted-foreground">Jangan tulis nomor HP atau email.</p>
                </div>
                <div className="grid gap-2 text-sm leading-relaxed" data-testid="affiliate-notice-box">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{notice.title} · Versi {notice.version}</span>
                    {notice.isDraft && <StatusBadge label="Draf" tone="warning" />}
                  </div>
                  {noticeParagraphs.map((p, i) => (
                    <p key={i} className="max-w-prose whitespace-pre-line">{p}</p>
                  ))}
                </div>
                <label className="flex min-h-11 items-start gap-2.5 sm:min-h-6">
                  <Checkbox name="noticeAgreed" required className="mt-0.5" />
                  <span>Saya telah membaca dan menyetujui pemberitahuan afiliator versi {notice.version} di atas, termasuk bahwa komisi dibayarkan langsung oleh penjual toko.</span>
                </label>
              </PanelBody>
              <PanelFooter><SubmitButton pendingText="Mengajukan…">Ajukan bergabung ke toko</SubmitButton></PanelFooter>
            </form>
          </SidePanel>
        )}
        data-testid="affiliate-memberships-section"
      >
        {rows.length === 0 ? (
          <EmptyState pose="money" title="Belum bergabung ke toko mana pun">Ajukan ke toko, lalu bagikan tautan atau kodemu.</EmptyState>
        ) : (
          <Table cards aria-label="Toko dan komisinya">
            <TableHeader>
              <TableRow>
                <TableHead>Toko</TableHead>
                <TableHead>Keadaan</TableHead>
                <TableHead numeric>Komisi</TableHead>
                <TableHead numeric>Pembayaran berikutnya</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stores.rows.map((x) => {
                const contact = contacts.get(x.storeId), m = x.membership, href = m && panelHref(`toko-${m.membershipId}`);
                return (
                  <TableRow key={x.storeId} data-testid={`own-membership-${x.storeId}`} current={!!m && m === shown} {...(href && { href })}>
                    <TableCell place="name" className="font-medium">{href ? <Link href={href} scroll={false} className="underline-offset-4 hover:underline">{x.name}</Link> : x.name}{contact && <StoreAddresses of={contact} name={x.name} />}</TableCell>
                    <TableCell place="state" className="whitespace-normal">
                      <span className="flex flex-wrap gap-1.5">
                        {m && <StatusBadge label={membershipStatusLabel[m.status] ?? m.status} tone={membershipStatusTone[m.status] ?? "outline"} />}
                        {x.sum?.frozen && <StatusBadge label="Program dibekukan" tone="destructive" data-testid={`aff-frozen-${x.storeId}`} />}
                        {x.sum?.inArrears && <StatusBadge label={`Menunggak ${angka(x.sum.oldestPayableAgeDays ?? 0)} hari`} tone="destructive" data-testid={`aff-arrears-${x.storeId}`} />}
                      </span>
                    </TableCell>
                    <TableCell place="amount" numeric className={cn(x.earned.count > 0 ? "font-medium" : "text-muted-foreground")}>{x.earned.count > 0 ? rupiah(x.earned.idr) : "—"}</TableCell>
                    <TableCell place="fact" numeric className="max-sm:text-left max-sm:text-xs max-sm:text-muted-foreground">{x.sum && x.sum.netOwedIdr !== 0 ? <><span className="sm:hidden">Pembayaran berikutnya </span>{rupiah(x.sum.netOwedIdr)}</> : <span className="text-muted-foreground max-sm:hidden">—</span>}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            {figures.length > 0 && (
              <TableFooter className="bg-transparent max-sm:block" data-testid="aff-stores-total">
                <TableRow className="hover:bg-transparent max-sm:flex max-sm:items-baseline max-sm:justify-between">
                  <TableCell colSpan={2}>Total {angka(earned().count)} komisi</TableCell>
                  <TableCell numeric className="font-semibold">{rupiah(earned().idr)}</TableCell>
                  <TableCell numeric className="font-semibold max-sm:hidden">{rupiah(statement.summary.reduce((n, x) => n + x.netOwedIdr, 0))}</TableCell>
                </TableRow>
              </TableFooter>
            )}
          </Table>
        )}
        <Pager page={stores.page} pages={stores.pages} total={stores.total} noun="toko" name="keanggotaan toko" href={stores.href} />
      </ConsoleSection>
      {figures.length > 0 && (
          <ConsoleSection id="aff-months-heading" title="Komisi per bulan" className="text-sm" data-testid="affiliate-months-section">
            <ul className="-mx-2">
              {months.map((month) => {
                const total = earned({ month });
                const parts = STATES.map(([status]) => [portalCommissionLabel[status]!, sumCommissions(figures, { month, status }).idr] as const).filter(([, idr]) => idr > 0);
                return (
                  <li key={month} className="relative grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 rounded-lg px-2 py-2 transition-colors hover:bg-muted" data-testid={`aff-month-${month}`}>
                    <Link href={ledgerHref({ month })} className="font-medium underline-offset-4 after:absolute after:inset-0 hover:underline">{bulanTahun(month)}</Link>
                    <span className="text-right font-medium tabular-nums">{rupiah(total.idr)}</span>
                    <span className="col-span-2 text-xs text-muted-foreground tabular-nums">{[`${angka(total.count)} komisi`, ...parts.map(([label, idr]) => `${label} ${rupiah(idr)}`)].join(" · ")}</span>
                  </li>
                );
              })}
            </ul>
            {new Set(figures.map((f) => f.month)).size > MONTHS && <p className="text-xs text-muted-foreground">{MONTHS} bulan terakhir yang ada komisinya.</p>}
          </ConsoleSection>
      )}
      </div>

      {(answered.length > 0 || statement.corrections.length > 0) && (
        <Panel className="gap-1">
          {answered.length > 0 && (
            <div id="aff-history" className="scroll-mt-24">
              <Disclosure title="Riwayat pembayaran" meta={angka(answered.length)} open={savedKey?.startsWith("payment_") || !!sp.riwayat}>
                <ul className="divide-y">{history.rows.map((p) => <Payment key={p.paymentId} p={p} store={storeOf(p.storeId)} />)}</ul>
                <Pager page={history.page} pages={history.pages} total={history.total} noun="pembayaran" name="riwayat pembayaran" href={history.href} />
              </Disclosure>
            </div>
          )}
          {statement.corrections.length > 0 && (
            <div id="aff-corrections-heading" className="scroll-mt-24" data-testid="affiliate-corrections-section">
              <Disclosure title="Koreksi komisi" meta={angka(statement.corrections.length)} open={!!sp.koreksi}>
                <ul className="divide-y">
                  {corrections.rows.map((k) => (
                    <li key={k.correctionId} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 py-3">
                      <span className="font-medium">Koreksi #{k.correctionId} · {storeOf(k.storeId)}</span>
                      <span className={cn("text-right font-medium tabular-nums", k.amountIdr < 0 && "text-destructive")}>{rupiah(k.amountIdr)}</span>
                      <span className="col-span-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{k.reason} · {k.paymentId !== null ? `masuk pembayaran #${k.paymentId}` : "masuk pembayaran berikutnya"}</span>
                    </li>
                  ))}
                </ul>
                <Pager page={corrections.page} pages={corrections.pages} total={corrections.total} noun="koreksi" name="koreksi" href={corrections.href} />
              </Disclosure>
            </div>
          )}
        </Panel>
      )}

      <p role="note" data-testid="affiliate-seller-pays-notice" className="text-sm text-muted-foreground">
        {SELLER_PAYS_DISCLOSURE}
      </p>
      <CommissionPanel affiliateId={affiliate.id} panel={sp.panel} rows={ledger.rows} />
      {shown && shownRules && (
        <SidePanel name={`toko-${shown.membershipId}`} title={shown.storeName}>
          <PanelBody className="text-sm" data-testid="membership-panel">
            <Facts
              items={[
                ["Status", <StatusBadge key="s" label={membershipStatusLabel[shown.status] ?? shown.status} tone={membershipStatusTone[shown.status] ?? "outline"} />],
                ["Alamat toko", <span key="u" className="grid gap-1"><span className="font-mono text-xs">{shown.storeSlug}</span>{contacts.has(shown.storeId) && <StoreAddresses of={contacts.get(shown.storeId)!} name={shown.storeName} />}</span>],
                ["Diajukan", `${tanggal(shown.createdAt)}${shown.reviewedAt ? ` · ditinjau ${tanggal(shown.reviewedAt)}` : ""}`],
                shown.reason ? ["Alasan dari toko", <span key="r" className="whitespace-pre-line" data-testid="membership-reason">{shown.reason}</span>] : null,
                ["Komisi standar", shownRules.store ? (shownRules.store.defaultRateBps === null ? "Tidak ada" : rateLabel(shownRules.store.defaultRateBps)) : "Program toko sedang tutup"],
                ["Siap dibayar", shownRules.holdDays === 0 ? "Begitu pesanan diterima" : `${angka(shownRules.holdDays)} hari setelah pesanan diterima`],
                ["Klik berlaku", `${angka(shownRules.windowDays)} hari`],
              ]}
            />
            {shownRules.sum && <CommissionSummary s={shownRules.sum} labels={portalCommissionLabel} href={(status) => ledgerHref({ status, storeId: shownRules.sum!.storeId })} />}
            {shownRules.special.length > 0 && (
              <div className="grid gap-1">
                <h3 className="font-semibold">Tarif khusus</h3>
                <ul className="divide-y">
                  {shownRules.special.map((p) => (
                    <li key={p.productId} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 py-2">
                      <span className="min-w-0 [overflow-wrap:anywhere]">{p.productTitle}</span>
                      <span className="text-right font-medium tabular-nums">{rateLabel(p.rateBps)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </PanelBody>
        </SidePanel>
      )}
    </section>
  );
}
