import { affiliateNext, SELLER_PAYS_DISCLOSURE, withNext } from "@/lib/affiliate";
import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import Link from "next/link";
import { ApplyForm } from "./apply-form";

export const metadata = { title: "Daftar Akun Afiliasi — Bukalaris" };

export default async function AffiliateApplyPage({ searchParams }: PageProps<"/affiliate/apply">) {
  const { submitted, next: rawNext } = await searchParams;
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
      {isSubmitted ? (
        <div role="status" data-testid="signup-queued" className="grid gap-3 rounded-lg bg-success-soft p-4 text-sm text-success">
          <p className="font-medium">Pendaftaran diterima.</p>
          <p className="text-sm">
            Kalau email itu bisa dipakai, tautan verifikasinya sudah dikirim (berlaku 24 jam).
          </p>
          <Link href={withNext("/affiliate/login", next)} className="inline-flex min-h-11 w-fit items-center font-medium underline underline-offset-4 sm:min-h-6">
            Ke halaman masuk
          </Link>
        </div>
      ) : (
        <ApplyForm next={next} termsHref={`${surfaceOriginsFromEnv(process.env).platformOrigin}/syarat-afiliasi`} />
      )}
    </>
  );
}
