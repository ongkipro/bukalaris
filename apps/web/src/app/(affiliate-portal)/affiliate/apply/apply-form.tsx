"use client";

import { NoticeMessage } from "@/components/notice-message";
import { PasswordInput } from "@/components/password-input";
import { SubmitButton } from "@/components/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { withNext } from "@/lib/affiliate";
import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { registerAffiliateAccountAction, type ApplyField } from "./actions";

/** The sign-up form. A refused one comes back with what was typed, except the password, and the reason under its field; also without JavaScript. */
export function ApplyForm({ next, termsHref }: { next: string; /** On the platform host: this one may not serve the terms. */ termsHref: string }) {
  const [state, send] = useActionState(registerAffiliateAccountAction, {});
  const { error, errors = {}, values } = state;
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state]);
  /** What ties a field to its error, and to its help when it has one. */
  const field = (name: ApplyField, help?: string) => ({ name, "aria-invalid": !!errors[name], "aria-describedby": [help, errors[name] && `reg-${name}-error`].filter(Boolean).join(" ") || undefined });
  const problem = (name: ApplyField) => errors[name] && <p id={`reg-${name}-error`} className="text-sm text-destructive">{errors[name]}</p>;
  return (
    <form ref={form} action={send} className="grid gap-4" aria-label="Pendaftaran akun afiliasi">
      <input type="hidden" name="next" value={next} />
      {error && <NoticeMessage tone="error">{error}</NoticeMessage>}
      <div className="grid gap-2">
        <Label htmlFor="reg-name">Nama tampilan</Label>
        <Input className="h-11" id="reg-name" {...field("displayName")} defaultValue={values?.displayName} required minLength={2} maxLength={80} autoComplete="name" placeholder="Nama yang terlihat oleh penjual toko" />
        {problem("displayName")}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="reg-email">Email</Label>
        <Input className="h-11" id="reg-email" {...field("email")} defaultValue={values?.email} type="email" required maxLength={254} autoComplete="email" />
        {problem("email")}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="reg-phone">Nomor HP / WhatsApp</Label>
        <Input className="h-11" id="reg-phone" {...field("phone", "reg-phone-help")} defaultValue={values?.phone} type="tel" required maxLength={40} autoComplete="tel" placeholder="08xxxxxxxxxx" />
        {problem("phone")}
        <p id="reg-phone-help" className="text-xs text-muted-foreground">Untuk keamanan dan mencegah rujukan sendiri, tidak dibagikan ke penjual.</p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="reg-password">Kata sandi</Label>
        <PasswordInput id="reg-password" {...field("password")} required minLength={8} maxLength={128} autoComplete="new-password" />
        {problem("password")}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="reg-confirm">Konfirmasi kata sandi</Label>
        <PasswordInput id="reg-confirm" {...field("confirm")} required minLength={8} maxLength={128} autoComplete="new-password" />
        {problem("confirm")}
      </div>
      <div className="grid gap-2">
        <label className="flex min-h-11 items-start gap-2.5 text-sm">
          <Checkbox {...field("agreed")} defaultChecked={values?.agreed ?? false} required className="mt-0.5" />
          <span>Saya memahami bahwa komisi afiliasi dibayarkan langsung oleh penjual toko dan Bukalaris tidak memegang atau menjamin pembayaran komisi.</span>
        </label>
        {problem("agreed")}
        <a href={termsHref} target="_blank" rel="noopener" className="inline-flex min-h-11 w-fit items-center rounded-sm text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-6">Baca Syarat Afiliasi<span className="sr-only"> (tab baru)</span></a>
      </div>
      <SubmitButton className="h-11 w-full font-semibold" pendingText="Mendaftar…">Daftar akun afiliasi</SubmitButton>
      <p className="text-sm text-muted-foreground">
        Sudah punya akun?{" "}
        <Link href={withNext("/affiliate/login", next)} className="inline-flex min-h-11 items-center rounded-sm font-medium text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-6">
          Masuk di sini
        </Link>
      </p>
    </form>
  );
}
