"use client";

import { CopyButton } from "@/components/copy-button";
import { NoticeMessage } from "@/components/notice-message";
import { QrSvg } from "@/components/qr-svg";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authPost } from "@/lib/auth-client";
import { useState } from "react";

type Enrolment = { totpURI: string; backupCodes: string[] };

/**
 * TOTP enrolment through Better Auth's two-factor HTTP routes: password → secret +
 * backup codes → verify a code → done. The otpauth URI is shown as a QR code (T-17, `QrSvg`), with the secret as a manual
 * key and the URI itself for apps that accept pasting.
 */
export function SecurityEnrol({ email, next, intro = "Aktifkan verifikasi dua langkah. Konfirmasi kata sandimu untuk mulai." }: { email: string; next: string; intro?: string }) {
  const [step, setStep] = useState<"password" | "verify" | "done">("password");
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function start(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await authPost("/two-factor/enable", { password: new FormData(e.currentTarget).get("password"), method: "totp" });
    setPending(false);
    if (!res.ok) return setError(res.status === 429 ? "Terlalu banyak percobaan atau layanan sedang sibuk. Coba lagi sebentar lagi." : "Kata sandi salah.");
    setEnrolment(res.data as Enrolment);
    setStep("verify");
  }

  async function verify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s/g, "");
    const res = await authPost("/two-factor/verify-totp", { code });
    if (!res.ok) {
      setPending(false);
      if (res.code === "MFA_ATTEMPTS_EXCEEDED") return setError("Terlalu banyak kode yang salah. Tunggu beberapa menit lalu coba lagi.");
      if (res.status === 503) return setError("Layanan sedang sibuk. Coba lagi sebentar lagi.");
      return setError(res.status === 429 ? "Terlalu banyak percobaan atau layanan sedang sibuk. Tunggu sebentar lalu coba lagi." : "Kode tidak cocok. Periksa jam perangkat dan coba kode berikutnya.");
    }
    // Sessions opened before enrolment never passed a second factor: drop them.
    await authPost("/revoke-other-sessions", {});
    setPending(false);
    setStep("done");
  }

  const secret = enrolment ? new URL(enrolment.totpURI).searchParams.get("secret") ?? "" : "";

  if (step === "done" && enrolment)
    return (
      <div className="grid gap-4">
        <NoticeMessage tone="success">
          Verifikasi dua langkah aktif. Simpan kode cadangan di bawah ini di tempat aman; setiap kode hanya berlaku sekali dan tidak ditampilkan lagi.
        </NoticeMessage>
        <ul aria-label="Kode cadangan" className="grid grid-cols-2 gap-1 rounded-md border p-3 font-mono text-sm">
          {enrolment.backupCodes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CopyButton daily value={enrolment.backupCodes.join("\n")} label="semua kode cadangan" />
          {/* Full navigation ensures server MFA status refreshes cleanly even when `next` is the current page (e.g. /affiliate/profile). */}
          <a href={next} className="inline-flex min-h-11 w-fit items-center rounded-sm py-1 text-sm font-medium text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-6">
            Lanjut ke {next === "/admin" ? "Owner console" : next.startsWith("/affiliate") ? "Portal Afiliasi" : "Seller Admin"}
          </a>
        </div>
      </div>
    );

  if (step === "verify" && enrolment)
    return (
      <form method="post" onSubmit={verify} className="grid gap-4">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Buka aplikasi autentikator (mis. Aegis, Google Authenticator, 1Password).</li>
          <li>Pindai kode QR berikut dari aplikasi tersebut.</li>
        </ol>
        <QrSvg value={enrolment.totpURI} label={`Kode QR verifikasi dua langkah untuk ${email}`} testId="totp-qr" className="size-48 max-w-full justify-self-center rounded-md border" />
        <p className="text-sm">
          Tidak bisa memindai? Tambahkan akun secara manual untuk <span className="font-medium">{email}</span> dengan kunci berikut (berbasis waktu, 6 digit):
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 p-3">
          <p className="break-all font-mono text-sm" data-testid="totp-secret" aria-label="Kunci rahasia">
            {secret}
          </p>
          <CopyButton daily value={secret} label="kunci rahasia" />
        </div>
        <details className="text-xs text-muted-foreground">
          <summary className="inline-flex min-h-11 cursor-pointer items-center py-1 sm:min-h-6">Tautan pengaturan untuk aplikasi autentikator</summary>
          <p className="mt-1 break-all font-mono" data-testid="totp-uri">{enrolment.totpURI}</p>
        </details>
        {error && (
          <NoticeMessage tone="error" id="code-error">{error}</NoticeMessage>
        )}
        <div className="grid gap-2">
          <Label htmlFor="code">Kode 6 digit dari aplikasi</Label>
          <Input className="h-11" id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required aria-invalid={!!error} aria-describedby={error ? "code-error" : undefined} />
        </div>
        <Button type="submit" className="h-11 w-full sm:w-fit" disabled={pending}>{pending ? "Memeriksa…" : "Verifikasi dan aktifkan"}</Button>
      </form>
    );

  return (
    <form method="post" onSubmit={start} className="grid gap-4">
      <p className="text-sm">{intro}</p>
      {error && (
        <NoticeMessage tone="error" id="pw-error">{error}</NoticeMessage>
      )}
      <div className="grid gap-2">
        <Label htmlFor="password">Kata sandi</Label>
        <PasswordInput id="password" name="password" autoComplete="current-password" required aria-invalid={!!error} aria-describedby={error ? "pw-error" : undefined} />
      </div>
      <Button type="submit" className="h-11 w-full sm:w-fit" disabled={pending}>{pending ? "Menyiapkan…" : "Mulai aktivasi"}</Button>
    </form>
  );
}
