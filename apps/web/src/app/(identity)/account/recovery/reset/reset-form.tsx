"use client";

import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NoticeMessage } from "@/components/notice-message";
import { authPost } from "@/lib/auth-client";
import Link from "next/link";
import { useState } from "react";

export function ResetForm({ token, recoveryPath, loginPath }: { token: string; recoveryPath: string; loginPath: string }) {
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "pending" | "done" | "expired">("idle");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const newPassword = String(f.get("password") ?? "");
    if (newPassword !== f.get("confirm")) return setError("Konfirmasi kata sandi tidak sama.");
    setError(null);
    setState("pending");
    const res = await authPost("/reset-password", { newPassword, token });
    if (res.ok) return setState("done");
    if (res.code === "INVALID_TOKEN") return setState("expired");
    setState("idle");
    setError(
      res.status === 429
        ? "Terlalu banyak percobaan atau layanan sedang sibuk. Coba lagi sebentar lagi."
        : res.code === "PASSWORD_TOO_SHORT"
          ? "Kata sandi minimal 8 karakter."
          : res.code === "PASSWORD_TOO_LONG"
            ? "Kata sandi terlalu panjang."
            : "Kata sandi gagal diubah. Coba lagi.",
    );
  }

  if (state === "done")
    return (
      <>
        <NoticeMessage tone="success">Kata sandi berhasil diubah. Semua sesi lama telah dikeluarkan.</NoticeMessage>
        <Link href={loginPath} className="inline-flex min-h-6 w-fit items-center rounded-sm py-1 text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50">Masuk dengan kata sandi baru</Link>
      </>
    );
  if (state === "expired")
    return (
      <>
        <NoticeMessage tone="error">Tautan sudah kedaluwarsa atau sudah dipakai.</NoticeMessage>
        <Link href={recoveryPath} className="inline-flex min-h-6 w-fit items-center rounded-sm py-1 text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50">Minta tautan baru</Link>
      </>
    );

  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-4">
      {error && (
        <NoticeMessage tone="error" id="reset-error">{error}</NoticeMessage>
      )}
      <div className="grid gap-2">
        <Label htmlFor="password">Kata sandi baru</Label>
        <PasswordInput id="password" name="password" autoComplete="new-password" minLength={8} required aria-describedby="password-hint" />
        <p id="password-hint" className="text-xs text-muted-foreground">Minimal 8 karakter.</p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="confirm">Ulangi kata sandi baru</Label>
        <PasswordInput id="confirm" name="confirm" autoComplete="new-password" minLength={8} required aria-describedby={error ? "reset-error" : undefined} aria-invalid={!!error} />
      </div>
      <Button type="submit" className="h-11 w-full" disabled={state === "pending"}>{state === "pending" ? "Menyimpan…" : "Simpan kata sandi"}</Button>
    </form>
  );
}
