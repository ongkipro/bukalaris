import { Notice } from "@/components/notice";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AffiliateLoginForm } from "./login-form";

export const metadata = { title: "Masuk Portal Afiliasi — Bukalaris" };

export default async function AffiliateLoginPage({ searchParams }: PageProps<"/affiliate/login">) {
  const { next, error, verified } = await searchParams;
  // Strictly internal affiliate destinations only (no open redirect, no cross-surface hop).
  const target = typeof next === "string" && /^\/affiliate(\/[a-z0-9/-]*)?$/.test(next) ? next : "/affiliate";
  const verifiedKey = typeof verified === "string" ? verified : undefined;
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">Masuk Portal Afiliasi</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Notice
            error={error}
            saved={verifiedKey}
            savedText="Alamat email terverifikasi dan akun afiliasi Anda aktif. Silakan masuk."
          />
          <AffiliateLoginForm next={target} />
        </CardContent>
      </Card>
    </main>
  );
}
