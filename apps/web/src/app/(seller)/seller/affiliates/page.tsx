import { CsrfField } from "@/lib/auth-csrf-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  membershipStatusLabel,
  membershipStatusTone,
  offerStatusLabel,
  offerStatusTone,
  rateLabel,
  SELLER_PAYS_DISCLOSURE,
} from "@/lib/affiliate";
import { sellerScope } from "@/lib/context";
import { rupiah, tanggal } from "@/lib/format";
import {
  affiliateSettings,
  can,
  listMemberships,
  listOffers,
  listProducts,
  sellerAffiliateFreezeStatus,
  sellerAffiliateStatement,
  sellerAffiliateTermsStatus,
} from "@bukalaris/db";
import Link from "next/link";
import {
  acceptAffiliateTermsAction,
  optInOfferAction,
  reviewMembershipAction,
  saveAffiliatePolicyAction,
  setOfferRateAction,
  setOfferStatusAction,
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
};

export default async function SellerAffiliatesPage({ searchParams }: PageProps<"/seller/affiliates">) {
  const scope = await sellerScope();
  const { error, saved } = await searchParams;
  const savedKey = typeof saved === "string" ? saved : undefined;
  const canOffers = can(scope, "affiliate.offers.manage");
  const canMembers = can(scope, "affiliate.blocks.manage");

  const [settings, terms, freeze, offers, products, memberships, statement] = await Promise.all([
    affiliateSettings(scope),
    sellerAffiliateTermsStatus(scope),
    sellerAffiliateFreezeStatus(scope),
    listOffers(scope),
    listProducts(scope),
    listMemberships(scope),
    sellerAffiliateStatement(scope),
  ]);

  const activeProducts = products.filter((p) => p.status === "active");
  const offeredIds = new Set(offers.map((o) => o.productId));
  const addableProducts = activeProducts.filter((p) => !offeredIds.has(p.id));
  const defaultPercent = settings.defaultRateBps === null ? "" : String(settings.defaultRateBps / 100);
  const termsParagraphs = terms.current.body.split("\n\n").filter(Boolean);

  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader
        title="Program afiliasi toko"
        description="Kelola syarat, tarif komisi, keanggotaan afiliator, dan catatan pembayaran komisi toko Anda."
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      {freeze.frozen && (
        <aside role="alert" data-testid="programme-frozen-banner" className="grid gap-1 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <p className="font-semibold">Program afiliasi toko ini sedang dibekukan oleh Bukalaris.</p>
          <p>Alasan: {freeze.reason}{freeze.frozenAt ? ` · sejak ${tanggal(freeze.frozenAt)}` : ""}.</p>
          <p className="text-xs">Pendaftaran anggota baru dan atribusi pesanan baru dihentikan. Kewajiban komisi yang sudah ada tetap harus dibayar dan dicatat seperti biasa.</p>
        </aside>
      )}

      <p role="note" data-testid="seller-pays-note" className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
        {SELLER_PAYS_DISCLOSURE}
      </p>

      {/* 1. Syarat program afiliasi */}
      <section aria-labelledby="aff-terms-heading" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="affiliate-terms-section">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="aff-terms-heading" className="text-base font-semibold">
            {terms.current.title} · Versi {terms.current.version}
          </h2>
          <span className="flex flex-wrap gap-1.5">
            {terms.current.isDraft && <StatusBadge label="Draf" tone="warning" data-testid="aff-terms-draft" />}
            <StatusBadge
              label={terms.acceptedCurrent ? `Disetujui (v${terms.current.version})` : "Belum disetujui"}
              tone={terms.acceptedCurrent ? "success" : "warning"}
              data-testid="aff-terms-status"
            />
          </span>
        </div>
        <div className="grid max-h-56 gap-2 overflow-y-auto rounded-md border bg-muted/30 p-3 text-xs leading-relaxed">
          {termsParagraphs.map((p, i) => (
            <p key={i} className="whitespace-pre-line">{p}</p>
          ))}
        </div>
        {terms.acceptedCurrent ? (
          <p className="text-xs text-muted-foreground" data-testid="aff-terms-accepted">
            Pemilik toko menyetujui versi {terms.current.version} pada {tanggal(terms.acceptedAt!)}. Catatan ini tidak dapat diubah atau dihapus.
          </p>
        ) : canOffers ? (
          <form action={acceptAffiliateTermsAction} className="grid gap-3" aria-label="Setujui syarat program afiliasi">
            <CsrfField />
            <input type="hidden" name="version" value={terms.current.version} />
            <label className="flex min-h-6 items-start gap-2">
              <input type="checkbox" name="agreed" required className="mt-0.5 size-4 shrink-0 accent-foreground" />
              <span>Saya membaca dan menyetujui syarat program afiliasi versi {terms.current.version} di atas.</span>
            </label>
            <SubmitButton className="sm:justify-self-start" pendingText="Menyimpan…">Setujui syarat program</SubmitButton>
          </form>
        ) : (
          <p className="text-xs text-muted-foreground">Hanya pemilik toko yang dapat menyetujui syarat program afiliasi.</p>
        )}
      </section>

      {/* 2. Status program & tarif standar */}
      <section aria-labelledby="aff-policy-heading" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="affiliate-policy-section">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="aff-policy-heading" className="text-base font-semibold">Pengaturan program dan tarif standar</h2>
          <StatusBadge
            label={settings.participation === "open" ? "Program aktif" : "Program nonaktif"}
            tone={settings.participation === "open" ? "success" : "secondary"}
            data-testid="programme-status-badge"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Batas tarif platform: {rateLabel(settings.bounds.minRateBps)} sampai {rateLabel(settings.bounds.maxRateBps)} dari harga barang bersih (di luar ongkir dan biaya layanan). Setiap produk aktif otomatis mengikuti tarif standar kecuali diatur khusus atau dikecualikan di bawah.
        </p>
        {canOffers ? (
          <form action={saveAffiliatePolicyAction} className="grid gap-3 sm:grid-cols-2" aria-label="Pengaturan program afiliasi">
            <CsrfField />
            <div className="grid gap-1.5">
              <Label htmlFor="aff-participation">Status program</Label>
              <NativeSelect id="aff-participation" name="participation" defaultValue={settings.participation}>
                <option value="closed">Nonaktif (tidak menerima pengajuan atau atribusi baru)</option>
                <option value="open">Aktif (menerima pengajuan dan atribusi)</option>
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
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
                Rentang {settings.bounds.minRateBps / 100}%–{settings.bounds.maxRateBps / 100}%. Perubahan tarif tidak mengubah pesanan lama.
              </p>
            </div>
            <label className="flex min-h-6 items-center gap-2 sm:col-span-2">
              <input type="checkbox" name="autoApprove" defaultChecked={settings.autoApprove} className="size-4 shrink-0 accent-foreground" />
              <span>Setujui pendaftar baru otomatis (pengajuan ulang setelah ditolak tetap menunggu tinjauan)</span>
            </label>
            <SubmitButton className="sm:justify-self-start" pendingText="Menyimpan…">Simpan pengaturan program</SubmitButton>
          </form>
        ) : (
          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[max-content_minmax(0,1fr)]">
            <dt className="text-muted-foreground">Tarif standar</dt>
            <dd className="tabular-nums">{rateLabel(settings.defaultRateBps)}</dd>
            <dt className="text-muted-foreground">Persetujuan otomatis</dt>
            <dd>{settings.autoApprove ? "Aktif" : "Manual"}</dd>
          </dl>
        )}
      </section>

      {/* 3. Laporan kewajiban komisi (shared statement summary) */}
      <section aria-labelledby="aff-statement-heading" className="grid gap-3" data-testid="seller-statement-section">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="aff-statement-heading" className="text-base font-semibold">Laporan kewajiban komisi per afiliator</h2>
          <span className="text-xs text-muted-foreground">Sumber data yang sama dengan laporan di portal afiliator</span>
        </div>
        {statement.summary.length === 0 ? (
          <EmptyState title="Belum ada catatan komisi afiliasi">
            Setelah afiliator bergabung dan menghasilkan pesanan yang dikirim, ringkasan kewajiban dan catatan pembayaran muncul di sini.
          </EmptyState>
        ) : (
          <ul className="grid gap-3">
            {statement.summary.map((s) => (
              <li key={s.affiliateId} className="grid gap-3 rounded-lg border p-4 text-sm" data-testid={`statement-affiliate-${s.affiliateId}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{s.affiliateName}</span>
                    {s.inArrears && <StatusBadge label={`Menunggak (> ${s.arrearsDays} hari)`} tone="destructive" data-testid={`arrears-badge-${s.affiliateId}`} />}
                    {s.disputed.count > 0 && <StatusBadge label={`${s.disputed.count} disengketakan`} tone="destructive" />}
                  </div>
                  <Link
                    href={`/seller/affiliates/${s.affiliateId}`}
                    className="inline-flex min-h-6 items-center font-medium underline underline-offset-4"
                    data-testid={`open-affiliate-${s.affiliateId}`}
                  >
                    Rincian &amp; catat pembayaran
                  </Link>
                </div>
                <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Menunggu ({s.pending.count})</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.pending.idr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Siap dibayar ({s.payable.count})</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.payable.idr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Dicatat bayar ({s.paid.count})</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.paid.idr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Dikonfirmasi ({s.confirmed.count})</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.confirmed.idr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Disengketakan ({s.disputed.count})</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.disputed.idr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Koreksi terbuka</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.openCorrectionsIdr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Net terutang</dt>
                    <dd className="mt-1 text-right font-semibold tabular-nums">{rupiah(s.netOwedIdr)}</dd>
                  </div>
                </dl>
                {s.oldestPayableAt && (
                  <p className="text-xs text-muted-foreground">
                    Komisi siap bayar tertua sejak {tanggal(s.oldestPayableAt)} ({s.oldestPayableAgeDays} hari · batas tunggakan {s.arrearsDays} hari).
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 4. Pendaftar & anggota afiliasi (C-A4 fields only: displayName, channels, note, status) */}
      <section aria-labelledby="aff-members-heading" className="grid gap-3" data-testid="seller-memberships-section">
        <h2 id="aff-members-heading" className="text-base font-semibold">Pendaftar dan anggota afiliasi</h2>
        {memberships.length === 0 ? (
          <EmptyState title="Belum ada pendaftar afiliasi">
            Buka program afiliasi di atas agar afiliator dapat mengajukan bergabung ke toko Anda.
          </EmptyState>
        ) : (
          <ul className="grid gap-3">
            {memberships.map((m) => (
              <li key={m.membershipId} className="grid gap-3 rounded-lg border p-4 text-sm" data-testid={`membership-${m.membershipId}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{m.displayName}</span>
                    <StatusBadge label={membershipStatusLabel[m.status] ?? m.status} tone={membershipStatusTone[m.status] ?? "outline"} data-testid={`membership-status-${m.membershipId}`} />
                  </div>
                  <Link href={`/seller/affiliates/${m.affiliateId}`} className="inline-flex min-h-6 items-center text-xs underline underline-offset-4">
                    Lihat laporan
                  </Link>
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[max-content_minmax(0,1fr)]">
                  <dt className="text-muted-foreground">Kanal promosi</dt>
                  <dd className="break-words">{m.channels.length > 0 ? m.channels.join(", ") : "—"}</dd>
                  <dt className="text-muted-foreground">Catatan pengajuan</dt>
                  <dd className="break-words">{m.applicationNote || "—"}</dd>
                  <dt className="text-muted-foreground">Diajukan</dt>
                  <dd>{tanggal(m.appliedAt)}{m.reviewedAt ? ` · ditinjau ${tanggal(m.reviewedAt)}` : ""}</dd>
                  {m.statusReason && (
                    <>
                      <dt className="text-muted-foreground">Alasan status</dt>
                      <dd className="break-words">{m.statusReason}</dd>
                    </>
                  )}
                </dl>
                {canMembers && (
                  <div className="flex flex-wrap items-end gap-3 border-t pt-3">
                    {(m.status === "pending" || m.status === "suspended") && (
                      <form action={reviewMembershipAction} aria-label={`Setujui ${m.displayName}`}>
                        <CsrfField />
                        <input type="hidden" name="membershipId" value={m.membershipId} />
                        <input type="hidden" name="to" value="active" />
                        <SubmitButton pendingText="Memproses…">
                          {m.status === "pending" ? "Setujui" : "Aktifkan kembali"}
                        </SubmitButton>
                      </form>
                    )}
                    {m.status === "pending" && (
                      <form action={reviewMembershipAction} className="flex flex-wrap items-end gap-2" aria-label={`Tolak ${m.displayName}`}>
                        <CsrfField />
                        <input type="hidden" name="membershipId" value={m.membershipId} />
                        <input type="hidden" name="to" value="rejected" />
                        <div className="grid gap-1">
                          <Label htmlFor={`reject-reason-${m.membershipId}`} className="text-xs">Alasan penolakan</Label>
                          <Input id={`reject-reason-${m.membershipId}`} name="reason" required maxLength={300} placeholder="Alasan singkat" className="h-8 w-52" />
                        </div>
                        <ConfirmSubmit variant="outline" size="sm" message={`Tolak pengajuan ${m.displayName}?`}>Tolak</ConfirmSubmit>
                      </form>
                    )}
                    {m.status === "active" && (
                      <form action={reviewMembershipAction} className="flex flex-wrap items-end gap-2" aria-label={`Tangguhkan ${m.displayName}`}>
                        <CsrfField />
                        <input type="hidden" name="membershipId" value={m.membershipId} />
                        <input type="hidden" name="to" value="suspended" />
                        <div className="grid gap-1">
                          <Label htmlFor={`suspend-reason-${m.membershipId}`} className="text-xs">Alasan penangguhan</Label>
                          <Input id={`suspend-reason-${m.membershipId}`} name="reason" required maxLength={300} placeholder="Alasan singkat" className="h-8 w-52" />
                        </div>
                        <ConfirmSubmit variant="destructive" size="sm" message={`Tangguhkan ${m.displayName}? Atribusi baru berhenti, komisi yang sudah tercatat tetap utuh.`}>Tangguhkan</ConfirmSubmit>
                      </form>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 5. Tarif khusus & pengecualian per produk */}
      <section aria-labelledby="aff-offers-heading" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="seller-offers-section">
        <h2 id="aff-offers-heading" className="text-base font-semibold">Tarif khusus dan pengecualian per produk</h2>
        <p className="text-xs text-muted-foreground">
          Produk aktif yang tidak ada di daftar ini otomatis menggunakan tarif standar toko ({rateLabel(settings.defaultRateBps)}). Tambahkan produk di sini untuk memberi tarif khusus, membuat tautan langsung ke produk, atau menjeda/mengecualikannya.
        </p>
        {canOffers && addableProducts.length > 0 && (
          <form action={optInOfferAction} className="grid gap-3 rounded-md border bg-muted/20 p-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-end" aria-label="Tambah aturan tarif produk">
            <CsrfField />
            <div className="grid gap-1.5">
              <Label htmlFor="offer-product">Produk aktif</Label>
              <NativeSelect id="offer-product" name="productId" required>
                {addableProducts.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="offer-rate">Tarif khusus (%)</Label>
              <Input id="offer-rate" name="ratePercent" type="text" inputMode="decimal" placeholder="Kosong = standar" />
            </div>
            <SubmitButton variant="outline" pendingText="Menyimpan…">Simpan aturan</SubmitButton>
          </form>
        )}
        {offers.length === 0 ? (
          <p className="text-xs text-muted-foreground">Belum ada aturan khusus per produk; semua produk aktif mengikuti tarif standar.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {offers.map((o) => (
              <li key={o.id} className="grid gap-2 p-3" data-testid={`offer-${o.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{o.productTitle}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-xs tabular-nums text-muted-foreground">
                      Tarif: {o.rateBps === null ? `Standar (${rateLabel(settings.defaultRateBps)})` : rateLabel(o.rateBps)}
                    </span>
                    <StatusBadge label={offerStatusLabel[o.status] ?? o.status} tone={offerStatusTone[o.status] ?? "outline"} />
                  </span>
                </div>
                {canOffers && (
                  <div className="flex flex-wrap items-end gap-2">
                    <form action={setOfferRateAction} className="flex flex-wrap items-end gap-2" aria-label={`Ubah tarif ${o.productTitle}`}>
                      <CsrfField />
                      <input type="hidden" name="offerId" value={o.id} />
                      <div className="grid gap-1">
                        <Label htmlFor={`rate-${o.id}`} className="text-xs">Tarif (%)</Label>
                        <Input id={`rate-${o.id}`} name="ratePercent" type="text" inputMode="decimal" defaultValue={o.rateBps === null ? "" : String(o.rateBps / 100)} placeholder="Standar" className="h-8 w-28" />
                      </div>
                      <SubmitButton variant="outline" size="sm" pendingText="Menyimpan…">Ubah tarif</SubmitButton>
                    </form>
                    {o.status === "active" ? (
                      <form action={setOfferStatusAction}>
                        <CsrfField />
                        <input type="hidden" name="offerId" value={o.id} />
                        <input type="hidden" name="status" value="paused" />
                        <SubmitButton variant="outline" size="sm" pendingText="Menjeda…">Kecualikan (jeda)</SubmitButton>
                      </form>
                    ) : (
                      <form action={setOfferStatusAction}>
                        <CsrfField />
                        <input type="hidden" name="offerId" value={o.id} />
                        <input type="hidden" name="status" value="active" />
                        <SubmitButton variant="outline" size="sm" pendingText="Mengaktifkan…">Aktifkan kembali</SubmitButton>
                      </form>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
