import { ApprovalStep } from "@/components/approval-step";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection, Facts } from "@/components/console-section";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { rupiah, tanggal } from "@/lib/format";
import { checkRowClass } from "@/lib/ui";
import { billingOverview, planPriceRequest, type OperatorScope } from "@bukalaris/db";
import { changeDaysAction, changePriceAction, requestPriceAction, setControlsAction, setPpnAction } from "./actions";

const field = "grid min-w-0 content-start gap-1.5";
const planRow = "grid gap-x-6 gap-y-2 py-3 first:pt-0 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-center";
const reason = (id: string) => <div className={field}><Label htmlFor={id}>Alasan</Label><Input id={id} name="reason" required minLength={5} maxLength={500} /></div>;

/** SA-09, tab Paket: the plan every new invoice is made from, and the switches of the billing jobs. */
export async function PlanTab({ op, manage, tax }: { op: OperatorScope; manage: boolean; tax: boolean }) {
  const [o, price] = await Promise.all([billingOverview(op), manage ? planPriceRequest(op) : null]);
  return (
    <ConsoleSection id="paket" title="Paket saat ini">
      <dl className="divide-y text-sm" data-testid="billing-plan">
        <div className={planRow}><dt className="text-muted-foreground">Versi</dt><dd>{o.plan.version} (berlaku sejak {tanggal(o.plan.effectiveFrom)})</dd></div>
        <div id="harga" className={planRow}>
          <dt className="text-muted-foreground">Harga DPP</dt>
          <dd className="font-medium tabular-nums">{rupiah(o.plan.monthlyDppIdr)} per toko per bulan</dd>
          {manage && (
            <dd className={price ? "sm:col-start-2" : undefined}>
              <ApprovalStep
                request={price}
                facts={price ? [["Harga baru", `${rupiah(price.payload.monthlyDppIdr)} per toko per bulan`], ["Alasan", price.reason]] : []}
                run={changePriceAction}
                runLabel="Jalankan harga baru"
                confirm={{ title: "Jalankan harga baru?", message: `Dari ${rupiah(o.plan.monthlyDppIdr)} menjadi ${price ? rupiah(price.payload.monthlyDppIdr) : ""} untuk semua tagihan yang dibuat setelah ini.` }}
                ask={
                  <SidePanel name="harga" title="Ubah harga paket" description="Hanya untuk tagihan baru, dan butuh persetujuan orang kedua." triggerVariant="outline" triggerSize="sm" trigger="Ubah harga">
                    <form action={requestPriceAction} className={panelFormClass} aria-label="Ajukan harga baru">
                      <PanelBody>
                        <CsrfField />
                        <Facts items={[["Harga sekarang", `${rupiah(o.plan.monthlyDppIdr)} per toko per bulan`]]} />
                        <div className={field}><Label htmlFor="p-price">Harga DPP baru (Rp)</Label><Input id="p-price" name="monthlyDppIdr" type="number" min={1} step={1} required /></div>
                        {reason("p-reason")}
                      </PanelBody>
                      <PanelFooter><SubmitButton>Ajukan harga</SubmitButton></PanelFooter>
                    </form>
                  </SidePanel>
                }
              />
            </dd>
          )}
        </div>
        <div className={planRow}>
          <dt className="text-muted-foreground">Percobaan / tenggang</dt>
          <dd className="tabular-nums">{o.plan.trialDays} hari / {o.plan.graceDays} hari</dd>
          {manage && (
            <dd>
              <SidePanel name="hari" title="Hari percobaan dan tenggang" triggerVariant="outline" triggerSize="sm" trigger="Ubah hari">
                <form action={changeDaysAction} className={panelFormClass} aria-label="Hari percobaan dan tenggang">
                  <PanelBody>
                    <CsrfField />
                    <div className={field}>
                      <Label htmlFor="d-trial">Hari percobaan</Label>
                      <Input id="d-trial" name="trialDays" type="number" min={0} max={60} defaultValue={o.plan.trialDays} required aria-describedby="d-trial-help" />
                      <p id="d-trial-help" className="text-xs text-muted-foreground">Untuk toko yang dibuat setelah ini.</p>
                    </div>
                    <div className={field}>
                      <Label htmlFor="d-grace">Hari tenggang</Label>
                      <Input id="d-grace" name="graceDays" type="number" min={0} max={60} defaultValue={o.plan.graceDays} required aria-describedby="d-grace-help" />
                      <p id="d-grace-help" className="text-xs text-muted-foreground">Untuk masa aktif yang berakhir setelah ini.</p>
                    </div>
                    {reason("d-reason")}
                  </PanelBody>
                  <PanelFooter><SubmitButton>Simpan hari</SubmitButton></PanelFooter>
                </form>
              </SidePanel>
            </dd>
          )}
        </div>
        <div id="ppn" className={planRow}>
          <dt className="text-muted-foreground">PPN</dt>
          <dd data-testid="billing-ppn-state">{o.plan.ppnEnabled ? "Menyala" : "Mati"}</dd>
          {tax && (
            <dd>
              <SidePanel name="ppn" title="Saklar PPN" description="Hanya untuk tagihan baru. Menyalakan butuh kebijakan PPN keluaran yang berlaku." triggerVariant="outline" triggerSize="sm" trigger="Ubah PPN">
                <form action={setPpnAction} className={panelFormClass} aria-label="Saklar PPN">
                  <PanelBody>
                    <CsrfField />
                    <input type="hidden" name="enabled" value={o.plan.ppnEnabled ? "0" : "1"} />
                    {reason("ppn-reason")}
                    <label className={checkRowClass}>
                      <Checkbox name="confirmed" required className="mt-0.5" />
                      <span>Saya paham: dokumen hukum, pajak dan status PKP adalah tanggung jawab pemilik, dan perubahan ini hanya untuk tagihan baru.</span>
                    </label>
                  </PanelBody>
                  <PanelFooter>
                    <ConfirmSubmit message={o.plan.ppnEnabled ? "Matikan PPN untuk tagihan baru?" : "Nyalakan PPN untuk tagihan baru?"} variant="outline">
                      {o.plan.ppnEnabled ? "Matikan PPN" : "Nyalakan PPN"}
                    </ConfirmSubmit>
                  </PanelFooter>
                </form>
              </SidePanel>
            </dd>
          )}
        </div>
        <div id="kontrol" className={planRow}>
          <dt className="text-muted-foreground">Cron tagihan</dt>
          <dd>{o.controls.jobsFrozen ? "Dibekukan" : "Berjalan"} · pengingat surel {o.controls.dunningEnabled ? "dijadwalkan (belum tentu terkirim)" : "mati"}</dd>
          {manage && (
            <dd>
              <SidePanel name="cron" title="Kontrol cron" triggerVariant="outline" triggerSize="sm" trigger="Atur cron">
                <form action={setControlsAction} className={panelFormClass} aria-label="Kontrol cron tagihan">
                  <PanelBody>
                    <CsrfField />
                    <label className={checkRowClass}>
                      <Checkbox name="jobsFrozen" defaultChecked={o.controls.jobsFrozen} className="mt-0.5" />
                      <span>Bekukan cron tagihan (setelah pemulihan basis data)</span>
                    </label>
                    <label className={checkRowClass}>
                      <Checkbox name="dunningEnabled" defaultChecked={o.controls.dunningEnabled} className="mt-0.5" />
                      <span>Jadwalkan pengingat surel (belum tentu terkirim)</span>
                    </label>
                    {reason("c-reason")}
                  </PanelBody>
                  <PanelFooter><SubmitButton>Simpan kontrol</SubmitButton></PanelFooter>
                </form>
              </SidePanel>
            </dd>
          )}
        </div>
      </dl>
      <details className="text-sm">
        <summary className="min-h-6 w-fit cursor-pointer font-medium">Riwayat versi ({o.plans.length})</summary>
        <ol className="mt-2 divide-y">
          {o.plans.map((p) => (
            <li key={p.id} className="grid gap-0.5 py-2 sm:grid-cols-[3rem_1fr]">
              <span className="font-mono text-muted-foreground">v{p.version}</span>
              <span>{rupiah(p.monthlyDppIdr)} · percobaan {p.trialDays} · tenggang {p.graceDays} · PPN {p.ppnEnabled ? "menyala" : "mati"} · {tanggal(p.effectiveFrom)} · {p.reason}</span>
            </li>
          ))}
        </ol>
      </details>
    </ConsoleSection>
  );
}
