"use client";

import { NoticeMessage } from "@/components/notice-message";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { withNext } from "@/lib/affiliate";
import { authPost } from "@/lib/auth-client";
import Link from "next/link";
import { useState } from "react";

const EXPIRED = "Sesi verifikasi habis. Masuk lagi.";

/**
 * Affiliate surface sign-in (AF-09, T-110): posts to Better Auth HTTP endpoints on the affiliate host/surface
 * so surface-specific cookies (`__Host-bl_aff`), origin checks and rate limits apply.
 */
export function AffiliateLoginForm({ next }: { next: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [email, setEmail] = useState("");
  const wrong = !!error && error !== EXPIRED; // the sign-in that ran out says nothing about the fields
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
      setEmail(String(f.get("email") ?? ""));
      setStep("totp");
      return;
    }
    if (res.ok) return window.location.assign(next);
    setPending(false);
    // The browser drops the cookie of the second step when it runs out, and without it the form protection answers 403 before the code is read.
    if (step !== "password" && (res.code === "INVALID_CSRF" || res.code === "INVALID_TWO_FACTOR_COOKIE")) {
      setStep("password");
      return setError(EXPIRED);
    }
    setError(
      res.status === 429
        ? "Terlalu banyak percobaan atau layanan sedang sibuk. Tunggu sebentar, lalu coba lagi."
        : res.status === 0
          ? "Tidak bisa terhubung. Coba lagi."
          : res.status >= 500 // a failure on our side says nothing about the password or the code
            ? "Sistem gagal memeriksanya. Coba lagi, atau hubungi tim Bukalaris kalau masih gagal."
            : res.code === "INVALID_CSRF" // refused before the password was read
              ? "Sesi formulir berubah. Muat ulang halaman, lalu coba lagi."
            : step === "password"
              ? "Email atau kata sandi salah."
              : "Kode tidak valid.",
    );
  }

  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-4">
      {error && (
        <NoticeMessage tone="error" id="aff-login-error">{error}</NoticeMessage>
      )}
      {step === "password" ? (
        <>
          <div className="grid gap-2">
            <Label htmlFor="aff-email">Email</Label>
            <Input className="h-11" id="aff-email" name="email" type="email" autoComplete="email" defaultValue={email} required aria-invalid={wrong} aria-describedby={error ? "aff-login-error" : undefined} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="aff-password">Kata sandi</Label>
            <PasswordInput id="aff-password" name="password" autoComplete="current-password" required aria-invalid={wrong} aria-describedby={error ? "aff-login-error" : undefined} />
          </div>
          <Button type="submit" className="h-11 w-full font-semibold" disabled={pending}>{pending ? "Memproses…" : "Masuk"}</Button>
          <Link href="/affiliate/recovery" className="inline-flex min-h-11 w-fit items-center rounded-sm text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-6">
            Lupa kata sandi?
          </Link>
          <p className="text-sm text-muted-foreground">
            Belum punya akun afiliasi?{" "}
            <Link href={withNext("/affiliate/apply", next)} className="inline-flex min-h-11 items-center rounded-sm font-medium text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-6">
              Daftar sekali di sini
            </Link>
          </p>
        </>
      ) : (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            {step === "totp"
              ? "Masukkan kode 6 angka dari aplikasi autentikator."
              : "Masukkan salah satu kode cadangan yang kamu simpan."}
          </p>
          <div className="grid gap-2">
            <Label htmlFor="aff-code">{step === "totp" ? "Kode autentikator" : "Kode cadangan"}</Label>
            <Input
              className="h-11"
              id="aff-code"
              name="code"
              inputMode={step === "totp" ? "numeric" : "text"}
              autoComplete="one-time-code"
              pattern={step === "totp" ? "[0-9 ]{6,7}" : undefined}
              required
              autoFocus
              aria-invalid={wrong}
              aria-describedby={error ? "aff-login-error" : undefined}
            />
          </div>
          <Button type="submit" className="h-11 w-full font-semibold" disabled={pending}>{pending ? "Memeriksa…" : "Verifikasi"}</Button>
          <button
            type="button"
            className="inline-flex min-h-11 w-fit items-center rounded-sm py-1 text-left text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-6"
            onClick={() => {
              setError(null);
              setStep(step === "totp" ? "backup" : "totp");
            }}
          >
            {step === "totp" ? "Gunakan kode cadangan" : "Gunakan aplikasi autentikator"}
          </button>
        </>
      )}
    </form>
  );
}
