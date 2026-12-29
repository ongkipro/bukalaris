import { Pager } from "@/components/pager";
import { pageOf, parsePage } from "@/lib/paging";
import { AskButton } from "@/components/ask-button";
import { CopyButton } from "@/components/copy-button";
import { ConsoleSection, Facts, KpiStrip, Panel } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Streamed } from "@/components/route-loading";
import { RowMenu } from "@/components/row-menu";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  joinPath,
  membershipStatusLabel,
  membershipStatusTone,
  offerStatusLabel,
  offerStatusTone,
  rateLabel,
} from "@/lib/affiliate";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggal } from "@/lib/format";
import {
  affiliateSettings,
  can,
  listBlocks,
  listMemberships,
  listOffers,
  listProducts,
  sellerAffiliateFreezeStatus,
  sellerAffiliateStatement,
  sellerAffiliateTermsStatus,
  type SellerScope,
} from "@bukalaris/db";
import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { BanIcon, PauseIcon, PlayIcon, UserCheckIcon } from "lucide-react";
import Link from "next/link";
import { Disclosure } from "@/components/disclosure";
import {
  acceptAffiliateTermsAction,
  blockAffiliateAction,
  decideMembershipAction,
  optInOfferAction,
  saveAffiliatePolicyAction,
  setOfferRateAction,
  setOfferStatusAction,
  unblockAffiliateAction,
} from "./actions";

export const metadata = { title: "Afiliasi — Bukalaris" };

const SAVED_LABEL: Record<string, string> = {
  terms: "Persetujuan syarat program afiliasi dicatat.",
  policy: "Pengaturan program afiliasi disimpan.",
  offer_saved: "Aturan tarif produk disimpan.",
  offer_rate: "Tarif khusus produk diperbarui.",
  offer_status: "Status penawaran produk diperbarui.",
  member_active: "Keanggotaan afiliator diaktifkan.",
  member_rejected: "Pengajuan afiliator ditolak.",
  member_suspended: "Keanggotaan afiliator ditangguhkan.",
  member_blocked: "Afiliator diblokir dari tokomu.",
  member_unblocked: "Blokir dibuka.",
};

type Tab = "program" | "afiliator" | "tagihan";
const parseTab = (raw: string | string[] | undefined): Tab =>
  raw === "program" || raw === "tagihan" ? raw : "afiliator";

const MEMBER_ORDER: Record<string, number> = { pending: 0, active: 1, suspended: 2, rejected: 3 };

/** The badge of one member; for the owner it is the menu that changes it (D-92). An application is answered with its two buttons; blocking is here for every status. */
function MemberStatus({ m, write, blocked }: { m: Awaited<ReturnType<typeof listMemberships>>[number]; write: boolean; blocked: boolean }) {
  const label = blocked ? "Diblokir" : (membershipStatusLabel[m.status] ?? m.status);
  const badge = <StatusBadge label={label} tone={blocked ? "destructive" : (membershipStatusTone[m.status] ?? "outline")} data-testid={`membership-status-${m.membershipId}`} />;
  if (!write) return badge;
  return (
    <RowMenu
      label={`Ubah status ${m.displayName}: ${label}`}
      status={badge}
      items={blocked ? [{ label: "Buka blokir", icon: <UserCheckIcon />, action: unblockAffiliateAction.bind(null, m.affiliateId) }] : [
        ...(m.status !== "active" && m.status !== "suspended" ? [] : [m.status === "suspended"
          ? { label: "Aktifkan kembali", icon: <UserCheckIcon />, action: decideMembershipAction.bind(null, m.membershipId, "active") }
          : {
              label: "Tangguhkan",
              icon: <BanIcon />,
              danger: true,
              action: decideMembershipAction.bind(null, m.membershipId, "suspended"),
              confirm: {
                title: `Tangguhkan ${m.displayName}?`,
                message: "Komisi dari pesanan baru berhenti; yang sudah tercatat tetap harus dibayar.",
                ask: { name: "reason", label: "Alasan penangguhan (dibaca afiliator)", placeholder: "Alasan singkat", minLength: 1, maxLength: 300 },
              },
            }]),
        {
          label: "Blokir dari toko",
          icon: <BanIcon />,
          danger: true,
          action: blockAffiliateAction.bind(null, m.affiliateId),
          confirm: {
            title: `Blokir ${m.displayName} dari tokomu?`,
            message: "Tautan dan kodenya berhenti di tokomu dan ia tidak bisa mengajukan lagi. Komisi yang sudah tercatat tetap harus dibayar.",
            ask: { name: "reason", label: "Alasan (hanya untuk catatan tokomu)", placeholder: "Alasan singkat", minLength: 1, maxLength: 300 },
          },
        },
      ]}
    />
  );
}

export default async function SellerAffiliatesPage({ searchParams }: PageProps<"/seller/affiliates">) {
  const scope = await sellerScope();
  const query = await searchParams;
  const { error, saved } = query;
  const savedKey = typeof saved === "string" ? saved : undefined;
  const settings = await affiliateSettings(scope);
  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader
        title="Program afiliasi toko"
        badge={
          <StatusBadge
            label={settings.participation === "open" ? "Program aktif" : "Program nonaktif"}
            tone={settings.participation === "open" ? "success" : "secondary"}
            data-testid="programme-status-badge"
          />
        }
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />
      <Streamed shape="list">{programme(scope, settings, query)}</Streamed>
    </section>
  );
}

async function programme(scope: SellerScope, settings: Awaited<ReturnType<typeof affiliateSettings>>, { tab: rawTab, page: rawPage }: Awaited<PageProps<"/seller/affiliates">["searchParams"]>) {
  const tab = parseTab(rawTab);
  const canOffers = can(scope, "affiliate.offers.manage");
  const canMembers = can(scope, "affiliate.blocks.manage");
  const canPay = can(scope, "affiliate.payments.manage");

  const [terms, freeze, offers, products, rawMemberships, statement, blocks] = await Promise.all([
    sellerAffiliateTermsStatus(scope),
    sellerAffiliateFreezeStatus(scope),
    listOffers(scope),
    listProducts(scope),
    listMemberships(scope),
    sellerAffiliateStatement(scope),
    listBlocks(scope),
  ]);
  const blocked = new Map(blocks.map((b) => [b.affiliateId, b]));

  const memberships = [...rawMemberships].sort((a, b) => (MEMBER_ORDER[a.status] ?? 9) - (MEMBER_ORDER[b.status] ?? 9) || a.membershipId - b.membershipId);
  const members = pageOf(memberships, parsePage(rawPage));
  const bills = pageOf(statement.summary, parsePage(rawPage));
  const firstToPay = bills.rows.find((s) => s.payable.count > 0);
  const rules = pageOf(offers, parsePage(rawPage));
  const toPage = (n: number) => { const query = new URLSearchParams({ ...(tab !== "afiliator" && { tab }), ...(n > 1 && { page: String(n) }) }); return `/seller/affiliates${query.size ? `?${query}` : ""}`; };
  const activeProducts = products.filter((p) => p.status === "active");
  const offeredIds = new Set(offers.map((o) => o.productId));
  const addableProducts = activeProducts.filter((p) => !offeredIds.has(p.id));
  const defaultPercent = settings.defaultRateBps === null ? "" : String(settings.defaultRateBps / 100);
  const totalOwed = statement.summary.reduce((acc, s) => acc + s.netOwedIdr, 0);
  const arrearsCount = statement.summary.filter((s) => s.inArrears).length;
  // Without any rate every order earns 0 (`effectiveOfferRate`), so there is nothing to recruit for yet.
  const paysCommission = settings.defaultRateBps !== null || offers.some((o) => o.status === "active" && o.rateBps !== null && activeProducts.some((p) => p.id === o.productId));
  const joinUrl = `${surfaceOriginsFromEnv().affiliateOrigin}${joinPath(scope.storeSlug)}`;
  const termsText = (
    <div className="grid max-w-prose gap-2 text-sm leading-relaxed">
      {terms.current.body.split("\n\n").filter(Boolean).map((p, i) => (
        <p key={i} className="whitespace-pre-line">{p}</p>
      ))}
    </div>
  );

  return (
    <>
      {freeze.frozen && (
        <aside role="alert" data-testid="programme-frozen-banner" className="grid gap-1 rounded-lg bg-danger-soft px-4 py-3 text-sm text-destructive">
          <p className="font-semibold">Program afiliasi toko ini sedang dibekukan oleh Bukalaris.</p>
          <p>Alasan: {freeze.reason}{freeze.frozenAt ? ` · sejak ${tanggal(freeze.frozenAt)}` : ""}.</p>
          <p className="text-xs">Pendaftaran dan komisi baru berhenti; komisi yang sudah ada tetap harus dibayar.</p>
        </aside>
      )}

      <p role="note" data-testid="seller-pays-note" className="text-sm text-muted-foreground">
        Komisi kamu bayar langsung ke afiliator. Bukalaris tidak memegang uangnya.
      </p>

      <FilterTabs<Tab>
        label="Bagian afiliasi"
        current={tab}
        items={[
          { value: "afiliator", label: "Afiliator", href: "/seller/affiliates" },
          { value: "tagihan", label: "Komisi", href: "/seller/affiliates?tab=tagihan" },
          { value: "program", label: "Program", href: "/seller/affiliates?tab=program" },
        ]}
      />

      {tab === "program" && (
        <>
          {settings.participation === "open" && !freeze.frozen && (
            <ConsoleSection
              id="aff-recruit-heading"
              title="Ajak afiliator"
              split
              description={paysCommission ? "Kirim tautan ini ke calon afiliator." : undefined}
              className="text-sm"
              data-testid="affiliate-recruit-section"
            >
              {paysCommission ? (
                <>
                  <code className="w-fit max-w-full rounded bg-canvas px-2 py-1 text-xs break-all" data-testid="affiliate-recruit-url">{joinUrl}</code>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(`Yuk jadi afiliator ${scope.storeName}. Lihat komisinya dan daftar di sini: ${joinUrl}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={buttonVariants({ variant: "outline" })}
                    >
                      Kirim lewat WhatsApp
                    </a>
                    <CopyButton value={joinUrl} label="tautan ajakan afiliator" />
                  </div>
                </>
              ) : (
                <p data-testid="affiliate-recruit-no-rate">
                  Belum ada produk yang memberi komisi. <a href="#aff-policy-heading" className="inline-flex min-h-6 items-center font-medium text-primary underline-offset-4 hover:underline">Isi tarif komisi</a> dulu, baru ajak afiliator.
                </p>
              )}
            </ConsoleSection>
          )}

          <ConsoleSection
            id="aff-terms-heading"
            title={<>{terms.current.title} · Versi {terms.current.version}</>}
            split
            action={
              <span className="flex flex-wrap gap-1.5">
                {terms.current.isDraft && <StatusBadge label="Draf" tone="warning" data-testid="aff-terms-draft" />}
                <StatusBadge
                  label={terms.acceptedCurrent ? `Disetujui (v${terms.current.version})` : "Belum disetujui"}
                  tone={terms.acceptedCurrent ? "success" : "warning"}
                  data-testid="aff-terms-status"
                />
              </span>
            }
            className="text-sm"
            data-testid="affiliate-terms-section"
          >
            {terms.acceptedCurrent ? (
              <div className="grid gap-2">
                <p className="text-xs text-muted-foreground" data-testid="aff-terms-accepted">
                  Disetujui pemilik toko pada {tanggal(terms.acceptedAt!)}.
                </p>
                <Disclosure title="Baca syarat program">{termsText}</Disclosure>
              </div>
            ) : (
              <div className="grid gap-4">
                {termsText}
                {canOffers ? (
                  <form action={acceptAffiliateTermsAction} className="grid gap-3" aria-label="Setujui syarat program afiliasi">
                    <CsrfField />
                    <input type="hidden" name="version" value={terms.current.version} />
                    <label className="flex min-h-11 items-start gap-2.5 sm:min-h-6">
                      <Checkbox name="agreed" required className="mt-0.5" />
                      <span>Saya membaca dan menyetujui syarat program afiliasi versi {terms.current.version} di atas.</span>
                    </label>
                    <SubmitButton className="sm:justify-self-start" pendingText="Menyimpan…">Setujui syarat program</SubmitButton>
                  </form>
                ) : (
                  <p className="text-xs text-muted-foreground">Hanya pemilik toko yang bisa menyetujui syarat program.</p>
                )}
              </div>
            )}
          </ConsoleSection>

          <ConsoleSection
            id="aff-policy-heading"
            title="Pengaturan program dan tarif standar"
            split
            description={"Komisi dihitung dari harga barang bersih, di luar ongkir dan biaya layanan."}
            className="text-sm"
            data-testid="affiliate-policy-section"
          >
            {canOffers ? (
              <form action={saveAffiliatePolicyAction} className="grid gap-4 sm:grid-cols-2" aria-label="Pengaturan program afiliasi">
                <CsrfField />
                <div className="grid content-start gap-2">
                  <Label htmlFor="aff-participation">Status program</Label>
                  <NativeSelect key={settings.participation} id="aff-participation" name="participation" defaultValue={settings.participation}>
                    <option value="closed">Nonaktif (tidak menerima pengajuan atau komisi baru)</option>
                    <option value="open">Aktif (menerima pengajuan dan komisi)</option>
                  </NativeSelect>
                </div>
                <div className="grid content-start gap-2">
                  <Label htmlFor="aff-default-rate">Tarif komisi standar (%)</Label>
                  <Input
                    id="aff-default-rate"
                    name="defaultRatePercent"
                    type="text"
                    inputMode="decimal"
                    defaultValue={defaultPercent}
                    placeholder="Misal 10"
                    aria-describedby="aff-rate-help"
                  />
                  <p id="aff-rate-help" className="text-xs text-muted-foreground">
                    Bisa {settings.bounds.minRateBps / 100}%–{settings.bounds.maxRateBps / 100}%. Tidak mengubah pesanan lama.
                  </p>
                </div>
                <label className="flex min-h-11 items-start gap-2.5 sm:col-span-2 sm:min-h-6">
                  <Checkbox name="autoApprove" defaultChecked={settings.autoApprove} className="mt-0.5" />
                  <span>Setujui pendaftar baru otomatis (yang pernah ditolak tetap ditinjau dulu)</span>
                </label>
                <SubmitButton className="sm:justify-self-start" pendingText="Menyimpan…">Simpan pengaturan program</SubmitButton>
              </form>
            ) : (
              <Facts
                columns={2}
                items={[
                  ["Tarif standar", <span key="r" className="tabular-nums">{rateLabel(settings.defaultRateBps)}</span>],
                  ["Persetujuan otomatis", settings.autoApprove ? "Aktif" : "Manual"],
                ]}
              />
            )}
          </ConsoleSection>

          <ConsoleSection
            id="aff-offers-heading"
            title="Tarif khusus dan pengecualian per produk"
            split
            description={`Produk lain mengikuti tarif standar (${rateLabel(settings.defaultRateBps)}).`}
            className="text-sm"
            data-testid="seller-offers-section"
          >
            {canOffers && addableProducts.length > 0 && (
              <form action={optInOfferAction} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-end" aria-label="Tambah aturan tarif produk">
                <CsrfField />
                <div className="grid content-start gap-2">
                  <Label htmlFor="offer-product">Produk aktif</Label>
                  <NativeSelect id="offer-product" name="productId" required>
                    {addableProducts.map((p) => (
                      <option key={p.id} value={p.id}>{p.title}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="grid content-start gap-2">
                  <Label htmlFor="offer-rate">Tarif khusus (%)</Label>
                  <Input id="offer-rate" name="ratePercent" type="text" inputMode="decimal" placeholder="Kosong = standar" />
                </div>
                <SubmitButton variant="outline" pendingText="Menyimpan…">Simpan aturan</SubmitButton>
              </form>
            )}
            {offers.length === 0 ? (
              <p className="text-muted-foreground">Belum ada aturan khusus.</p>
            ) : (
              <ul className="divide-y">
                {rules.rows.map((o) => (
                  <li key={o.id} className="grid gap-3 py-3" data-testid={`offer-${o.id}`}>
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                      <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{o.productTitle}</span>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-muted-foreground tabular-nums">
                          Tarif: {o.rateBps === null ? `Standar (${rateLabel(settings.defaultRateBps)})` : rateLabel(o.rateBps)}
                        </span>
                        {canOffers ? (
                          <RowMenu
                            label={`Ubah status aturan ${o.productTitle}: ${offerStatusLabel[o.status] ?? o.status}`}
                            status={<StatusBadge label={offerStatusLabel[o.status] ?? o.status} tone={offerStatusTone[o.status] ?? "outline"} />}
                            items={[
                              o.status === "active"
                                ? { label: "Kecualikan (jeda)", icon: <PauseIcon />, action: setOfferStatusAction, fields: { offerId: String(o.id), status: "paused" } }
                                : { label: "Aktifkan kembali", icon: <PlayIcon />, action: setOfferStatusAction, fields: { offerId: String(o.id), status: "active" } },
                            ]}
                          />
                        ) : (
                          <StatusBadge label={offerStatusLabel[o.status] ?? o.status} tone={offerStatusTone[o.status] ?? "outline"} />
                        )}
                      </span>
                    </div>
                    {canOffers && (
                        <form action={setOfferRateAction} className="flex flex-wrap items-end gap-2" aria-label={`Ubah tarif ${o.productTitle}`}>
                          <CsrfField />
                          <input type="hidden" name="offerId" value={o.id} />
                          <div className="grid gap-1.5">
                            <Label htmlFor={`rate-${o.id}`}>Tarif (%)</Label>
                            <Input id={`rate-${o.id}`} name="ratePercent" type="text" inputMode="decimal" defaultValue={o.rateBps === null ? "" : String(o.rateBps / 100)} placeholder="Standar" className="w-28" />
                          </div>
                          <SubmitButton variant="outline" size="sm" className="max-sm:h-11" pendingText="Menyimpan…">Ubah tarif</SubmitButton>
                        </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <Pager page={rules.page} pages={rules.pages} total={rules.total} noun="aturan produk" href={(n) => `${toPage(n)}#aff-offers-heading`} />
          </ConsoleSection>
        </>
      )}

      {/* Pendaftar & anggota afiliasi (C-A4 fields only: displayName, channels, note, status) */}
      {tab === "afiliator" && (
        <section aria-labelledby="aff-members-heading" className="grid gap-4" data-testid="seller-memberships-section">
          <h2 id="aff-members-heading" className="sr-only">Pendaftar dan anggota afiliasi</h2>
          {memberships.length === 0 ? (
            <EmptyState
              pose="people"
              title="Belum ada pendaftar afiliasi"
              action={<Link href="/seller/affiliates?tab=program" className={buttonVariants()}>{settings.participation === "open" ? "Ajak afiliator" : "Aktifkan program"}</Link>}
            />
          ) : (
            <Panel>
            <ul className="divide-y">
              {members.rows.map((m) => (
                <li key={m.membershipId} className="grid gap-3 py-4 text-sm first:pt-0 last:pb-0" data-testid={`membership-${m.membershipId}`}>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Link href={`/seller/affiliates/${m.affiliateId}`} className="inline-flex min-h-6 min-w-0 items-center font-semibold underline-offset-4 [overflow-wrap:anywhere] hover:underline max-sm:min-h-11">{m.displayName}</Link>
                    <MemberStatus m={m} write={canMembers} blocked={blocked.has(m.affiliateId)} />
                  </div>
                  <Facts
                    columns={2}
                    items={[
                      ["Kanal promosi", m.channels.length > 0 ? m.channels.join(", ") : "—"],
                      m.applicationNote ? ["Catatan pengajuan", m.applicationNote] : null,
                      ["Diajukan", `${tanggal(m.appliedAt)}${m.reviewedAt ? ` · ditinjau ${tanggal(m.reviewedAt)}` : ""}`],
                      m.statusReason ? ["Alasan status", m.statusReason] : null,
                      blocked.has(m.affiliateId) && ["Alasan blokir", `${blocked.get(m.affiliateId)!.reason} (${tanggal(blocked.get(m.affiliateId)!.blockedAt)})`],
                    ]}
                  />
                  {canMembers && m.status === "pending" && !blocked.has(m.affiliateId) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <form action={decideMembershipAction.bind(null, m.membershipId, "active")} aria-label={`Setujui ${m.displayName}`}>
                        <CsrfField />
                        <SubmitButton size="sm" variant={m === members.rows[0] ? "default" : "outline"} className="max-sm:h-11" pendingText="Memproses…">
                          <UserCheckIcon data-icon="inline-start" aria-hidden />
                          Setujui
                        </SubmitButton>
                      </form>
                      <AskButton
                        action={decideMembershipAction.bind(null, m.membershipId, "rejected")}
                        label="Tolak"
                        icon={<BanIcon />}
                        title={`Tolak pengajuan ${m.displayName}?`}
                        message="Afiliator bisa mengajukan ulang nanti. Supaya tidak bisa, pakai Blokir di menu statusnya."
                        ask={{ name: "reason", label: "Alasan penolakan (dibaca afiliator)", placeholder: "Alasan singkat", minLength: 1, maxLength: 300 }}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
            </Panel>
          )}
          <Pager page={members.page} pages={members.pages} total={members.total} noun="afiliator" href={toPage} />
        </section>
      )}

      {tab === "tagihan" && (
        <section aria-labelledby="aff-statement-heading" className="grid gap-6" data-testid="seller-statement-section">
          <h2 id="aff-statement-heading" className="sr-only">Laporan kewajiban komisi per afiliator</h2>
          <KpiStrip
            label="Ringkasan tagihan komisi"
            items={[
              { label: "Harus dibayar", value: rupiah(totalOwed), note: "Semua afiliator" },
              {
                label: "Afiliator menunggak",
                value: angka(arrearsCount),
                note: `Lewat ${statement.summary[0]?.arrearsDays ?? 14} hari belum dibayar`,
              },
            ]}
          />
          {statement.summary.length === 0 ? (
            <EmptyState pose="people" title="Belum ada catatan komisi afiliasi">
              Muncul setelah pesanan dari afiliator diterima pembeli.
            </EmptyState>
          ) : (
            <Table cards stickyHeader>
              <caption className="sr-only">Komisi per afiliator</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Afiliator</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead numeric>Sudah dibayar toko</TableHead>
                  <TableHead numeric>Harus dibayar</TableHead>
                  <TableHead><span className="sr-only">Tindakan</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bills.rows.map((s) => {
                  const pay = canPay && s.payable.count > 0;
                  return (
                    <TableRow key={s.affiliateId} href={`/seller/affiliates/${s.affiliateId}`} data-testid={`statement-affiliate-${s.affiliateId}`}>
                      <TableCell place="name" className="whitespace-normal">
                        <Link href={`/seller/affiliates/${s.affiliateId}`} className="font-medium underline-offset-4 hover:underline sm:[overflow-wrap:anywhere]">{s.affiliateName}</Link>
                      </TableCell>
                      <TableCell place="state" className="whitespace-normal">
                        <span className="flex flex-wrap items-center gap-1.5">
                          {s.inArrears && <StatusBadge label={`Menunggak ${s.oldestPayableAgeDays} hari`} tone="destructive" data-testid={`arrears-badge-${s.affiliateId}`} />}
                          {s.disputed.count > 0 && <StatusBadge label={`${angka(s.disputed.count)} disengketakan`} tone="destructive" />}
                          {!s.inArrears && s.disputed.count === 0 && (
                            <span className="text-xs text-muted-foreground">
                              {s.payable.count > 0 ? `${angka(s.payable.count)} komisi siap dibayar` : s.pending.count > 0 ? `${angka(s.pending.count)} belum siap dibayar` : "Tidak ada yang menunggu"}
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell numeric>{s.paid.idr > 0 ? rupiah(s.paid.idr) : "—"}</TableCell>
                      <TableCell place="amount" numeric className="font-semibold">
                        {rupiah(s.netOwedIdr)}
                        {s.openCorrectionsIdr !== 0 && <span className="block text-xs font-normal text-muted-foreground">koreksi {rupiah(s.openCorrectionsIdr)}</span>}
                      </TableCell>
                      <TableCell place="step" className="text-right">
                        {pay && (
                          <Link
                            href={`/seller/affiliates/${s.affiliateId}#record-payment-heading`}
                            className={buttonVariants({ variant: s === firstToPay ? "default" : "outline", size: "sm", className: "max-sm:h-11" })}
                            aria-label={`Bayar komisi ${s.affiliateName}`}
                            data-testid={`open-affiliate-${s.affiliateId}`}
                          >
                            Bayar komisi
                          </Link>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          <Pager page={bills.page} pages={bills.pages} total={bills.total} noun="afiliator" name="tagihan" href={toPage} />
          <p className="text-xs text-muted-foreground">Sudah dibayar toko: menunggu konfirmasi afiliator. Afiliator melihat angka yang sama.</p>
        </section>
      )}
    </>
  );
}
