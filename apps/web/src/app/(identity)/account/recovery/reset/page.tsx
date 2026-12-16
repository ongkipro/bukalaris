import { Notice } from "@/components/notice";
import Link from "next/link";
import { ResetForm } from "./reset-form";

export const metadata = { title: "Atur ulang kata sandi — Bukalaris" };

export default async function ResetPage({ searchParams }: PageProps<"/account/recovery/reset">) {
  const { token, error } = await searchParams;
  // Better Auth's callback redirects here with ?token= when the link is valid, or ?error=INVALID_TOKEN.
  const valid = typeof token === "string" && token.length > 0 && !error;
  return (
    <>
      <div>
        <h1 className="text-xl font-semibold">Atur ulang kata sandi</h1>
        {valid && <p className="mt-1 text-sm text-muted-foreground">Buat kata sandi baru untuk akun Anda.</p>}
      </div>
      {valid ? (
        <ResetForm token={token} />
      ) : (
        <>
          <Notice alert="Tautan ini tidak valid atau sudah kedaluwarsa. Tautan hanya berlaku 60 menit dan sekali pakai." />
          <Link href="/account/recovery" className="inline-flex min-h-6 w-fit items-center rounded-sm py-1 text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50">Minta tautan baru</Link>
        </>
      )}
    </>
  );
}
