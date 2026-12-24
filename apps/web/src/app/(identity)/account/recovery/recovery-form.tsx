"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NoticeMessage } from "@/components/notice-message";
import { authPost } from "@/lib/auth-client";
import { useState } from "react";

export type RecoveryPath = "/account/recovery" | "/affiliate/recovery";

/** `recoveryPath` is the surface's own recovery page: the mailed link comes back to `<recoveryPath>/reset` on the same host. */
export function RecoveryForm({ recoveryPath }: { recoveryPath: RecoveryPath }) {
  const [state, setState] = useState<"idle" | "pending" | "sent" | "throttled" | "offline">("idle");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("pending");
    const email = new FormData(e.currentTarget).get("email");
    // Better Auth answers 200 whether or not the account exists; the UI never distinguishes either.
    const res = await authPost("/request-password-reset", { email, redirectTo: `${recoveryPath}/reset` });
    setState(res.status === 429 ? "throttled" : res.status === 0 ? "offline" : "sent");
  }

  if (state === "sent")
    return (
      <NoticeMessage tone="success">
        Jika email tersebut terdaftar, tautan pengaturan ulang sudah dikirim. Periksa kotak masuk; tautan berlaku 60 menit.
      </NoticeMessage>
    );

  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-4">
      {state === "throttled" && (
        <NoticeMessage tone="error" id="recovery-error">
          Terlalu banyak permintaan. Coba lagi dalam satu menit.
        </NoticeMessage>
      )}
      {state === "offline" && (
        <NoticeMessage tone="error" id="recovery-error">Tidak dapat terhubung. Coba lagi.</NoticeMessage>
      )}
      <div className="grid gap-2">
        <Label htmlFor="email">Email</Label>
        <Input className="h-11" id="email" name="email" type="email" autoComplete="email" required aria-invalid={state === "throttled" || state === "offline"} aria-describedby={state === "throttled" || state === "offline" ? "recovery-error" : undefined} />
      </div>
      <Button type="submit" className="h-11 w-full" disabled={state === "pending"}>{state === "pending" ? "Mengirim…" : "Kirim tautan"}</Button>
    </form>
  );
}
