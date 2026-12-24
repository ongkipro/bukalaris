import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection, Facts } from "@/components/console-section";
import { KeepForm } from "@/components/keep-form";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { fakturStateLabel, fakturStateTone } from "@/lib/billing";
import { tanggal, tanggalIso } from "@/lib/format";
import { fakturOf, jakartaDate, type OperatorScope } from "@bukalaris/db";
import { closeFakturAction, recordFakturAction } from "./actions";

/** T-202: the faktur pajak of one paid invoice with PPN. The team makes it in Coretax and copies its number here; nothing is sent from here. */
export async function FakturSection({ op, invoiceId, from, manage }: { op: OperatorScope; invoiceId: string; from: string; manage: boolean }) {
  const found = await fakturOf(op, invoiceId);
  if (!found) return null;
  const { row: r, history } = found;
  const issued = history.find((f) => f.status === "issued");
  const grid = "grid gap-3 md:grid-cols-2 [&>[role=alert]]:col-span-full";
  return (
    <ConsoleSection id="faktur" title="Faktur pajak" className="gap-6" action={<StatusBadge label={fakturStateLabel[r.state]} tone={fakturStateTone[r.state]} data-testid="faktur-state" />}>
      <Facts
        columns={2}
        items={[
          issued ? ["Nomor", <span key="n" className="font-mono" data-testid="faktur-number">{issued.fakturNumber}</span>] : ["Batas unggah", <span key="d" data-testid="faktur-due">{tanggalIso(r.dueOn)}{r.late && <strong className="text-destructive">, lewat batas</strong>}</span>],
          issued ? ["Tanggal faktur", tanggalIso(issued.fakturDate)] : ["Uang masuk", tanggalIso(r.paidOn)],
          issued ? ["Dicatat", tanggal(issued.recordedAt)] : ["Data pajak penjual", r.identityId === null ? "Belum diisi. Minta penjual mengisinya di menu Langganan." : "Sudah diisi. Lengkapnya ada di file dari halaman Faktur pajak."],
        ]}
      />
      {manage && !issued && (
        <KeepForm action={recordFakturAction.bind(null, invoiceId, from, r.identityId)} className={grid} aria-label="Catat faktur pajak">
          <div className="grid gap-1.5"><Label htmlFor="fk-number">Nomor faktur dari Coretax (17 digit)</Label><Input id="fk-number" name="fakturNumber" required inputMode="numeric" maxLength={30} autoComplete="off" /></div>
          <div className="grid gap-1.5"><Label htmlFor="fk-date">Tanggal faktur</Label><Input id="fk-date" name="fakturDate" type="date" required max={jakartaDate(new Date())} /></div>
          <div className="md:col-span-2"><SubmitButton>Catat faktur</SubmitButton></div>
        </KeepForm>
      )}
      {manage && issued && (
        <KeepForm action={closeFakturAction.bind(null, invoiceId, from, issued.id)} className={grid} aria-label="Faktur dibatalkan atau diganti">
          <div className="grid gap-1.5"><Label htmlFor="fk-outcome">Yang terjadi di Coretax</Label><NativeSelect id="fk-outcome" name="outcome" defaultValue="replaced"><option value="replaced">Diganti</option><option value="cancelled">Dibatalkan</option></NativeSelect></div>
          <div className="grid gap-1.5"><Label htmlFor="fk-reason">Alasan</Label><Input id="fk-reason" name="reason" required minLength={5} maxLength={500} /></div>
          <div className="md:col-span-2"><ConfirmSubmit variant="outline" title="Tandai faktur ini tidak berlaku?" message="Lakukan setelah faktur dibatalkan atau diganti di Coretax. Tagihan kembali ke daftar sampai faktur berikutnya dicatat.">Tandai tidak berlaku</ConfirmSubmit></div>
        </KeepForm>
      )}
      {history.some((f) => f.status !== "issued") && (
        <ul className="divide-y text-sm" data-testid="faktur-history">
          {history.filter((f) => f.status !== "issued").map((f) => (
            <li key={f.id} className="grid gap-0.5 py-2.5 [overflow-wrap:anywhere]"><span><span className="font-mono">{f.fakturNumber}</span>, {tanggalIso(f.fakturDate)}</span><span className="text-muted-foreground">{fakturStateLabel[f.status]} {f.endedAt && tanggal(f.endedAt)}: {f.endReason}</span></li>
          ))}
        </ul>
      )}
    </ConsoleSection>
  );
}
