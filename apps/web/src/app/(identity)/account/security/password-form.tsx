"use client";

import { NoticeMessage } from "@/components/notice-message";
import { PasswordInput } from "@/components/password-input";
import { SubmitButton } from "@/components/submit-button";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { useActionState } from "react";
import { changePassword } from "./actions";

/** Change the password with the current one (C51), for AU-05 and the affiliate profile. `csrf` only where no `CsrfProvider` wraps the page. */
export function PasswordForm({ page, csrf }: { page: "/account/security" | "/affiliate/profile"; csrf?: string | null }) {
  const [state, action] = useActionState(changePassword, {});
  const described = state.error ? "password-change-error" : undefined;
  return (
    <form action={action} aria-label="Ganti kata sandi" className="grid gap-4 sm:max-w-sm">
      <CsrfField token={csrf} />
      <input type="hidden" name="page" value={page} />
      {state.error && <NoticeMessage tone="error" id="password-change-error">{state.error}</NoticeMessage>}
      <div className="grid gap-2">
        <Label htmlFor="current-password">Kata sandi sekarang</Label>
        <PasswordInput id="current-password" name="currentPassword" autoComplete="current-password" required aria-invalid={!!state.error} aria-describedby={described} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="new-password">Kata sandi baru</Label>
        <PasswordInput id="new-password" name="newPassword" autoComplete="new-password" minLength={8} required aria-describedby="new-password-hint" />
        <p id="new-password-hint" className="text-xs text-muted-foreground">Minimal 8 karakter.</p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="confirm-password">Ulangi kata sandi baru</Label>
        <PasswordInput id="confirm-password" name="confirm" autoComplete="new-password" minLength={8} required />
      </div>
      <SubmitButton className="h-11 sm:justify-self-start">Ganti kata sandi</SubmitButton>
    </form>
  );
}
