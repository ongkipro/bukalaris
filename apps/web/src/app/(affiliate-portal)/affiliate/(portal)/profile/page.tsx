import { ACCOUNT_SAVED, DeviceList } from "@/app/(identity)/account/security/device-list";
import { PasswordForm } from "@/app/(identity)/account/security/password-form";
import { SecurityEnrol } from "@/app/(identity)/account/security/security-enrol";
import { ConsoleSection, Facts } from "@/components/console-section";
import { FormGuard } from "@/components/form-guard";
import { KeepForm } from "@/components/keep-form";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { affiliateAccountStatusLabel, affiliateAccountStatusTone } from "@/lib/affiliate";
import { affiliateSession, toAffiliateLogin } from "@/lib/context";
import { BANKS } from "@/lib/finance";
import { tanggal } from "@/lib/format";
import { db, ownBankDetails } from "@bukalaris/db";
import { cn } from "cn";
import { redirect } from "next/navigation";
import { saveBankDetailsAction } from "../../actions";
import { keepPanelClass } from "../_panel";

export const metadata = { title: "Profil & Rekening — Portal Afiliasi" };

const SAVED_LABEL: Record<string, string> = {
  ...ACCOUNT_SAVED,
  bank_saved: "Rekening tersimpan. Pemberitahuannya dikirim ke emailmu.",
};

export default async function AffiliateProfilePage({ searchParams }: PageProps<"/affiliate/profile">) {
  const s = await affiliateSession();
  if (!s) return toAffiliateLogin();
  if (!s.ctx.ok) redirect("/affiliate");
  const { affiliate } = s.ctx;
  const { error, saved } = await searchParams;
  const savedKey = typeof saved === "string" ? saved : undefined;
  const bank = await ownBankDetails(db(), affiliate.id);

  // Beside each other on the page for the first account, one under the other in the panel that changes it.
  const bankFields = (
    <>
      <div className={cn("grid gap-4", !bank && "sm:grid-cols-[7rem_minmax(0,14rem)_minmax(0,1fr)]")}>
        <div className="grid content-start gap-2">
          <Label htmlFor="aff-bank-code">Bank</Label>
          <NativeSelect id="aff-bank-code" name="bankCode" defaultValue={bank?.bankCode ?? "BCA"}>
            {BANKS.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor="aff-bank-number">Nomor rekening</Label>
          <Input id="aff-bank-number" name="accountNumber" inputMode="numeric" pattern="[0-9]{5,24}" required autoComplete="off" placeholder="5–24 angka" />
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor="aff-bank-holder">Nama pemilik rekening</Label>
          <Input id="aff-bank-holder" name="holderName" required minLength={2} maxLength={120} autoComplete="off" />
        </div>
      </div>
      <div className="grid content-start gap-2">
        <Label htmlFor="aff-bank-totp">Kode verifikasi dua langkah (6 angka)</Label>
        <Input
          id="aff-bank-totp"
          name="code"
          inputMode="numeric"
          pattern="[0-9 ]{6,7}"
          autoComplete="one-time-code"
          required
          className="sm:max-w-48"
        />
      </div>
    </>
  );

  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader title="Profil dan rekening" />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      <ConsoleSection id="profile-bank-heading" title="Rekening" split description="Nomor lengkap hanya terlihat oleh pemilik toko saat ada komisi siap dibayar." className="text-sm" data-testid="affiliate-bank-section">
        {bank && (
          <div data-testid="own-bank-current">
            <Facts
              columns={2}
              items={[
                ["Bank", <span key="b" className="font-medium">{bank.bankCode}</span>],
                ["Nomor rekening", <span key="a" className="font-mono" data-testid="own-bank-masked">{bank.account}</span>],
                ["Nama pemilik", bank.holderName],
                ["Terakhir diubah", tanggal(bank.changedAt)],
              ]}
            />
          </div>
        )}
        {!affiliate.twoFactorEnabled ? (
          <div className="grid gap-4" data-testid="affiliate-mfa-section">
            <h3 id="profile-mfa-heading" className="scroll-mt-24 font-semibold">Aktifkan verifikasi dua langkah dulu</h3>
            <SecurityEnrol email={affiliate.email} next="/affiliate/profile" intro="Konfirmasi kata sandimu untuk mulai mengaktifkan verifikasi dua langkah." />
          </div>
        ) : bank ? (
          <div>
            <SidePanel name="rekening" title="Ganti rekening" triggerVariant="outline" trigger="Ganti rekening">
              <KeepForm action={saveBankDetailsAction} className={keepPanelClass} aria-label="Ganti rekening penerima komisi">
                <PanelBody>{bankFields}</PanelBody>
                <PanelFooter><SubmitButton>Simpan rekening</SubmitButton></PanelFooter>
              </KeepForm>
            </SidePanel>
          </div>
        ) : (
          <KeepForm action={saveBankDetailsAction} className="grid gap-4" aria-label="Simpan rekening penerima komisi">
            {bankFields}
            <SubmitButton className="sm:justify-self-start">Simpan rekening</SubmitButton>
            <FormGuard />
          </KeepForm>
        )}
      </ConsoleSection>

      <ConsoleSection
        id="profile-info-heading"
        title="Akun afiliasi"
        split
        action={
          <StatusBadge
            label={affiliateAccountStatusLabel[affiliate.status] ?? affiliate.status}
            tone={affiliateAccountStatusTone[affiliate.status] ?? "outline"}
          />
        }
        className="text-sm"
      >
        <Facts
          columns={2}
          items={[
            ["Nama tampilan", <span key="n" className="font-medium">{affiliate.displayName}</span>],
            ["Email", affiliate.email],
            ["Terdaftar sejak", tanggal(affiliate.createdAt)],
          ]}
        />
      </ConsoleSection>

      {affiliate.twoFactorEnabled && (
        <ConsoleSection id="profile-mfa-heading" title="Verifikasi dua langkah" split action={<StatusBadge label="Aktif" tone="success" data-testid="affiliate-mfa-status" />} className="text-sm" data-testid="affiliate-mfa-section">
          <p className="text-muted-foreground">Kodenya diminta setiap kali ganti rekening.</p>
        </ConsoleSection>
      )}

      <ConsoleSection id="password-heading" title="Kata sandi" split className="text-sm">
        <div><SidePanel name="sandi" title="Ganti kata sandi" triggerVariant="outline" trigger="Ganti kata sandi"><PanelBody><PasswordForm page="/affiliate/profile" /></PanelBody></SidePanel></div>
      </ConsoleSection>
      <ConsoleSection id="devices-heading" title="Perangkat yang masuk" split className="text-sm">
        <DeviceList page="/affiliate/profile" />
      </ConsoleSection>
    </section>
  );
}
