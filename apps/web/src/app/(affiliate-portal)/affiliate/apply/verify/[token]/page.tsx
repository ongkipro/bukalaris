import { Notice } from "@/components/notice";
import { SubmitButton } from "@/components/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { previewAffiliateVerifyToken } from "@/lib/context";
import Link from "next/link";
import { verifyAffiliateEmailAction } from "../../actions";

export const metadata = { title: "Verifikasi Akun Afiliasi — Bukalaris" };

export default async function AffiliateVerifyPage({
  params,
  searchParams,
}: PageProps<"/affiliate/apply/verify/[token]">) {
  const { token } = await params;
  const { error, status } = await searchParams;
  const preview = await previewAffiliateVerifyToken(token);
  const expired = status === "expired" || preview.status === "expired";

  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">Verifikasi email afiliasi</CardTitle>
          <CardDescription>Konfirmasi alamat email untuk mengaktifkan akun afiliasi Anda.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <Notice error={error} />
          {preview.status === "valid" ? (
            <form action={verifyAffiliateEmailAction.bind(null, token)} className="grid gap-4">
              <p>
                Aktifkan akun afiliasi atas nama <strong>{preview.displayName}</strong> ({preview.email})?
              </p>
              <SubmitButton pendingText="Mengaktifkan…">Verifikasi dan aktifkan akun</SubmitButton>
            </form>
          ) : (
            <div className="grid gap-3">
              {!error && (
                <p role="alert" className="rounded-md bg-destructive/10 p-3 text-destructive">
                  {expired
                    ? "Tautan verifikasi sudah kedaluwarsa. Silakan daftar ulang."
                    : "Tautan verifikasi tidak valid atau sudah digunakan."}
                </p>
              )}
              <div className="flex flex-wrap gap-4">
                <Link href="/affiliate/apply" className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">
                  Daftar ulang
                </Link>
                <Link href="/affiliate/login" className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">
                  Ke halaman masuk
                </Link>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
