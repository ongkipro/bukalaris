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
import { sellerScope } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { affiliateSettings, can, currentAffiliateTerms, listBlocks, listOffers, listProducts } from "@bukalaris/db";
import Link from "next/link";
import { acceptTermsAction, blockAction, offerRateAction, offerStatusAction, productRuleAction, savePolicyAction, unblockAction } from "./actions";
import { offerLabel, offerTone, persen, SAVED } from "./labels";
import { AffiliateTabs, SellerPaysNote } from "./tabs";

export const metadata = { title: "Afiliasi — Bukalaris" };

/** SC-30 (T-110, ADR-0015 decisions 1, 2 and 8; D-38 B; D-39 items 9 and 10): the store's own programme. Both roles read; only the owner changes it. */
export default async function AffiliateProgrammePage({ searchParams }: PageProps<"/seller/affiliates">) {
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const [settings, terms, offers, blocks, products] = await Promise.all([affiliateSettings(scope), currentAffiliateTerms(scope.exec, "programme"), listOffers(scope), listBlocks(scope), listProducts(scope)]);
  const owner = can(scope, "affiliate.offers.manage");
  const blocksManage = can(scope, "affiliate.blocks.manage");
  const open = settings.participation === "open";
  const { minRateBps, maxRateBps } = settings.bounds;
  const boundsText = `${persen(minRateBps)} sampai ${persen(maxRateBps)}`;
  const savedKey = typeof saved === "string" ? saved : undefined;
  const offered = new Set(offers.map((o) => o.productId));
  const candidates = products.filter((p) => p.status === "active" && !offered.has(p.id));
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title="Afiliasi"
        badge={<StatusBadge label={open ? "Program dibuka" : "Program ditutup"} tone={open ? "success" : "secondary"} data-testid="programme-state" />}
        description="Afiliator mempromosikan produk toko Anda dengan tautan dan kode; Anda menerima atau menolak setiap afiliator dan membayar komisinya sendiri setelah pesanan diterima pembeli."
      />
      <AffiliateTabs current="/seller/affiliates" />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED[savedKey] : undefined} />
      {settings.frozenSince && (
        <p role="note" data-testid="programme-frozen" className="rounded-lg border border-amber-600/40 bg-amber-500/5 px-3 py-2.5 text-sm">
          <strong>Program afiliasi toko ini dibekukan oleh Bukalaris</strong> sejak <time dateTime={settings.frozenSince.toISOString()}>{tanggal(settings.frozenSince)}</time>, biasanya karena komisi
          yang sudah siap dibayar terlambat dilunasi. Selama dibekukan tidak ada afiliator baru dan tidak ada pesanan baru yang menghasilkan komisi. Komisi yang sudah tercatat tetap wajib dibayar;
          catat pembayarannya di <Link href="/seller/affiliates/statement" className="font-medium underline underline-offset-4">Tagihan komisi</Link>.
        </p>
      )}
      <SellerPaysNote />

      <section aria-labelledby="syarat" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="affiliate-terms">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="syarat" className="text-base font-semibold">{terms.title} · Versi {terms.version}</h2>
          <span className="flex flex-wrap gap-1.5">
            {terms.isDraft && <StatusBadge label="DRAF" tone="warning" data-testid="terms-draft-badge" />}
            <StatusBadge label={settings.termsAccepted ? `Disetujui (v${terms.version})` : "Belum disetujui"} tone={settings.termsAccepted ? "success" : "warning"} data-testid="terms-status" />
          </span>
        </div>
        {terms.isDraft && (
          <p role="note" className="rounded-md bg-amber-500/10 p-2.5 text-xs" data-testid="terms-draft-note">
            <strong>DRAF:</strong> teks syarat ini belum disetujui pemilik platform untuk penggunaan produksi. Versi final akan terbit sebagai versi baru dan perlu Anda setujui lagi saat membuka program berikutnya.
          </p>
        )}
        <div className="grid max-h-64 gap-2 overflow-y-auto rounded-md border bg-muted/30 p-3 text-xs leading-relaxed" data-testid="terms-body">
          {terms.body.split("\n\n").filter(Boolean).map((p, i) => (
            <p key={i} className="whitespace-pre-line">{p}</p>
          ))}
        </div>
        {settings.termsAccepted ? (
          <p className="text-xs text-muted-foreground">Pemilik toko sudah menyetujui versi {terms.version}. Catatan persetujuan tidak dapat diubah atau dihapus.</p>
        ) : owner ? (
          <form action={acceptTermsAction} className="grid gap-3" aria-label="Setujui syarat program afiliasi">
            <CsrfField />
            <input type="hidden" name="version" value={terms.version} />
            <label className="flex min-h-6 items-start gap-2">
              <input type="checkbox" name="agreed" required className="mt-0.5 size-4 shrink-0 accent-foreground" />
              <span>Saya membaca dan menyetujui syarat program afiliasi versi {terms.version}, termasuk bahwa toko saya sendiri yang membayar komisi afiliator.</span>
            </label>
            <SubmitButton className="sm:justify-self-start">Setujui syarat</SubmitButton>
          </form>
        ) : (
          <p className="text-xs text-muted-foreground">Hanya pemilik toko yang dapat menyetujui syarat program.</p>
        )}
      </section>

      <section aria-labelledby="pengaturan" className="grid gap-3" data-testid="affiliate-policy">
        <h2 id="pengaturan" className="text-base font-semibold">Pengaturan program</h2>
        <dl className="grid gap-3 sm:grid-cols-3">
          <div className="grid content-start gap-1 rounded-lg border p-4">
            <dt className="text-sm text-muted-foreground">Status</dt>
            <dd className="font-semibold">{open ? "Dibuka" : "Ditutup"}</dd>
          </div>
          <div className="grid content-start gap-1 rounded-lg border p-4">
            <dt className="text-sm text-muted-foreground">Komisi standar</dt>
            <dd className="font-semibold tabular-nums" data-testid="default-rate">{settings.defaultRateBps === null ? "Belum diatur" : persen(settings.defaultRateBps)}</dd>
            <dd className="text-xs text-muted-foreground">Batas platform {boundsText}.</dd>
          </div>
          <div className="grid content-start gap-1 rounded-lg border p-4">
            <dt className="text-sm text-muted-foreground">Persetujuan afiliator</dt>
            <dd className="font-semibold">{settings.autoApprove ? "Otomatis" : "Ditinjau pemilik"}</dd>
          </div>
        </dl>
        <p className="text-sm text-muted-foreground">
          Selama program dibuka, komisi standar berlaku untuk semua produk yang tayang, kecuali produk yang diberi tarif khusus atau dikecualikan di bawah. Perubahan tarif hanya berlaku untuk pesanan baru;
          pesanan lama tetap memakai tarif saat dipesan.
        </p>
        {owner ? (
          <form action={savePolicyAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2" aria-label="Simpan pengaturan program afiliasi">
            <CsrfField />
            <div className="grid gap-1.5">
              <Label htmlFor="participation">Status program</Label>
              <NativeSelect id="participation" name="participation" defaultValue={settings.participation}>
                <option value="closed">Ditutup</option>
                <option value="open">Dibuka</option>
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="defaultRate">Komisi standar (%)</Label>
              <Input id="defaultRate" name="defaultRate" inputMode="decimal" defaultValue={settings.defaultRateBps === null ? "" : String(settings.defaultRateBps / 100).replace(".", ",")} aria-describedby="rate-help" autoComplete="off" />
              <p id="rate-help" className="text-xs text-muted-foreground">Antara {boundsText}. Kosongkan bila hanya produk dengan tarif khusus yang menghasilkan komisi.</p>
            </div>
            <label className="flex min-h-6 items-start gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="autoApprove" defaultChecked={settings.autoApprove} className="mt-0.5 size-4 shrink-0 accent-foreground" />
              <span>Setujui pengajuan afiliator secara otomatis (tanpa tinjauan pemilik)</span>
            </label>
            {!settings.termsAccepted && !open && <p className="text-xs text-muted-foreground sm:col-span-2">Setujui syarat program di atas sebelum membuka program.</p>}
            <SubmitButton className="sm:col-span-2 sm:justify-self-start">Simpan pengaturan</SubmitButton>
          </form>
        ) : (
          <p role="note" className="text-sm text-muted-foreground" data-testid="read-only-note">Hanya pemilik toko yang dapat mengubah program afiliasi. Anda dapat melihat pengaturan dan daftar afiliator.</p>
        )}
      </section>

      <section aria-labelledby="produk" className="grid gap-3" data-testid="affiliate-offers">
        <div className="grid gap-1">
          <h2 id="produk" className="text-base font-semibold">Aturan per produk</h2>
          <p className="text-sm text-muted-foreground">Tarif khusus menggantikan komisi standar untuk satu produk; produk yang dikecualikan tidak menghasilkan komisi.</p>
        </div>
        {offers.length === 0 ? (
          <EmptyState title="Belum ada aturan per produk">Semua produk yang tayang memakai komisi standar.</EmptyState>
        ) : (
          <ul className="divide-y rounded-lg border">
            {offers.map((o) => {
              const excluded = o.status !== "active";
              return (
                <li key={o.id} className="grid gap-2 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid={`offer-${o.productId}`}>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-medium break-words">{o.productTitle}</span>
                    <StatusBadge label={offerLabel[o.status]} tone={offerTone[o.status]} />
                    {!excluded && <span className="tabular-nums">{o.rateBps === null ? `standar${settings.defaultRateBps === null ? "" : ` (${persen(settings.defaultRateBps)})`}` : persen(o.rateBps)}</span>}
                  </div>
                  {owner && (
                    <div className="flex flex-wrap items-end gap-2 sm:justify-end">
                      {!excluded && (
                        <form action={offerRateAction} className="flex items-end gap-2">
                          <CsrfField />
                          <input type="hidden" name="offerId" value={o.id} />
                          <label htmlFor={`rate-${o.id}`} className="sr-only">Tarif khusus {o.productTitle} (%)</label>
                          <Input id={`rate-${o.id}`} name="rate" inputMode="decimal" className="w-20" defaultValue={o.rateBps === null ? "" : String(o.rateBps / 100).replace(".", ",")} placeholder="%" autoComplete="off" />
                          <SubmitButton size="sm" variant="outline">Ubah</SubmitButton>
                        </form>
                      )}
                      <form action={offerStatusAction}>
                        <CsrfField />
                        <input type="hidden" name="offerId" value={o.id} />
                        <input type="hidden" name="status" value={excluded ? "active" : "withdrawn"} />
                        <SubmitButton size="sm" variant="outline">{excluded ? "Pakai tarif lagi" : "Kecualikan"}</SubmitButton>
                      </form>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {owner && candidates.length > 0 && (
          <form action={productRuleAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end" aria-label="Tambah aturan produk">
            <CsrfField />
            <div className="grid gap-1.5">
              <Label htmlFor="rule-product">Produk</Label>
              <NativeSelect id="rule-product" name="productId" required>
                {candidates.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rule-mode">Aturan</Label>
              <NativeSelect id="rule-mode" name="mode" defaultValue="rate">
                <option value="rate">Tarif khusus</option>
                <option value="exclude">Kecualikan</option>
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rule-rate">Tarif (%)</Label>
              <Input id="rule-rate" name="rate" inputMode="decimal" autoComplete="off" />
            </div>
            <SubmitButton variant="outline">Tambah</SubmitButton>
          </form>
        )}
      </section>

      <section aria-labelledby="blokir" className="grid gap-3" data-testid="affiliate-blocks">
        <div className="grid gap-1">
          <h2 id="blokir" className="text-base font-semibold">Afiliator diblokir</h2>
          <p className="text-sm text-muted-foreground">Afiliator yang diblokir tidak dapat mengajukan diri ke toko ini dan tidak menghasilkan komisi baru. Komisi yang sudah tercatat tidak berubah.</p>
        </div>
        {blocks.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Tidak ada afiliator yang diblokir.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {blocks.map((b) => (
              <li key={b.affiliateId} className="grid gap-2 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="grid min-w-0 gap-0.5">
                  <span className="font-medium">Afiliator #{b.affiliateId}</span>
                  <span className="break-words text-muted-foreground">{b.reason} · <time dateTime={b.blockedAt.toISOString()}>{tanggal(b.blockedAt)}</time></span>
                </div>
                {blocksManage && (
                  <form action={unblockAction}>
                    <CsrfField />
                    <input type="hidden" name="affiliateId" value={b.affiliateId} />
                    <ConfirmSubmit size="sm" variant="outline" message={`Cabut blokir afiliator #${b.affiliateId}?`}>Cabut blokir</ConfirmSubmit>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {blocksManage && (
          <form action={blockAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end" aria-label="Blokir afiliator">
            <CsrfField />
            <div className="grid gap-1.5">
              <Label htmlFor="block-id">Nomor afiliator</Label>
              <Input id="block-id" name="affiliateId" inputMode="numeric" pattern="[0-9]+" required autoComplete="off" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="block-reason">Alasan</Label>
              <Input id="block-reason" name="reason" required maxLength={300} autoComplete="off" />
            </div>
            <ConfirmSubmit variant="outline" message="Blokir afiliator ini untuk toko Anda?">Blokir</ConfirmSubmit>
          </form>
        )}
      </section>
    </section>
  );
}
