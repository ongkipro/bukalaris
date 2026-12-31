import { Notice } from "@/components/notice";
import { Badge } from "@/components/ui/badge";
import { portalCsrfToken } from "@/lib/auth-csrf";
import { currentUser, isOperator as checkOperator, isStaffIdentity, signInHome } from "@/lib/context";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ACCOUNT_SAVED, DeviceList } from "./device-list";
import { MfaManage } from "./mfa-manage";
import { PasswordForm } from "./password-form";
import { SecurityEnrol } from "./security-enrol";

export const metadata = { title: "Keamanan akun — Bukalaris" };

/** Where the link and the enrolment may lead back to: exact paths only, never a prefix or an address (no open redirect). */
const RETURN_TO: readonly unknown[] = ["/admin", "/seller/payments", "/seller/customers", "/seller/shipping/account"];

export default async function SecurityPage({ searchParams }: PageProps<"/account/security">) {
  const user = await currentUser();
  if (!user) redirect("/login?next=/account/security");
  const { next, mfa, error, saved } = await searchParams;
  const savedText = typeof saved === "string" ? ACCOUNT_SAVED[saved] : undefined;
  const csrf = await portalCsrfToken();
  const isOperator = await checkOperator(user.id);
  const target = typeof next === "string" && RETURN_TO.includes(next) && (next !== "/admin" || isOperator) ? next : await signInHome();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">Keamanan akun</h1>
        {/* Not "Belum aktif": the enrolment below switches it on without a new page, so its backup codes stay in view. */}
        {user.twoFactorEnabled && <Badge>Verifikasi dua langkah aktif</Badge>}
      </div>
      <p className="text-sm break-words text-muted-foreground">
        {user.email}
        {isOperator && !user.twoFactorEnabled && " · Staf Owner console wajib mengaktifkan verifikasi dua langkah sebelum membuka Owner console."}
      </p>
      {/* A refused CSRF check redirects here with `?error=` (review P3). */}
      <Notice error={error} saved={savedText} savedText={savedText} />
      {!user.twoFactorEnabled && (
        <Notice saved={mfa === "off" ? "1" : undefined} savedText="Verifikasi dua langkah dinonaktifkan. Pemberitahuan dikirim ke email akun." />
      )}
      {user.twoFactorEnabled ? (
        <Link href={target} className="inline-flex min-h-11 w-fit items-center rounded-sm py-1 text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-6">
          Lanjut ke {target === "/admin" ? "Owner console" : "Seller Admin"}
        </Link>
      ) : (
        !isOperator && (
          <Link href={target} className="inline-flex min-h-11 w-fit items-center rounded-sm py-1 text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-6">
            Kembali ke Seller Admin
          </Link>
        )
      )}
      <section aria-labelledby="mfa-heading" className="grid gap-3 border-t pt-4">
        <h2 id="mfa-heading" className="font-medium">Verifikasi dua langkah</h2>
        {user.twoFactorEnabled ? (
          <>
            <p className="text-sm">
              Setiap kali masuk, kamu diminta kode dari aplikasi autentikator. Kode cadangan yang kamu simpan dapat dipakai jika
              aplikasi tidak tersedia.
            </p>
            <MfaManage canDisable={!(await isStaffIdentity(user.id))} csrf={csrf} />
          </>
        ) : (
          <SecurityEnrol email={user.email} next={target} />
        )}
      </section>
      <section aria-labelledby="password-heading" className="grid gap-3 border-t pt-4">
        <h2 id="password-heading" className="font-medium">Ganti kata sandi</h2>
        <PasswordForm page="/account/security" csrf={csrf} />
      </section>
      <section aria-labelledby="devices-heading" className="grid gap-3 border-t pt-4">
        <h2 id="devices-heading" className="font-medium">Perangkat yang masuk</h2>
        <DeviceList page="/account/security" csrf={csrf} />
      </section>
    </>
  );
}
