"use client";

import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CsrfField } from "@/lib/auth-csrf-form";
import type { LabelStep } from "@bukalaris/db";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { labelStepAction } from "./actions";

export type LabelFormats = { value: string; label: string }[];
/** A run ends by itself: 20 labels at 8 a minute take under three minutes, and a label itself about half a minute. */
const RUN_MS = 6 * 60_000;
/** The pause between two rounds: a label in the making is read a few seconds apart, never in a tight loop. */
const ROUND_MS = 3_000;
const LOST = "Koneksi terputus. Coba lagi.";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The courier's labels of the ticked parcels, asked for one after another so a label that fails never takes the others along. A file opens for 15 minutes to
 * whoever has its address, so the addresses live in this panel only and are gone when it closes.
 */
export function LabelRun({ ids, formats, onDone }: { ids: string[]; formats: LabelFormats; onDone: () => void }) {
  const [steps, setSteps] = useState<Record<string, LabelStep | null> | null>(null);
  const [running, setRunning] = useState(false);
  const run = useRef(0);
  useEffect(() => () => { run.current++; }, []);

  const start = async (form: FormData) => {
    const mine = ++run.current;
    const until = Date.now() + RUN_MS;
    const seen: Record<string, LabelStep | null> = Object.fromEntries(ids.map((id) => [id, null]));
    const show = () => setSteps({ ...seen });
    const isOpen = (id: string) => { const s = seen[id]; return !s || s.outcome === "waiting" || s.outcome === "later"; };
    let nextRequest = 0;
    setRunning(true);
    show();
    for (;;) {
      const open = ids.filter(isOpen);
      if (open.length === 0) break;
      if (Date.now() > until) {
        for (const id of open) seen[id] = { orderId: Number(id), outcome: "failed", message: "Label ini belum siap. Coba lagi sebentar lagi." };
        break;
      }
      for (const id of open) {
        const before = seen[id];
        if (before?.outcome !== "waiting" && Date.now() < nextRequest) continue;
        const f = new FormData();
        for (const [k, v] of form) if (before?.outcome !== "waiting" || k !== "format") f.append(k, v);
        if (before?.outcome === "waiting") f.set("generationId", before.generationId);
        const step = await labelStepAction(Number(id), f).catch((): LabelStep => ({ orderId: Number(id), outcome: "failed", message: LOST }));
        if (run.current !== mine) return;
        if (step.outcome === "later") nextRequest = Date.now() + step.retryAfterSec * 1000;
        // A label already asked for keeps its id: asking again would make a second one.
        seen[id] = step.outcome === "later" && before?.outcome === "waiting" ? before : step;
        show();
      }
      if (ids.some(isOpen)) await sleep(ROUND_MS);
      if (run.current !== mine) return;
    }
    show();
    setRunning(false);
  };

  const ready = steps ? Object.values(steps).filter((s) => s?.outcome === "ready").length : 0;
  return (
    <form
      className={panelFormClass}
      aria-label="Label kurir pesanan terpilih"
      onSubmit={(e) => {
        e.preventDefault();
        void start(new FormData(e.currentTarget));
      }}
    >
      <CsrfField />
      <PanelBody>
        {steps ? (
          <>
            {running ? (
              <p role="status" className="text-sm">{ready} dari {ids.length} label siap. Sisanya sedang disiapkan.</p>
            ) : (
              <NoticeMessage tone={ready === ids.length ? "success" : ready > 0 ? "warning" : "error"}>
                {ready} dari {ids.length} label siap.{ready > 0 && " Tautannya berlaku 15 menit."}
              </NoticeMessage>
            )}
            <ul className="divide-y" aria-label="Label per pesanan" data-testid="label-results">
              {ids.map((id) => {
                const s = steps[id];
                return (
                  <li key={id} className="grid gap-0.5 py-3">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <Link href={`/seller/orders/${id}`} className="font-medium tabular-nums underline underline-offset-4">#{id}</Link>
                      {s?.outcome === "ready" ? (
                        <a href={s.url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:h-11" })}>Buka label<span className="sr-only"> #{id}</span></a>
                      ) : (
                        <span className="text-muted-foreground">{s?.outcome === "failed" ? "Tidak ada label" : s?.outcome === "later" ? "Menunggu giliran" : "Disiapkan…"}</span>
                      )}
                    </span>
                    {s?.outcome === "failed" && <span className="break-words text-muted-foreground">{s.message}</span>}
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <div className="grid gap-1.5">
            <Label htmlFor="bulkLabelFormat">Ukuran label</Label>
            <NativeSelect id="bulkLabelFormat" name="format">
              {formats.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </NativeSelect>
          </div>
        )}
      </PanelBody>
      <PanelFooter>
        {steps ? <Button type="button" onClick={onDone} className="max-sm:h-11 max-sm:w-full">{running ? "Tutup" : "Selesai"}</Button> : <Button type="submit" className="max-sm:h-11 max-sm:w-full">Siapkan label</Button>}
      </PanelFooter>
    </form>
  );
}
