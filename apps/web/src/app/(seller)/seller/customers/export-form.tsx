"use client";

import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { angka } from "@/lib/format";
import { DownloadIcon, LoaderCircleIcon } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

const ACTION = "/seller/customers/export";
const FAILED = "File belum terunduh. Periksa koneksi, lalu coba lagi.";

/** Asks for the 6-digit code and saves the file; a refusal stays in the panel. `back`: the list's own address, which holds the filter. Without JavaScript it is a plain form. */
export function ExportForm({ back, total, max }: { back: string; total: number; max: number }) {
  const code = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ error: string } | { rows: number; truncated: boolean }>();

  async function download(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const body = new FormData(e.currentTarget);
    setBusy(true);
    setResult(undefined);
    try {
      const res = await fetch(ACTION, { method: "POST", body, headers: { Accept: "application/json" } });
      if (!res.ok || !res.headers.get("content-type")?.startsWith("text/csv")) {
        const answer = (await res.json().catch(() => null)) as { error?: string } | null;
        setResult({ error: answer?.error ?? FAILED });
        code.current?.select();
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "pelanggan.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      if (code.current) code.current.value = "";
      setResult({ rows: Number(res.headers.get("x-export-rows")), truncated: res.headers.has("x-export-truncated") });
    } catch {
      setResult({ error: FAILED });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form action={ACTION} method="post" onSubmit={download} className={panelFormClass} aria-label="Unduh CSV pelanggan">
      <CsrfField />
      <input type="hidden" name="back" value={back} />
      <PanelBody>
        {result && ("error" in result ? <NoticeMessage tone="error">{result.error}</NoticeMessage>
          : result.truncated ? <NoticeMessage tone="warning">{angka(result.rows)} pelanggan teratas terunduh. Sisanya tidak ada di file; persempit daftar untuk mengunduhnya.</NoticeMessage>
          : <NoticeMessage tone="success">{angka(result.rows)} pelanggan terunduh.</NoticeMessage>)}
        <p>{total > max ? `Hanya ${angka(max)} teratas dari ${angka(total)} pelanggan di daftar ini.` : `${angka(total)} pelanggan di daftar ini.`} File berisi nomor HP dan email.</p>
        <div className="grid gap-2">
          <Label htmlFor="export-code">Kode verifikasi dua langkah (6 angka)</Label>
          <Input ref={code} id="export-code" name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" required className="sm:max-w-48" />
        </div>
      </PanelBody>
      <PanelFooter>
        <Button type="submit" disabled={busy} aria-busy={busy || undefined} className="max-sm:h-11">
          {busy ? <LoaderCircleIcon data-icon="inline-start" aria-hidden className="motion-safe:animate-spin" /> : <DownloadIcon data-icon="inline-start" aria-hidden />}
          {busy ? "Menyiapkan…" : "Unduh CSV"}
        </Button>
      </PanelFooter>
    </form>
  );
}
