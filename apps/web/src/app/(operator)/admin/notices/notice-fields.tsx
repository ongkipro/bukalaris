"use client";

import { PlatformNotices } from "@/components/platform-notices";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";

/** The fields of a new notice, with the band as sellers will see it once something is typed. */
export function NoticeFields() {
  const [draft, setDraft] = useState({ title: "", body: "", tone: "info" as "info" | "warning" });
  const { title, body, tone } = draft;
  const typed = title.trim() || body.trim();
  return (
    <>
      <div className="grid gap-1.5">
        <Label htmlFor="notice-title">Judul</Label>
        <Input id="notice-title" name="title" required minLength={3} maxLength={80} autoComplete="off" onInput={(e) => setDraft({ ...draft, title: e.currentTarget.value })} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="notice-body">Isi</Label>
        <Textarea id="notice-body" name="body" required minLength={3} maxLength={500} rows={4} onInput={(e) => setDraft({ ...draft, body: e.currentTarget.value })} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="notice-tone">Jenis</Label>
        <NativeSelect id="notice-tone" name="tone" defaultValue="info" onChange={(e) => setDraft({ ...draft, tone: e.currentTarget.value === "warning" ? "warning" : "info" })}>
          <option value="info">Info</option>
          <option value="warning">Peringatan</option>
        </NativeSelect>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="grid min-w-0 content-start gap-1.5">
          <Label htmlFor="notice-start">Mulai (WIB)</Label>
          <Input id="notice-start" name="startsAt" type="datetime-local" aria-describedby="notice-start-help" />
          <p id="notice-start-help" className="text-xs text-muted-foreground">Kosong berarti sekarang.</p>
        </div>
        <div className="grid min-w-0 content-start gap-1.5">
          <Label htmlFor="notice-end">Selesai (WIB)</Label>
          <Input id="notice-end" name="endsAt" type="datetime-local" required aria-describedby="notice-end-help" />
          <p id="notice-end-help" className="text-xs text-muted-foreground">Paling lama 30 hari.</p>
        </div>
      </div>
      <label className="flex min-h-6 items-start gap-2 text-sm max-sm:min-h-11">
        <Checkbox name="byMail" aria-describedby="notice-mail-help" className="mt-0.5" />
        <span>
          Kirim juga lewat email
          <span id="notice-mail-help" className="block text-xs text-muted-foreground">Satu email ke tiap pemilik toko aktif, dikirim saat pengumuman mulai. Email yang sudah terkirim tidak bisa ditarik.</span>
        </span>
      </label>
      {typed && (
        <div className="grid gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">Yang dilihat penjual</p>
          <PlatformNotices preview notices={[{ id: 0, title: title.trim(), body: body.trim(), tone }]} />
        </div>
      )}
    </>
  );
}
