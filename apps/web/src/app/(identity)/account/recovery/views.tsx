import { Notice } from "@/components/notice";
import Link from "next/link";
import { RecoveryForm, type RecoveryPath } from "./recovery-form";
import { ResetForm } from "./reset/reset-form";

/** The recovery pages of AU-02 and of the affiliate host (C14): the same two forms, with the paths of the surface they are on. */
type Paths = { recoveryPath: RecoveryPath; loginPath: "/login" | "/affiliate/login" };
const linkClass = "inline-flex min-h-11 w-fit items-center rounded-sm py-1 text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-6";

export function RecoveryView({ recoveryPath, loginPath }: Paths) {
  return (
    <>
      <div>
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">Lupa kata sandi</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Masukkan email akun. Jika terdaftar, kami kirimkan tautan untuk mengatur ulang kata sandi.
        </p>
      </div>
      <RecoveryForm recoveryPath={recoveryPath} />
      <Link href={loginPath} className={linkClass}>
        Kembali ke halaman masuk
      </Link>
    </>
  );
}

export function ResetView({ token, error, recoveryPath, loginPath }: Paths & { token: string | string[] | undefined; error: string | string[] | undefined }) {
  // Better Auth's callback redirects here with ?token= when the link is valid, or ?error=INVALID_TOKEN.
  const valid = typeof token === "string" && token.length > 0 && !error;
  return (
    <>
      <div>
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">Atur ulang kata sandi</h1>
        {valid && <p className="mt-2 text-sm text-muted-foreground">Buat kata sandi baru.</p>}
      </div>
      {valid ? (
        <ResetForm token={token} recoveryPath={recoveryPath} loginPath={loginPath} />
      ) : (
        <>
          <Notice alert="Tautan ini tidak valid atau sudah kedaluwarsa. Tautan hanya berlaku 60 menit dan sekali pakai." />
          <Link href={recoveryPath} className={linkClass}>Minta tautan baru</Link>
        </>
      )}
    </>
  );
}
