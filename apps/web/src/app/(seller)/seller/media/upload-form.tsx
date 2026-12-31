"use client";

import { FileField } from "@/components/file-field";
import { NoticeMessage } from "@/components/notice-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { PHOTO_HINT, photoToSend } from "@/lib/shrink-photo";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { uploadImageAction, uploadPickedImageAction } from "./actions";

/** A new image of the store. A refusal keeps the file and its text; without JavaScript it is a plain form. */
export function UploadForm({ count, max }: { count: number; max: number }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  return (
    <form
      action={uploadImageAction}
      className="grid gap-4 sm:max-w-md"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const chosen = form.querySelector<HTMLInputElement>("input[type=file]")?.files?.[0];
        if (busy || !chosen) return;
        const data = new FormData(form);
        setError("");
        start(async () => {
          const photo = await photoToSend(chosen);
          if (photo.error !== undefined) return setError(photo.error);
          data.set("file", photo.file);
          const result = await uploadPickedImageAction(data).catch(() => ({ error: "Gambar gagal diunggah. Coba lagi." }));
          if ("error" in result) return setError(result.error);
          form.reset();
          router.push(`/seller/media?saved=1&t=${Date.now().toString(36)}#gambar`);
        });
      }}
    >
      <CsrfField />
      {error && <NoticeMessage tone="error">{error}</NoticeMessage>}
      <FileField name="file" label="Gambar baru" required hint={`${PHOTO_HINT} ${count} dari ${max} gambar.`} />
      <div className="grid min-w-0 gap-2">
        <Label htmlFor="alt">Teks alternatif</Label>
        <Input id="alt" name="alt" maxLength={300} placeholder="Apa yang terlihat di gambar" />
      </div>
      <Button type="submit" variant="outline" className="justify-self-start max-sm:h-11" disabled={busy} aria-busy={busy || undefined}>{busy ? "Mengunggah…" : "Unggah gambar"}</Button>
    </form>
  );
}
