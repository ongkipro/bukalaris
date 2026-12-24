"use client";

import { Disclosure } from "@/components/disclosure";
import { FileField } from "@/components/file-field";
import { NoticeMessage } from "@/components/notice-message";
import { PanelBody } from "@/components/panel-form";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { angka, rupiah } from "@/lib/format";
import { cn } from "cn";
import { useActionState } from "react";
import { evidenceAction, type EvidenceState } from "./actions";

/** Paste or choose the courier's report, read what it says against the orders, then make the batch from exactly the lines shown. */
export function EvidenceForm({ initial }: { initial: EvidenceState }) {
  const [state, action] = useActionState<EvidenceState, FormData>(evidenceAction, initial);
  const { preview } = state;
  return (
    <PanelBody>
      {state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
      {preview && (
        <>
          <Preview preview={preview} />
          {preview.wrong === 0 ? (
            <form action={action} className="grid gap-4" aria-label="Buat batch">
              <CsrfField />
              <input type="hidden" name="make" value="1" />
              <input type="hidden" name="lines" value={state.text} />
              <Reference id="make-ref" value={state.evidenceRef} />
              <div><SubmitButton pendingText="Membuat…">Buat batch</SubmitButton></div>
            </form>
          ) : <p className="text-sm">Perbaiki {angka(preview.wrong)} baris yang ditandai, lalu baca lagi. Belum ada yang disimpan.</p>}
        </>
      )}
      <Lines key={state.text} state={state} action={action} folded={preview?.wrong === 0} />
    </PanelBody>
  );
}

const Reference = ({ id, value }: { id: string; value: string | undefined }) => (
  <div className="grid gap-1.5">
    <Label htmlFor={id}>Referensi invoice atau laporan kurir</Label>
    <Input id={id} name="evidenceRef" required minLength={3} maxLength={160} defaultValue={value} />
  </div>
);

function Lines({ state, action, folded }: { state: EvidenceState; action: (f: FormData) => void; folded: boolean }) {
  const form = (
    <form action={action} className="grid gap-5" aria-label="Baca bukti kurir">
      <CsrfField />
      {!folded && <Reference id="evidenceRef" value={state.evidenceRef} />}
      {folded && <input type="hidden" name="evidenceRef" value={state.evidenceRef} />}
      <div className="grid gap-1.5">
        <Label htmlFor="lines">Baris bukti</Label>
        <Textarea id="lines" name="lines" rows={8} defaultValue={state.text} placeholder="101; MGT-LINE-001; 125000; 2026-10-28" className="font-mono" aria-describedby="lines-help" />
        <p id="lines-help" className="text-xs text-muted-foreground">Satu per baris: ID pesanan; referensi baris kurir; jumlah; tanggal YYYY-MM-DD.</p>
      </div>
      <FileField name="file" label="Atau unggah CSV" button="Pilih file CSV" accept=".csv,text/csv" hint="Kolomnya sama. Maksimal 500 baris." />
      <div><SubmitButton variant={folded ? "outline" : "default"} pendingText="Membaca…">Baca baris</SubmitButton></div>
    </form>
  );
  return folded ? <Disclosure title="Ubah baris">{form}</Disclosure> : form;
}

function Preview({ preview }: { preview: NonNullable<EvidenceState["preview"]> }) {
  const diff = preview.receivedIdr - preview.expectedIdr;
  return (
    <Table cards data-testid="evidence-preview">
      <caption className="sr-only">Baris yang terbaca</caption>
      <TableHeader>
        <TableRow><TableHead numeric>Baris</TableHead><TableHead>Pesanan</TableHead><TableHead numeric>Diharapkan</TableHead><TableHead numeric>Diterima</TableHead><TableHead numeric>Selisih</TableHead></TableRow>
      </TableHeader>
      <TableBody>
        {preview.rows.map((r) => {
          const off = r.expectedIdr !== null && r.receivedIdr !== null ? r.receivedIdr - r.expectedIdr : null;
          return (
            <TableRow key={r.line} data-testid={`line-${r.line}`} data-wrong={r.error ? "" : undefined} className={cn(r.error && "bg-danger-soft")}>
              <TableCell numeric place="tick" className="text-muted-foreground">{r.line}</TableCell>
              <TableCell place="name" className="whitespace-normal [overflow-wrap:anywhere]">
                <span className="max-sm:block max-sm:truncate">{r.orderId ? <>#{r.orderId}{r.storeName && <span className="text-muted-foreground"> · {r.storeName}</span>}</> : <span className="font-mono text-xs">{r.text}</span>}</span>
                {r.error && <span className="block whitespace-normal text-destructive">{r.error}</span>}
              </TableCell>
              <TableCell numeric>{r.expectedIdr === null ? "–" : rupiah(r.expectedIdr)}</TableCell>
              <TableCell numeric place="amount">{r.receivedIdr === null ? "–" : rupiah(r.receivedIdr)}</TableCell>
              <TableCell numeric place="state" className={cn("max-sm:text-left max-sm:whitespace-normal", off && "font-medium text-destructive")}><span className="sm:hidden">Selisih </span>{off === null ? "–" : <>{rupiah(off)}<span className="sm:hidden"> dari {rupiah(r.expectedIdr!)}</span></>}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
      <TableFooter>
        <TableRow><TableCell colSpan={2} className="max-sm:whitespace-normal">{angka(preview.rows.length - preview.wrong)} baris siap<span className="block text-xs font-normal text-muted-foreground sm:hidden">Selisih {rupiah(diff)} dari {rupiah(preview.expectedIdr)}</span></TableCell><TableCell numeric className="max-sm:hidden">{rupiah(preview.expectedIdr)}</TableCell><TableCell numeric>{rupiah(preview.receivedIdr)}</TableCell><TableCell numeric className={cn("max-sm:hidden", diff && "text-destructive")}>{rupiah(diff)}</TableCell></TableRow>
      </TableFooter>
    </Table>
  );
}
