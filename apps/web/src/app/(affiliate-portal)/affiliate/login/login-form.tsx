"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authPost } from "@/lib/auth-client";
import Link from "next/link";
import { useState } from "react";

/**
 * Affiliate surface sign-in (AF-09, T-110): posts to Better Auth HTTP endpoints on the affiliate host/surface
 * so surface-specific cookies (`__Host-bl_aff`), origin checks and rate limits apply.
 */
export function AffiliateLoginForm({ next }: { next: string }) {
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
    setError(
      res.status === 429
        ? "Terlalu banyak percobaan. Coba lagi sebentar lagi."
        : res.status === 0
          ? "Tidak dapat terhubung. Coba lagi."
          : step === "password"
            ? "Email atau kata sandi salah."
            : res.status === 401 && res.code === "INVALID_TWO_FACTOR_COOKIE"
              ? "Sesi verifikasi habis. Masuk ulang dari awal."
              : "Kode tidak valid.",
    );
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      {error && (
        <p id="aff-login-error" role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {step === "password" ? (
        <>
          <div className="grid gap-2">
            <Label htmlFor="aff-email">Email</Label>
            <Input id="aff-email" name="email" type="email" autoComplete="email" required aria-invalid={!!error} aria-describedby={error ? "aff-login-error" : undefined} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="aff-password">Kata sandi</Label>
            <Input id="aff-password" name="password" type="password" autoComplete="current-password" required aria-invalid={!!error} aria-describedby={error ? "aff-login-error" : undefined} />
          </div>
          <Button type="submit" disabled={pending}>{pending ? "Memproses…" : "Masuk"}</Button>
          <p className="text-sm text-muted-foreground">
            Belum punya akun afiliasi?{" "}
            <Link href="/affiliate/apply" className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4">
              Daftar sekali di sini
            </Link>
          </p>
        </>
      ) : (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            {step === "totp"
              ? "Akun ini memakai verifikasi dua langkah. Masukkan kode 6 digit dari aplikasi autentikator."
              : "Masukkan salah satu kode cadangan yang Anda simpan saat mengaktifkan verifikasi dua langkah."}
          </p>
          <div className="grid gap-2">
            <Label htmlFor="aff-code">{step === "totp" ? "Kode autentikator" : "Kode cadangan"}</Label>
            <Input
              id="aff-code"
              name="code"
              inputMode={step === "totp" ? "numeric" : "text"}
              autoComplete="one-time-code"
              pattern={step === "totp" ? "[0-9 ]{6,7}" : undefined}
              required
              autoFocus
              aria-invalid={!!error}
              aria-describedby={error ? "aff-login-error" : undefined}
            />
          </div>
          <Button type="submit" disabled={pending}>{pending ? "Memeriksa…" : "Verifikasi"}</Button>
          <button
            type="button"
            className="inline-flex min-h-6 w-fit items-center rounded-sm py-1 text-left text-sm text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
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
