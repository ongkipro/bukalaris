import { Notice } from "@/components/notice";
import { NoticeMessage } from "@/components/notice-message";
import { SubmitButton } from "@/components/submit-button";
import { affiliateNext, withNext } from "@/lib/affiliate";
import { previewAffiliateVerifyToken } from "@/lib/context";
import Link from "next/link";
import { verifyAffiliateEmailAction } from "../../actions";

export const metadata = { title: "Verifikasi Akun Afiliasi — Bukalaris" };

export default async function AffiliateVerifyPage({
  params,
  searchParams,
}: PageProps<"/affiliate/apply/verify/[token]">) {
  const { token } = await params;
  const { error, status, next: rawNext } = await searchParams;
  const next = affiliateNext(rawNext);
  const preview = await previewAffiliateVerifyToken(token);
  const expired = status === "expired" || preview.status === "expired";

  return (
    <>
      <div>
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">Verifikasi email afiliasi</h1>
      </div>
      <Notice error={error} />
      {preview.status === "valid" ? (
        <form action={verifyAffiliateEmailAction.bind(null, token, next)} className="grid gap-4">
          <p>
            Aktifkan akun afiliasi untuk <strong>{preview.email}</strong>?
          </p>
          <SubmitButton className="h-11 w-full" pendingText="Mengaktifkan…">Verifikasi dan aktifkan akun</SubmitButton>
        </form>
      ) : (
        <div className="grid gap-3">
          {!error && (
            <NoticeMessage tone="error">
              {expired
                ? "Tautan verifikasi sudah kedaluwarsa. Daftar lagi untuk tautan baru."
                : "Tautan verifikasi tidak valid atau sudah digunakan."}
            </NoticeMessage>
          )}
          <div className="flex flex-wrap gap-4">
            <Link href={withNext("/affiliate/apply", next)} className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">
              Daftar ulang
            </Link>
            <Link href={withNext("/affiliate/login", next)} className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">
              Ke halaman masuk
            </Link>
          </div>
        </div>
      )}
    </>
  );
}
