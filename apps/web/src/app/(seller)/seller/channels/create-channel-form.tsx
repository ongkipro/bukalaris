"use client";

import { CopyButton } from "@/components/copy-button";
import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { useActionState } from "react";
import { createChannelAction, type CreateChannelState } from "./actions";

export function CreateChannelForm() {
  const [state, action, pending] = useActionState<CreateChannelState, FormData>(createChannelAction, null);
  if (state?.token) {
    return (
      <PanelBody>
      <section role="status" aria-labelledby="token-once" className="grid gap-3 rounded-lg bg-success-soft p-4">
        <h3 id="token-once" className="text-base font-semibold">Token channel &ldquo;{state.name}&rdquo; dibuat</h3>
        <p className="text-sm">
          Simpan di server website itu, jangan di browser. Token ini <strong>hanya ditampilkan sekali</strong>; kalau hilang, buat channel pengganti lalu cabut yang lama.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code data-testid="channel-token" className="min-w-0 flex-1 overflow-x-auto rounded-md bg-background px-3 py-2 text-sm break-all select-all">{state.token}</code>
          <CopyButton value={state.token} label="token channel" />
        </div>
      </section>
      </PanelBody>
    );
  }
  return (
    <form action={action} onReset={(e) => e.preventDefault()} className={panelFormClass}> {/* React empties a form after its action, refused or not */}
      <CsrfField />
      <PanelBody>
      {state?.error && (
        <NoticeMessage tone="error" id="ch-error">{state.error}</NoticeMessage>
      )}
        <div className="grid gap-2">
          <Label htmlFor="ch-name">Nama</Label>
          <Input id="ch-name" name="name" required maxLength={100} placeholder="Website utama" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="ch-origin">Alamat website</Label>
          <Input id="ch-origin" name="origin" type="url" required placeholder="https://toko.example" aria-describedby="ch-origin-help" />
          <p id="ch-origin-help" className="text-xs text-muted-foreground">Diawali https://, tanpa garis miring di belakang.</p>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="ch-return">Halaman setelah checkout</Label>
          <Input id="ch-return" name="returnPath" defaultValue="/" pattern="/.*" maxLength={500} aria-describedby="ch-return-help" />
          <p id="ch-return-help" className="text-xs text-muted-foreground">Diawali “/”, misalnya /thanks.</p>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="ch-expires">Berlaku sampai (opsional)</Label>
          <Input id="ch-expires" name="expiresAt" type="datetime-local" aria-describedby="ch-expires-help" />
          <p id="ch-expires-help" className="text-xs text-muted-foreground">Kosong: berlaku sampai dicabut.</p>
        </div>
      </PanelBody>
      <PanelFooter>
      <Button type="submit" disabled={pending} aria-busy={pending || undefined} aria-describedby={state?.error ? "ch-error" : undefined}>
        {pending ? "Membuat…" : "Buat channel"}
      </Button>
      </PanelFooter>
    </form>
  );
}
