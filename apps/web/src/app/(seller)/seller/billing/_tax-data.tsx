import { randomUUID } from "node:crypto";
import { ConsoleSection, Facts } from "@/components/console-section";
import { KeepForm } from "@/components/keep-form";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { tanggal } from "@/lib/format";
import { storeTaxData, type SellerScope } from "@bukalaris/db";
import { submitTaxDataAction } from "./actions";

/** T-202: who the faktur pajak of this subscription is made out to. The owner only; the caller checks and the service checks again. */
export async function TaxData({ scope }: { scope: SellerScope }) {
  const data = await storeTaxData(scope);
  const field = "grid gap-1.5";
  return (
    <ConsoleSection
      id="data-pajak"
      title={<span className="flex flex-wrap items-center gap-2">Data pajak<StatusBadge label={data ? "Tersimpan" : "Opsional"} tone={data ? "success" : "secondary"} /></span>}
      description="Dipakai untuk faktur pajak langgananmu, tidak wajib untuk membayar. Toko lain dan afiliator tidak bisa melihatnya."
      data-testid="billing-tax-data"
      action={
        <SidePanel name="pajak" title="Data pajak" description="Dipakai untuk faktur pajak langgananmu." triggerVariant="outline" trigger={data ? "Ganti data" : "Isi data pajak"}>
          <KeepForm action={submitTaxDataAction} className={panelFormClass} aria-label="Data pajak">
            <PanelBody>
              <input type="hidden" name="requestKey" value={randomUUID()} />
              <div className={field}>
                <Label htmlFor="td-kind">Langganan ini atas nama</Label>
                <NativeSelect id="td-kind" name="kind" defaultValue={data ? `${data.payeeClass}:${data.idKind}` : "individual:nik"}>
                  <option value="individual:nik">Perorangan, dengan NIK</option>
                  <option value="individual:npwp">Perorangan, dengan NPWP</option>
                  <option value="entity:npwp">Badan usaha, dengan NPWP</option>
                </NativeSelect>
              </div>
              <div className={field}><Label htmlFor="td-id">NIK atau NPWP (16 digit)</Label><Input id="td-id" name="identifier" required inputMode="numeric" maxLength={30} autoComplete="off" /></div>
              <div className={field}><Label htmlFor="td-name">Nama terdaftar</Label><Input id="td-name" name="registeredName" required minLength={3} maxLength={150} autoComplete="off" aria-describedby="td-name-help" /><p id="td-name-help" className="text-xs text-muted-foreground">Sama persis dengan KTP atau data NPWP.</p></div>
              <div className={field}><Label htmlFor="td-address">Alamat terdaftar</Label><Textarea id="td-address" name="registeredAddress" required minLength={10} maxLength={300} rows={3} autoComplete="off" /></div>
            </PanelBody>
            <PanelFooter><SubmitButton>Simpan data pajak</SubmitButton></PanelFooter>
          </KeepForm>
        </SidePanel>
      }
    >
      {data ? (
        <Facts columns={2} items={[["Atas nama", data.payeeClass === "entity" ? "Badan usaha" : "Perorangan"], [data.idKind.toUpperCase(), <span key="i" data-testid="tax-data-last4">Berakhir {data.idLast4}</span>], ["Diisi", tanggal(data.submittedAt)]]} />
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="tax-data-empty">Belum diisi.</p>
      )}
    </ConsoleSection>
  );
}
