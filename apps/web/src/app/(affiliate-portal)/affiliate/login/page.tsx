import { Notice } from "@/components/notice";
import { affiliateNext } from "@/lib/affiliate";
import { AffiliateLoginForm } from "./login-form";

export const metadata = { title: "Masuk Portal Afiliasi — Bukalaris" };

export default async function AffiliateLoginPage({ searchParams }: PageProps<"/affiliate/login">) {
  const { next, error, verified } = await searchParams;
  const verifiedKey = typeof verified === "string" ? verified : undefined;
  return (
    <>
      <div>
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">Masuk Portal Afiliasi</h1>
      </div>
      <Notice error={error} saved={verifiedKey} savedText="Email terverifikasi dan akun afiliasi aktif. Masuk untuk mulai." />
      <AffiliateLoginForm next={affiliateNext(next)} />
    </>
  );
}
