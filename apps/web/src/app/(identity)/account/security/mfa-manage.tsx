"use client";

import { CopyButton } from "@/components/copy-button";
import { NoticeMessage } from "@/components/notice-message";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { useActionState } from "react";
import { disableMfa, regenerateBackupCodes, type MfaManageState } from "./actions";

/** Password + second factor, the two fields both AU-05 actions need. */
function Proof({ id, error }: { id: string; error?: string }) {
  const err = error ? `${id}-error` : undefined;
  return (
    <>
      {error && <NoticeMessage tone="error" id={err}>{error}</NoticeMessage>}
      <div className="grid gap-2">
        <Label htmlFor={`${id}-password`}>Kata sandi</Label>
        <PasswordInput id={`${id}-password`} name="password" autoComplete="current-password" required aria-invalid={!!error} aria-describedby={err} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-code`}>Kode dari aplikasi autentikator atau satu kode cadangan</Label>
        <Input className="h-11" id={`${id}-code`} name="code" autoComplete="one-time-code" required aria-invalid={!!error} aria-describedby={err} />
      </div>
    </>
  );
}

/**
 * AU-05 self-service once MFA is on (T-17): new backup codes (the old ones stop working) and, for a non-staff identity, switching MFA off.
 * Each is its own form; one result region at a time, the codes shown once.
 */
export function MfaManage({ canDisable, csrf }: { canDisable: boolean; csrf: string | null }) {
  const [regen, regenAction, regenPending] = useActionState<MfaManageState, FormData>(regenerateBackupCodes, {});
  const [off, offAction, offPending] = useActionState<MfaManageState, FormData>(disableMfa, {});
  return (
    <div className="grid gap-6">
      <section aria-labelledby="regen-title" className="grid gap-3 border-t pt-4">
        <h2 id="regen-title" className="font-medium">Buat ulang kode cadangan</h2>
        {regen.codes ? (
          <>
            <NoticeMessage tone="success">
              Kode cadangan baru dibuat; kode lama tidak berlaku lagi. Simpan di tempat aman; setiap kode hanya berlaku sekali dan tidak ditampilkan lagi.
            </NoticeMessage>
            <ul aria-label="Kode cadangan" className="grid grid-cols-2 gap-1 rounded-md border p-3 font-mono text-sm">
              {regen.codes.map((c) => <li key={c}>{c}</li>)}
            </ul>
            <CopyButton value={regen.codes.join("\n")} label="semua kode cadangan" />
          </>
        ) : (
          <form action={regenAction} className="grid gap-3">
            <p className="text-sm text-muted-foreground">Kode cadangan lama langsung tidak berlaku.</p>
            <CsrfField token={csrf} />
            <Proof id="regen" error={regen.error} />
            <Button type="submit" className="h-11 w-full" variant="outline" disabled={regenPending}>{regenPending ? "Memeriksa…" : "Buat kode cadangan baru"}</Button>
          </form>
        )}
      </section>
      <section aria-labelledby="off-title" className="grid gap-3 border-t pt-4">
        <h2 id="off-title" className="font-medium">Nonaktifkan verifikasi dua langkah</h2>
        {canDisable ? (
          <form action={offAction} className="grid gap-3">
            <p className="text-sm text-muted-foreground">
              Akun hanya dilindungi kata sandi setelah ini, dan perubahan rekening atau kunci integrasi meminta kamu mengaktifkannya lagi. Kami mengirim
              pemberitahuan ke email akun.
            </p>
            <CsrfField token={csrf} />
            <Proof id="off" error={off.error} />
            <Button type="submit" className="h-11 w-full" variant="destructive" disabled={offPending}>{offPending ? "Memeriksa…" : "Nonaktifkan"}</Button>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">
            Akun staf Owner console wajib memakai verifikasi dua langkah. Jika perangkat hilang, minta reset MFA kepada pengelola staf.
          </p>
        )}
      </section>
    </div>
  );
}
