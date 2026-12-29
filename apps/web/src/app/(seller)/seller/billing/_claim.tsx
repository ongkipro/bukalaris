import { Facts } from "@/components/console-section";
import { KeepForm } from "@/components/keep-form";
import { NoticeMessage } from "@/components/notice-message";
import { keepPanelClass, PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tanggal, tanggalIso } from "@/lib/format";
import { CLAIM_MAX_AGE_DAYS, DAY_MS, jakartaDate, type TransferClaim } from "@bukalaris/db";
import { claimTransferAction } from "./actions";

/** The team could not record the last transfer: read before the transfer steps, whose amount may not be what is still owed. */
export const ClaimRefused = ({ claim }: { claim: TransferClaim | null }) => claim?.status === "not_found" && (
  <NoticeMessage tone="warning">Transfermu belum bisa dicatat. Catatan tim: {claim.endReason}</NoticeMessage>
);

/** T-204: "Saya sudah transfer" for one invoice, and what became of it. The caller shows it to the owner of the store only. `payable`: the invoice still waits for money. Why a transfer could not be recorded stands in `ClaimRefused`. */
export function TransferClaimBox({ invoiceId, claim, payable, on, secondary = false }: { invoiceId: string; claim: TransferClaim | null; payable: boolean; on: "list" | "invoice"; secondary?: boolean }) {
  const open = claim?.status === "open" ? claim : null;
  const now = new Date();
  return (
    <div className="grid justify-items-start gap-3 text-sm" data-testid="transfer-claim" data-state={claim?.status ?? "none"}>
      {open && (
        <>
          <p className="font-medium">Sedang dicek tim</p>
          <Facts items={[["Tanggal transfer", tanggalIso(open.transferDate)], ["Nama pengirim", open.senderName], ["Dikirim", tanggal(open.updatedAt)]]} />
          <p className="text-muted-foreground">{payable ? "Tagihan lunas setelah transfermu ditemukan dan dicatat. Kamu dapat email." : "Periode tagihan ini sudah lewat, tapi kabarmu tetap dicek. Kamu dapat email."}</p>
        </>
      )}
      {claim?.status === "handled" && <NoticeMessage tone="warning">Kabar transfermu sudah dijawab. Catatan tim: {claim.endReason}</NoticeMessage>}
      {payable && (
        <SidePanel name="transfer" title={open ? "Perbaiki kabar transfer" : "Saya sudah transfer"} description="Tim mencocokkannya dengan mutasi bank." triggerVariant={open || secondary ? "outline" : "default"} trigger={open ? "Perbaiki" : claim?.status === "not_found" ? "Kirim ulang" : "Saya sudah transfer"}>
          <KeepForm action={claimTransferAction.bind(null, invoiceId, on)} className={keepPanelClass} aria-label="Saya sudah transfer">
            <PanelBody>
              <div className="grid gap-1.5"><Label htmlFor="tc-date">Tanggal transfer</Label><Input id="tc-date" name="transferDate" type="date" required defaultValue={claim?.transferDate ?? jakartaDate(now)} min={jakartaDate(new Date(now.getTime() - CLAIM_MAX_AGE_DAYS * DAY_MS))} max={jakartaDate(now)} /></div>
              <div className="grid gap-1.5"><Label htmlFor="tc-name">Nama pengirim</Label><Input id="tc-name" name="senderName" required minLength={2} maxLength={100} autoComplete="off" defaultValue={claim?.senderName ?? ""} aria-describedby="tc-name-help" /><p id="tc-name-help" className="text-xs text-muted-foreground">Sama dengan nama pemilik rekening yang dipakai. Dihapus 90 hari setelah dicek.</p></div>
            </PanelBody>
            <PanelFooter><SubmitButton>{open ? "Simpan" : "Kirim"}</SubmitButton></PanelFooter>
          </KeepForm>
        </SidePanel>
      )}
    </div>
  );
}
