import { Notice } from "@/components/notice";
import { SubmitButton } from "@/components/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SELLER_PAYS_DISCLOSURE } from "@/lib/affiliate";
import Link from "next/link";
import { registerAffiliateAccountAction } from "./actions";

export const metadata = { title: "Daftar Akun Afiliasi — Bukalaris" };

export default async function AffiliateApplyPage({ searchParams }: PageProps<"/affiliate/apply">) {
  const { submitted, error } = await searchParams;
  const isSubmitted = submitted === "1";

  return (
    <main className="flex flex-1 items-center justify-center p-4 py-8">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">Daftar Akun Afiliasi Bukalaris</CardTitle>
          <CardDescription>
            Buat satu akun afiliasi platform, verifikasi alamat email Anda, lalu ajukan bergabung ke toko yang membuka program afiliasi.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <p role="note" data-testid="apply-seller-pays-notice" className="rounded-md border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
            {SELLER_PAYS_DISCLOSURE}
          </p>
          <Notice error={error} />
          {isSubmitted ? (
            <div role="status" data-testid="signup-queued" className="grid gap-3 rounded-md bg-emerald-500/10 p-4 text-sm text-emerald-900 dark:text-emerald-200">
              <p className="font-medium">Permintaan pendaftaran diterima.</p>
              <p className="text-xs leading-relaxed">
                Jika alamat email tersebut dapat digunakan untuk akun afiliasi baru, tautan verifikasi berlaku 24 jam telah dikirim ke email Anda. Buka tautan tersebut untuk mengaktifkan akun, lalu masuk ke Portal Afiliasi.
              </p>
              <Link href="/affiliate/login" className="inline-flex min-h-6 w-fit items-center font-medium underline underline-offset-4">
                Ke halaman masuk
              </Link>
            </div>
          ) : (
            <form action={registerAffiliateAccountAction} className="grid gap-3.5" aria-label="Pendaftaran akun afiliasi">
              <div className="grid gap-1.5">
                <Label htmlFor="reg-name">Nama tampilan</Label>
                <Input id="reg-name" name="displayName" required minLength={2} maxLength={80} autoComplete="name" placeholder="Nama yang terlihat oleh penjual toko" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="reg-email">Email</Label>
                <Input id="reg-email" name="email" type="email" required maxLength={254} autoComplete="email" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="reg-phone">Nomor HP / WhatsApp</Label>
                <Input id="reg-phone" name="phone" type="tel" required maxLength={40} autoComplete="tel" placeholder="08xxxxxxxxxx" aria-describedby="reg-phone-help" />
                <p id="reg-phone-help" className="text-xs text-muted-foreground">Hanya digunakan untuk keamanan sistem dan pencegahan rujukan sendiri; tidak dibagikan ke penjual.</p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="reg-password">Kata sandi</Label>
                <Input id="reg-password" name="password" type="password" required minLength={8} maxLength={128} autoComplete="new-password" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="reg-confirm">Konfirmasi kata sandi</Label>
                <Input id="reg-confirm" name="confirm" type="password" required minLength={8} maxLength={128} autoComplete="new-password" />
              </div>
              <label className="flex min-h-6 items-start gap-2 text-xs leading-relaxed">
                <input type="checkbox" name="agreed" required className="mt-0.5 size-4 shrink-0 accent-foreground" />
                <span>Saya memahami bahwa komisi afiliasi dibayarkan langsung oleh penjual toko dan Bukalaris tidak memegang atau menjamin pembayaran komisi.</span>
              </label>
              <SubmitButton pendingText="Mendaftar…">Daftar akun afiliasi</SubmitButton>
              <p className="text-sm text-muted-foreground">
                Sudah punya akun?{" "}
                <Link href="/affiliate/login" className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4">
                  Masuk di sini
                </Link>
              </p>
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
