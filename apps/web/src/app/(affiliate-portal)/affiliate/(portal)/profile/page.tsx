import { CsrfField } from "@/lib/auth-csrf-form";
import { SecurityEnrol } from "@/app/(identity)/account/security/security-enrol";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { affiliateAccountStatusLabel, affiliateAccountStatusTone } from "@/lib/affiliate";
import { affiliateSession } from "@/lib/context";
import { BANKS } from "@/lib/finance";
import { tanggal } from "@/lib/format";
import { db, ownBankDetails } from "@bukalaris/db";
import { redirect } from "next/navigation";
import { saveBankDetailsAction } from "../../actions";

export const metadata = { title: "Profil & Rekening — Portal Afiliasi" };

const SAVED_LABEL: Record<string, string> = {
  bank_saved: "Rekening penerima komisi berhasil disimpan. Pemberitahuan telah dikirim ke email Anda.",
};

export default async function AffiliateProfilePage({ searchParams }: PageProps<"/affiliate/profile">) {
  const s = await affiliateSession();
  if (!s) redirect("/affiliate/login");
  if (!s.ctx.ok) redirect("/affiliate");
  const { affiliate } = s.ctx;
  const { error, saved } = await searchParams;
  const savedKey = typeof saved === "string" ? saved : undefined;
  const bank = await ownBankDetails(db(), affiliate.id);

  return (
    <section className="grid max-w-3xl gap-6">
      <PageHeader
        title="Profil, keamanan, dan rekening"
        description="Kelola verifikasi dua langkah dan rekening penerima komisi yang dibayarkan oleh penjual toko."
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      {/* 1. Info akun */}
      <section aria-labelledby="profile-info-heading" className="grid gap-3 rounded-lg border p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="profile-info-heading" className="text-base font-semibold">Akun afiliasi</h2>
          <StatusBadge
            label={affiliateAccountStatusLabel[affiliate.status] ?? affiliate.status}
            tone={affiliateAccountStatusTone[affiliate.status] ?? "outline"}
          />
        </div>
        <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[max-content_minmax(0,1fr)]">
          <dt className="text-muted-foreground">Nama tampilan</dt>
          <dd className="font-medium">{affiliate.displayName}</dd>
          <dt className="text-muted-foreground">Email</dt>
          <dd>{affiliate.email}</dd>
          <dt className="text-muted-foreground">Terdaftar sejak</dt>
          <dd>{tanggal(affiliate.createdAt)}</dd>
        </dl>
      </section>

      {/* 2. Verifikasi dua langkah (TOTP) */}
      <section aria-labelledby="profile-mfa-heading" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="affiliate-mfa-section">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="profile-mfa-heading" className="text-base font-semibold">Verifikasi dua langkah (TOTP)</h2>
          <StatusBadge
            label={affiliate.twoFactorEnabled ? "Aktif" : "Belum aktif"}
            tone={affiliate.twoFactorEnabled ? "success" : "warning"}
            data-testid="affiliate-mfa-status"
          />
        </div>
        {affiliate.twoFactorEnabled ? (
          <p className="text-xs text-muted-foreground">
            Verifikasi dua langkah aktif di akun Anda. Setiap perubahan rekening penerima komisi memerlukan kode 6 digit baru dari aplikasi autentikator.
          </p>
        ) : (
          <div className="grid gap-3">
            <p className="text-xs text-muted-foreground">
              Aktifkan verifikasi dua langkah terlebih dahulu sebelum menambahkan atau mengubah rekening penerima komisi.
            </p>
            <SecurityEnrol email={affiliate.email} next="/affiliate/profile" />
          </div>
        )}
      </section>

      {/* 3. Rekening penerima komisi */}
      <section aria-labelledby="profile-bank-heading" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="affiliate-bank-section">
        <h2 id="profile-bank-heading" className="text-base font-semibold">Rekening penerima komisi</h2>
        <p className="text-xs text-muted-foreground">
          Nomor rekening Anda selalu disamarkan di tampilan ini dan hanya ditampilkan utuh kepada pemilik toko saat toko tersebut memiliki komisi berstatus siap dibayar untuk Anda. Setiap perubahan dicatat di audit dan dikirim pemberitahuan ke email Anda.
        </p>
        {bank ? (
          <dl className="grid gap-x-4 gap-y-1.5 rounded-md border bg-muted/20 p-3 sm:grid-cols-[max-content_minmax(0,1fr)]" data-testid="own-bank-current">
            <dt className="text-muted-foreground">Bank</dt>
            <dd className="font-medium">{bank.bankCode}</dd>
            <dt className="text-muted-foreground">Nomor rekening</dt>
            <dd className="font-mono" data-testid="own-bank-masked">{bank.account}</dd>
            <dt className="text-muted-foreground">Nama pemilik</dt>
            <dd>{bank.holderName}</dd>
            <dt className="text-muted-foreground">Terakhir diubah</dt>
            <dd className="text-xs text-muted-foreground">{tanggal(bank.changedAt)}</dd>
          </dl>
        ) : (
          <p className="text-xs text-muted-foreground">Belum ada rekening tersimpan.</p>
        )}

        <form action={saveBankDetailsAction} className="grid gap-3 border-t pt-3" aria-label="Simpan rekening penerima komisi">
          <CsrfField />
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="aff-bank-code">Bank</Label>
              <NativeSelect id="aff-bank-code" name="bankCode" defaultValue={bank?.bankCode ?? "BCA"}>
                {BANKS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="aff-bank-number">Nomor rekening</Label>
              <Input id="aff-bank-number" name="accountNumber" inputMode="numeric" pattern="[0-9]{5,24}" required autoComplete="off" placeholder="5–24 angka" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="aff-bank-holder">Nama pemilik rekening</Label>
              <Input id="aff-bank-holder" name="holderName" required minLength={2} maxLength={120} autoComplete="off" />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="aff-bank-totp">Kode verifikasi dua langkah (6 angka)</Label>
            <Input
              id="aff-bank-totp"
              name="code"
              inputMode="numeric"
              pattern="[0-9 ]{6,7}"
              autoComplete="one-time-code"
              required
              disabled={!affiliate.twoFactorEnabled}
              className="sm:max-w-48"
            />
            {!affiliate.twoFactorEnabled && (
              <p className="text-xs text-muted-foreground">Aktifkan verifikasi dua langkah di bagian atas terlebih dahulu.</p>
            )}
          </div>
          <SubmitButton className="sm:justify-self-start" disabled={!affiliate.twoFactorEnabled} pendingText="Menyimpan…">
            {bank ? "Ganti rekening" : "Simpan rekening"}
          </SubmitButton>
        </form>
      </section>
    </section>
  );
}
