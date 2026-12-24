import { ApprovalStep } from "@/components/approval-step";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Facts } from "@/components/console-section";
import { KeepForm } from "@/components/keep-form";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { angka, tanggal, tanggalIso, tanggalSaja } from "@/lib/format";
import { jakartaDate, type VipState } from "@bukalaris/db";
import { keepPanelClass } from "../cases/open-case-panel";
import { endVipAction, extendTrialAction, requestVipAction, runVipAction } from "./actions";

const field = "grid min-w-0 content-start gap-1.5";
const lastDay = (endsOn: string | null) => (endsOn ? tanggalIso(endsOn) : "Tanpa batas");
const reason = (id: string, name = "reason", required = true) => <div className={field}><Label htmlFor={id}>Alasan</Label><Input id={id} name={name} required={required} minLength={5} maxLength={500} /></div>;

/** The last free day and the reason of a VIP request. `optional`: beside a tick (a new store), where the server asks for the reason once it is ticked. */
export const VipFields = ({ optional = false }: { optional?: boolean }) => (
  <>
    <div className={field}>
      <Label htmlFor="v-ends">Hari VIP terakhir (opsional)</Label>
      <Input id="v-ends" name="endsOn" type="date" min={jakartaDate(new Date())} aria-describedby="v-ends-help" />
      <p id="v-ends-help" className="text-xs text-muted-foreground">Kosongkan kalau VIP tanpa batas waktu.</p>
    </div>
    {reason("v-reason", "vipReason", !optional)}
  </>
);

/** T-198: a store that runs free of charge, and a longer trial. What the time already paid becomes is said before anything is confirmed. */
export function StoreVip({ storeId, storeName, vip }: { storeId: number; storeName: string; vip: VipState }) {
  const { active, request, leftMs, graceDays } = vip;
  const left = Math.floor(leftMs / 86_400_000);
  const after = left > graceDays
    ? `Sisa masa aktif ${angka(left)} hari disimpan dan berjalan lagi setelah VIP selesai.`
    : `Setelah VIP selesai, toko masih aktif paling sedikit ${angka(graceDays)} hari sebelum ditagih.`;
  if (active) {
    return (
      <div className="grid justify-items-start gap-3 text-sm" data-testid="store-vip">
        <Facts items={[["VIP sejak", tanggalSaja(active.since)], ["Alasan", active.reason]]} />
        <SidePanel name="vip-selesai" title="Akhiri VIP" triggerVariant="outline" triggerSize="sm" trigger="Akhiri VIP">
          <KeepForm action={endVipAction.bind(null, storeId)} className={keepPanelClass} aria-label="Akhiri VIP">
            <PanelBody>
              <Facts items={[["Toko", storeName], ["Kalau diakhiri sekarang", `Tetap aktif sampai ${tanggal(vip.resumeIfEnded!)}, lalu ditagih seperti biasa. Masa VIP tidak ditagih.`]]} />
              {reason("ve-reason")}
            </PanelBody>
            <PanelFooter><ConfirmSubmit title="Akhiri VIP?" message={`${storeName} tetap aktif sampai ${tanggal(vip.resumeIfEnded!)}.`} variant="outline">Akhiri VIP</ConfirmSubmit></PanelFooter>
          </KeepForm>
        </SidePanel>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-start gap-3" data-testid="store-vip">
      <ApprovalStep
        request={request}
        facts={request ? [["VIP sampai", lastDay(request.endsOn)], ["Alasan", request.reason], ["Setelah VIP", after]] : []}
        run={runVipAction.bind(null, storeId)}
        runLabel="Jadikan VIP"
        confirm={{ title: "Jadikan VIP?", message: `${storeName}, sampai ${request ? lastDay(request.endsOn).toLowerCase() : ""}. Tidak ada tagihan selama VIP, dan tagihan yang belum dibayar dibatalkan. ${after}` }}
        ask={
          <SidePanel name="vip" title="Jadikan VIP" description="Toko gratis, tanpa tagihan. Butuh persetujuan orang kedua." triggerVariant="outline" triggerSize="sm" trigger="Jadikan VIP">
            <KeepForm action={requestVipAction.bind(null, storeId)} className={keepPanelClass} aria-label="Ajukan VIP">
              <PanelBody>
                <Facts items={[["Toko", storeName], ["Setelah VIP", after]]} />
                <VipFields />
              </PanelBody>
              <PanelFooter><SubmitButton>Ajukan VIP</SubmitButton></PanelFooter>
            </KeepForm>
          </SidePanel>
        }
      />
      {vip.trialExtendable > 0 && (
        <SidePanel name="masa-coba" title="Perpanjang masa coba" description="Berlaku langsung. Tagihan pertama ikut mundur." triggerVariant="outline" triggerSize="sm" trigger="Perpanjang masa coba">
          <KeepForm action={extendTrialAction.bind(null, storeId)} className={keepPanelClass} aria-label="Perpanjang masa coba">
            <PanelBody>
              <div className={field}>
                <Label htmlFor="t-days">Tambahan hari</Label>
                <Input id="t-days" name="days" type="number" min={1} max={vip.trialExtendable} step={1} required aria-describedby="t-days-help" />
                <p id="t-days-help" className="text-xs text-muted-foreground">Paling banyak {angka(vip.trialExtendable)} hari.</p>
              </div>
              {reason("t-reason")}
            </PanelBody>
            <PanelFooter><SubmitButton>Perpanjang</SubmitButton></PanelFooter>
          </KeepForm>
        </SidePanel>
      )}
    </div>
  );
}
