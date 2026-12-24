"use client";

import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { angka } from "@/lib/format";
import { DownloadIcon } from "lucide-react";
import { useState, type FormEvent } from "react";

const ACTION = "/admin/billing/faktur/export";
const FAILED = "File belum terunduh. Periksa koneksi, lalu coba lagi.";

/** Asks for the range and the reason and saves the file; a refusal stays in the panel. A POST, so the reason never stands in an address. Without JavaScript it is a plain form. */
export function FakturExportForm({ from, to }: { from: string; to: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ error: string } | { rows: number }>();
  async function download(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const body = new FormData(e.currentTarget);
    setBusy(true);
    setResult(undefined);
    try {
      const res = await fetch(ACTION, { method: "POST", body });
      if (!res.ok || !res.headers.get("content-type")?.startsWith("text/csv")) {
        const answer = (await res.json().catch(() => null)) as { error?: string } | null;
        setResult({ error: answer?.error ?? FAILED });
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "faktur.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setResult({ rows: Number(res.headers.get("x-export-rows")) });
    } catch {
      setResult({ error: FAILED });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form action={ACTION} method="post" onSubmit={download} className={panelFormClass} aria-label="Unduh daftar faktur">
      <CsrfField />
      <PanelBody>
        {result && ("error" in result ? <NoticeMessage tone="error">{result.error}</NoticeMessage> : <NoticeMessage tone="success">{result.rows === 0 ? "Tidak ada tagihan yang butuh faktur di rentang ini." : `${angka(result.rows)} tagihan terunduh.`}</NoticeMessage>)}
        <div className="grid gap-1.5"><Label htmlFor="fx-from">Uang masuk dari</Label><Input id="fx-from" name="from" type="date" required defaultValue={from} max={to} /></div>
        <div className="grid gap-1.5"><Label htmlFor="fx-to">Sampai</Label><Input id="fx-to" name="to" type="date" required defaultValue={to} max={to} /></div>
        <div className="grid gap-1.5"><Label htmlFor="fx-reason">Alasan</Label><Input id="fx-reason" name="reason" required minLength={5} maxLength={500} /></div>
        <p className="text-muted-foreground">File berisi NPWP atau NIK, nama dan alamat lengkap. Unduhan ini dicatat. Hapus filenya setelah selesai dipakai.</p>
        <p className="text-muted-foreground">Tanda petik di depan nomor menjaga angkanya tetap utuh di spreadsheet. Jangan ikut diketik di Coretax.</p>
      </PanelBody>
      <PanelFooter><Button type="submit" disabled={busy} aria-busy={busy || undefined} className="max-sm:h-11"><DownloadIcon data-icon="inline-start" aria-hidden />{busy ? "Menyiapkan…" : "Unduh CSV"}</Button></PanelFooter>
    </form>
  );
}
