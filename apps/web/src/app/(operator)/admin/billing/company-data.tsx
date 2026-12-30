import { KeepForm } from "@/components/keep-form";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tanggalIso } from "@/lib/format";
import type { CompanyTaxProfile } from "@bukalaris/db";
import { keepPanelClass } from "../cases/open-case-panel";
import { setCompanyTaxAction } from "./actions";

const field = "grid min-w-0 content-start gap-1.5";

/** The operator company (T-202), one source for Pengaturan platform and the tab Paket. A value nobody gave is null, never a guess. */
export const companyFacts = (c: CompanyTaxProfile) =>
  [["Nama", c.legalName], ["NPWP", c.npwp ? (c.npwp.last4 ? `berakhir ${c.npwp.last4}` : "tersimpan, tapi kuncinya tidak ada") : null], ["PKP sejak", c.pkpSince && tanggalIso(c.pkpSince)], ["Alamat", c.registeredAddress]] as const;

export const NotFilled = () => <span className="text-muted-foreground">belum diisi</span>;

/** Its form (`tax.manage`); saving comes back to the page it was opened on. */
export const CompanyPanel = ({ company, from }: { company: CompanyTaxProfile; from: "settings" | "billing" }) => (
  <SidePanel name="perusahaan" title="Data perusahaan" description="Penjual jasa di faktur pajak. Nama dan alamat juga tercetak di tagihan penjual, termasuk tagihan lama. Kosongkan yang belum diketahui." triggerVariant="outline" triggerSize="sm" trigger="Ubah data">
    <KeepForm action={setCompanyTaxAction.bind(null, from)} className={keepPanelClass} aria-label="Data perusahaan">
      <PanelBody>
        <div className={field}><Label htmlFor="ct-name">Nama perusahaan</Label><Input id="ct-name" name="legalName" maxLength={150} defaultValue={company.legalName ?? ""} /></div>
        <div className={field}><Label htmlFor="ct-npwp">NPWP (16 digit)</Label><Input id="ct-npwp" name="npwp" inputMode="numeric" maxLength={30} autoComplete="off" aria-describedby="ct-npwp-help" /><p id="ct-npwp-help" className="text-xs text-muted-foreground">{company.npwp ? "Kosongkan kalau tidak berubah." : "Disimpan terenkripsi."}</p></div>
        <div className={field}><Label htmlFor="ct-pkp">PKP sejak</Label><Input id="ct-pkp" name="pkpSince" type="date" defaultValue={company.pkpSince ?? ""} /></div>
        <div className={field}><Label htmlFor="ct-address">Alamat terdaftar</Label><Input id="ct-address" name="registeredAddress" maxLength={300} defaultValue={company.registeredAddress ?? ""} /></div>
        <div className={field}><Label htmlFor="ct-reason">Alasan</Label><Input id="ct-reason" name="reason" required minLength={5} maxLength={500} /></div>
      </PanelBody>
      <PanelFooter><SubmitButton>Simpan data</SubmitButton></PanelFooter>
    </KeepForm>
  </SidePanel>
);
