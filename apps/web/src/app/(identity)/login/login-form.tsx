"use client";

import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NoticeMessage } from "@/components/notice-message";
import { authPost } from "@/lib/auth-client";
import Link from "next/link";
import { useState } from "react";

// Posts to Better Auth's HTTP endpoints (not auth.api in a Server Action) so its
// origin check and sign-in / two-factor rate limiting apply.
// `supported`: the page shows the contact of the platform right below the form.
export function LoginForm({ next, supported }: { next: string; supported: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [step, setStep] = useState<"password" | "totp" | "backup">("password");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const f = new FormData(e.currentTarget);
    const res =
      step === "password"
        ? await authPost("/sign-in/email", { email: f.get("email"), password: f.get("password") })
        : step === "totp"
          ? await authPost("/two-factor/verify-totp", { code: String(f.get("code") ?? "").replace(/\s/g, "") })
          : await authPost("/two-factor/verify-backup-code", { code: String(f.get("code") ?? "").trim() });
    if (res.ok && step === "password" && (res.data as { twoFactorRedirect?: boolean })?.twoFactorRedirect) {
      setPending(false);
      setStep("totp");
      return;
    }
    if (res.ok) return window.location.assign(next);
    setPending(false);
    // Same message for unknown email and wrong password (no account enumeration).
    setError(
      res.status === 429
        ? "Terlalu banyak percobaan atau layanan sedang sibuk. Coba lagi sebentar lagi."
        : res.status === 0
          ? "Tidak dapat terhubung. Coba lagi."
          : res.status >= 500 // a failure on our side says nothing about the password or the code
            ? "Sistem gagal memeriksanya. Coba lagi; bila tetap gagal, hubungi tim Bukalaris."
            : step === "password"
              ? res.code === "INVALID_CSRF" ? "Sesi formulir berubah. Muat ulang halaman, lalu coba lagi." : "Email atau kata sandi salah."
              // The browser drops the cookie of the second step when it runs out, and without it the form protection answers 403 before the code is read.
              : res.code === "INVALID_CSRF" || res.code === "INVALID_TWO_FACTOR_COOKIE"
                ? "Sesi verifikasi habis. Masuk ulang dari awal."
                : "Kode tidak valid.",
    );
  }

  // `method="post"`: a submit before hydration must not put the password in the URL.
  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-4">
      {error && (
        <NoticeMessage tone="error" id="login-error">
          {error}
        </NoticeMessage>
      )}
      {step === "password" ? (
        <>
          <p className="-mt-2 text-sm text-muted-foreground">Gunakan email dan kata sandi akunmu.</p>
          <div className="grid gap-2">
            <Label htmlFor="email">Email</Label>
            <Input key="email" className="h-11" id="email" name="email" type="email" autoComplete="username" required aria-invalid={!!error} aria-describedby={error ? "login-error" : undefined} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password">Kata sandi</Label>
            <PasswordInput id="password" name="password" autoComplete="current-password" required aria-invalid={!!error} aria-describedby={error ? "login-error" : undefined} />
          </div>
          <Button type="submit" className="h-11 w-full font-semibold" disabled={pending}>{pending ? "Memproses…" : "Masuk"}</Button>
          <Link href="/account/recovery" className="inline-flex min-h-11 w-fit items-center rounded-sm py-1.5 text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-9">
            Lupa kata sandi?
          </Link>
        </>
      ) : (
        <>
          <p role="status" className="-mt-2 text-sm text-muted-foreground">
            {step === "totp"
              ? "Akun ini memakai verifikasi dua langkah. Masukkan kode 6 digit dari aplikasi autentikator."
              : "Masukkan salah satu kode cadangan yang kamu simpan saat mengaktifkan verifikasi dua langkah."}
          </p>
          <div className="grid gap-2">
            <Label htmlFor="code">{step === "totp" ? "Kode autentikator" : "Kode cadangan"}</Label>
            <Input
              key={step}
              className="h-11"
              id="code"
              name="code"
              inputMode={step === "totp" ? "numeric" : "text"}
              autoComplete="one-time-code"
              pattern={step === "totp" ? "[0-9 ]{6,7}" : undefined}
              required
              autoFocus
              aria-invalid={!!error}
              aria-describedby={error ? "login-error" : undefined}
            />
          </div>
          <Button type="submit" className="h-11 w-full font-semibold" disabled={pending}>{pending ? "Memeriksa…" : "Verifikasi"}</Button>
          <button
            type="button"
            className="inline-flex min-h-11 w-fit items-center rounded-sm py-1.5 text-left text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-9"
            onClick={() => {
              setError(null);
              setStep(step === "totp" ? "backup" : "totp");
            }}
          >
            {step === "totp" ? "Gunakan kode cadangan" : "Gunakan aplikasi autentikator"}
          </button>
          {/* The same words for everyone who gets here, and here only after the right password: it says nothing new about an account. */}
          {supported && <p className="text-sm text-muted-foreground">HP dan kode cadangan hilang? Hubungi tim Bukalaris untuk mereset verifikasi dua langkah.</p>}
        </>
      )}
    </form>
  );
}
