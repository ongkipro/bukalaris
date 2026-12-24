import { affiliateNext, SELLER_PAYS_DISCLOSURE, withNext } from "@/lib/affiliate";
import { Notice } from "@/components/notice";
import { PasswordInput } from "@/components/password-input";
import { SubmitButton } from "@/components/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Link from "next/link";
import { registerAffiliateAccountAction } from "./actions";

export const metadata = { title: "Daftar Akun Afiliasi — Bukalaris" };

export default async function AffiliateApplyPage({ searchParams }: PageProps<"/affiliate/apply">) {
  const { submitted, error, next: rawNext } = await searchParams;
  const next = affiliateNext(rawNext);
  const isSubmitted = submitted === "1";

  return (
    <>
      <div>
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">Daftar Akun Afiliasi Bukalaris</h1>
      </div>
      <p role="note" data-testid="apply-seller-pays-notice" className="text-sm text-muted-foreground">
        {SELLER_PAYS_DISCLOSURE}
      </p>
      <Notice error={error} />
      {isSubmitted ? (
        <div role="status" data-testid="signup-queued" className="grid gap-3 rounded-lg bg-success-soft p-4 text-sm text-success">
          <p className="font-medium">Pendaftaran diterima.</p>
          <p className="text-sm">
            Kalau email itu bisa dipakai, tautan verifikasinya sudah dikirim (berlaku 24 jam).
          </p>
          <Link href={withNext("/affiliate/login", next)} className="inline-flex min-h-6 w-fit items-center font-medium underline underline-offset-4">
            Ke halaman masuk
          </Link>
        </div>
      ) : (
        <form action={registerAffiliateAccountAction} className="grid gap-4" aria-label="Pendaftaran akun afiliasi">
          <input type="hidden" name="next" value={next} />
          <div className="grid gap-2">
            <Label htmlFor="reg-name">Nama tampilan</Label>
            <Input className="h-11" id="reg-name" name="displayName" required minLength={2} maxLength={80} autoComplete="name" placeholder="Nama yang terlihat oleh penjual toko" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="reg-email">Email</Label>
            <Input className="h-11" id="reg-email" name="email" type="email" required maxLength={254} autoComplete="email" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="reg-phone">Nomor HP / WhatsApp</Label>
            <Input className="h-11" id="reg-phone" name="phone" type="tel" required maxLength={40} autoComplete="tel" placeholder="08xxxxxxxxxx" aria-describedby="reg-phone-help" />
            <p id="reg-phone-help" className="text-xs text-muted-foreground">Untuk keamanan dan mencegah rujukan sendiri, tidak dibagikan ke penjual.</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="reg-password">Kata sandi</Label>
            <PasswordInput id="reg-password" name="password" required minLength={8} maxLength={128} autoComplete="new-password" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="reg-confirm">Konfirmasi kata sandi</Label>
            <PasswordInput id="reg-confirm" name="confirm" required minLength={8} maxLength={128} autoComplete="new-password" />
          </div>
          <label className="flex min-h-11 items-start gap-2.5 text-sm">
            <Checkbox name="agreed" required className="mt-0.5" />
            <span>Saya memahami bahwa komisi afiliasi dibayarkan langsung oleh penjual toko dan Bukalaris tidak memegang atau menjamin pembayaran komisi.</span>
          </label>
          <SubmitButton className="h-11 w-full" pendingText="Mendaftar…">Daftar akun afiliasi</SubmitButton>
          <p className="text-sm text-muted-foreground">
            Sudah punya akun?{" "}
            <Link href={withNext("/affiliate/login", next)} className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4">
              Masuk di sini
            </Link>
          </p>
        </form>
      )}
    </>
  );
}
