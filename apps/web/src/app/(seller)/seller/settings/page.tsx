import { CsrfField } from "@/lib/auth-csrf-form";
import { storefrontUrl } from "@/lib/storefront";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { sellerScope } from "@/lib/context";
import { LOGO_CLASS, logoImage } from "@/lib/media";
import { themeLabel } from "@/lib/status";
import { ACCENTS, getStoreSettings, sellerTermsStatus } from "@bukalaris/db";
import Link from "next/link";
import { accentLabel } from "../landing-pages/labels";
import { removeLogoAction, updateSettingsAction, uploadLogoAction } from "./actions";

export const metadata = { title: "Pengaturan toko — Bukalaris" };

const themes = [
  { value: "responsive", label: `${themeLabel.responsive} (bawaan)`, hint: "Tata letak lebar di desktop, mengecil rapi di HP. Fokus pada produk." },
  { value: "mobile", label: themeLabel.mobile, hint: "Satu kolom maksimal 480 px, ditengahkan di layar lebar. Cocok untuk toko yang pembelinya dari HP." },
] as const;

export default async function SettingsPage({ searchParams }: PageProps<"/seller/settings">) {
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const [s, terms] = await Promise.all([getStoreSettings(scope), sellerTermsStatus(scope)]);
  const owner = scope.role === "owner";
  return (
    <section className="grid max-w-2xl gap-6">
      <PageHeader
        title="Pengaturan toko"
        description={
          <>
            Alamat toko: <a href={storefrontUrl(s.slug)} className="font-mono break-words underline underline-offset-4">{storefrontUrl(s.slug)}</a>. {owner ? "Perubahan langsung tampil di toko." : "Hanya pemilik toko yang dapat mengubah pengaturan."}
          </>
        }
      />
      <Notice error={error} saved={saved} />
      {owner && (
        <p className="text-sm text-muted-foreground">
          <Link href="/seller" className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4" data-testid="settings-checklist-link">
            Lihat daftar persiapan toko
          </Link>{" "}
          di Ringkasan untuk langkah aktivasi produk dan pembayaran.
        </p>
      )}
      <form action={updateSettingsAction} className="grid gap-6">
        <CsrfField />
        <fieldset disabled={!owner} className="grid gap-4">
          <legend className="sr-only">Profil toko</legend>
          <div className="grid gap-2">
            <Label htmlFor="name">Nama toko</Label>
            <Input id="name" name="name" required maxLength={200} defaultValue={s.name} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="description">Deskripsi singkat</Label>
            <Textarea id="description" name="description" rows={3} maxLength={2000} defaultValue={s.description} aria-describedby="description-help" />
            <p id="description-help" className="text-xs text-muted-foreground">Tampil di beranda toko, di atas daftar produk.</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="whatsapp">Nomor WhatsApp (opsional)</Label>
            <Input id="whatsapp" name="whatsapp" type="tel" inputMode="tel" placeholder="0812xxxxxxxx" defaultValue={s.whatsapp ?? ""} aria-describedby="whatsapp-help" />
            <p id="whatsapp-help" className="text-xs text-muted-foreground">Pembeli dapat tombol “Tanya via WhatsApp” di toko. Nomor Indonesia saja.</p>
          </div>
        </fieldset>
        <fieldset disabled={!owner} className="grid gap-3" aria-describedby="accent-help">
          <legend className="mb-1 text-sm font-medium">Warna aksen toko</legend>
          <p id="accent-help" className="-mt-1 text-xs text-muted-foreground">
            Untuk tombol utama, garis bawah tautan dan tanda fokus di toko. Setiap warna sudah diukur agar tetap terbaca. Halaman checkout tetap netral.
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ACCENTS.map((a) => (
              <label
                key={a}
                className="grid cursor-pointer content-start gap-2 rounded-lg border p-3 has-checked:border-foreground has-checked:bg-muted/40 has-disabled:cursor-not-allowed has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
              >
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                  <input type="radio" name="accent" value={a} defaultChecked={s.accent === a} className="accent-foreground" />
                  {accentLabel[a]}
                  {a === "ink" && <span className="font-normal text-muted-foreground">(bawaan)</span>}
                </span>
                {/* The store's own button in this accent, drawn with the buyer tokens (not the admin palette) like the theme preview (D-56). */}
                <span aria-hidden data-store-accent={a === "ink" ? undefined : a} className="storefront-tokens flex rounded-md border bg-background p-2">
                  <span className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground">Beli</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset disabled={!owner} className="grid gap-3">
          <legend className="mb-1 text-sm font-medium">Tema toko</legend>
          {themes.map((t) => (
            <label key={t.value} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-checked:border-foreground has-checked:bg-muted/40 has-disabled:cursor-not-allowed has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
              <input type="radio" name="theme" value={t.value} defaultChecked={s.theme === t.value} className="mt-1 accent-foreground" />
              <span className="grid gap-0.5">
                <span className="font-medium">{t.label}</span>
                <span className="text-sm text-muted-foreground">{t.hint}</span>
              </span>
            </label>
          ))}
          {owner && (
            <p className="text-sm">
              Lihat beranda toko Anda dengan tema:{" "}
              {themes.map((t, i) => (
                <span key={t.value}>
                  {i > 0 && " · "}
                  <Link href={`/seller/settings/preview?theme=${t.value}`} data-testid={`settings-preview-${t.value}`} className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">
                    {themeLabel[t.value]}
                  </Link>
                </span>
              ))}{" "}
              <span className="text-muted-foreground">(pratinjau, belum disimpan)</span>
            </p>
          )}
          <p className="text-xs text-muted-foreground">Ganti tema hanya mengubah tampilan; produk, koleksi, halaman dan checkout tidak berubah.</p>
        </fieldset>
        {owner && (
          <div>
            <SubmitButton>Simpan pengaturan</SubmitButton>
          </div>
        )}
      </form>
      <section id="logo" aria-labelledby="settings-logo-heading" className="grid gap-3 rounded-lg border p-4" data-testid="settings-logo">
        <h2 id="settings-logo-heading" className="font-medium">Logo toko</h2>
        {s.logo ? (
          <div className="storefront-tokens flex min-h-16 items-center rounded-md border bg-background px-4 py-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- widths are rendered at upload (D-54); the optimizer is off */}
            <img {...logoImage("/seller/settings", s.logo)} alt={`Logo ${s.name}`} className={LOGO_CLASS} data-testid="settings-logo-image" />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Belum ada logo. Bagian atas toko, checkout dan halaman status pesanan menampilkan nama toko.</p>
        )}
        {owner && (
          <form action={uploadLogoAction} className="grid gap-2">
            <CsrfField />
            <Label htmlFor="logo-file">Pilih berkas logo</Label>
            <Input id="logo-file" name="logo" type="file" required accept="image/png,image/jpeg,image/webp" aria-describedby="logo-help" />
            <p id="logo-help" className="text-xs text-muted-foreground">
              PNG, JPG atau WebP, maksimal 5 MB. Tampil setinggi 32 sampai 40 px di bagian atas toko, checkout dan halaman status pesanan, dengan nama toko sebagai teks
              alternatifnya. Logo berlatar transparan atau putih paling rapi.
            </p>
            <div className="flex flex-wrap gap-2">
              <SubmitButton pendingText="Mengunggah…">{s.logo ? "Ganti logo" : "Unggah logo"}</SubmitButton>
            </div>
          </form>
        )}
        {owner && s.logo && (
          <form action={removeLogoAction}>
            <CsrfField />
            <ConfirmSubmit variant="outline" message="Hapus logo toko? Toko kembali menampilkan nama toko.">Hapus logo</ConfirmSubmit>
          </form>
        )}
      </section>
      <section aria-labelledby="settings-terms-heading" className="grid gap-1.5 rounded-lg border p-4 text-sm" data-testid="settings-terms-notice">
        <h2 id="settings-terms-heading" className="font-medium">Syarat penjual (versi {terms.current.version}{terms.current.isDraft ? " · draf" : ""})</h2>
        <p className="text-muted-foreground">
          {terms.acceptedCurrent
            ? `Pemilik toko sudah menyetujui syarat penjual versi ${terms.current.version}.`
            : terms.needsReacceptance
              ? `Versi baru (${terms.current.version}) tersedia. Layanan yang berjalan tidak terganggu; pemilik toko perlu menyetujui versi terbaru sebelum menyimpan kunci penyedia atau rekening bank baru.`
              : `Pemilik toko perlu menyetujui syarat penjual versi ${terms.current.version} sebelum menyimpan kunci penyedia atau rekening bank.`}
        </p>
        {owner && (
          <p>
            <Link href="/seller/payments#syarat-penjual" className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">
              Baca syarat penjual di Akun penyedia
            </Link>
          </p>
        )}
      </section>
    </section>
  );
}
