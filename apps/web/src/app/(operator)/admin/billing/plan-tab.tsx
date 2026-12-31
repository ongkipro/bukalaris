import { KeepForm } from "@/components/keep-form";
import { ApprovalStep } from "@/components/approval-step";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection } from "@/components/console-section";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rupiah, tanggal, tanggalIso, tanggalSaja } from "@/lib/format";
import { checkRowClass, inlineLinkClass } from "@/lib/ui";
import { termLabel } from "@/lib/billing";
import { billingOverview, companyTaxProfile, DAY_MS, earliestIncrease, jakartaDate, planPriceRequest, PRICE_NOTICE_DAYS, PRICE_STEP_IDR, raisesPrice, SUBSCRIPTION_TERMS, TERM_PRICE, transferAccount, transferAccountRequest, type OperatorScope, type PlanPriceInput } from "@bukalaris/db";
import { changeDaysAction, changePriceAction, requestAccountAction, requestPriceAction, setAccountAction, setControlsAction, setPpnAction, withdrawPriceAction } from "./actions";
import { CompanyPanel, companyFacts, NotFilled } from "./company-data";
import { keepPanelClass } from "../cases/open-case-panel";
import Link from "next/link";

const field = "grid min-w-0 content-start gap-1.5";
const planRow = "grid gap-x-6 gap-y-2 py-3 first:pt-0 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-center";
const reason = (id: string) => <div className={field}><Label htmlFor={id}>Alasan</Label><Input id={id} name="reason" required minLength={5} maxLength={500} /></div>;

/** The four prices before PPN, a longer term with its price per month. */
const prices = (p: PlanPriceInput) => SUBSCRIPTION_TERMS.map((t) => [termLabel(t), `${rupiah(p[TERM_PRICE[t]])}${t > 1 ? ` (${rupiah(Math.round(p[TERM_PRICE[t]] / t))} per bulan)` : ""}`] as const);

/** SA-09, tab Paket: the plan every new invoice is made from, and the switches of the billing jobs. */
export async function PlanTab({ op, manage, tax }: { op: OperatorScope; manage: boolean; tax: boolean }) {
  const [o, company, price, account, asked] = await Promise.all([billingOverview(op), companyTaxProfile(op), manage ? planPriceRequest(op) : null, transferAccount(op.exec), manage ? transferAccountRequest(op) : null]);
  const now = o.now.getTime(), earliest = earliestIncrease(o.now), earliestCheaper = jakartaDate(new Date(now + DAY_MS));
  const rises = o.waiting !== null && raisesPrice(o.plan, o.waiting);
  return (
    <ConsoleSection id="paket" title="Paket saat ini">
      <dl className="divide-y text-sm" data-testid="billing-plan">
        <div className={planRow}><dt className="text-muted-foreground">Versi</dt><dd>{o.plan.version} (berlaku sejak {tanggal(o.plan.effectiveFrom)})</dd></div>
        <div id="harga" className={planRow}>
          <dt className="text-muted-foreground">Harga sebelum PPN</dt>
          <dd className="grid gap-0.5 tabular-nums" data-testid="plan-prices">{prices(o.plan).map(([term, amount]) => <span key={term}>{term}: <span className="font-medium">{amount}</span></span>)}</dd>
          {manage && (
            <dd className={price ? "sm:col-start-2" : undefined}>
              <ApprovalStep
                request={price}
                facts={price ? [...prices(price.payload), ["Mulai berlaku", price.payload.startsOn ? tanggalIso(price.payload.startsOn) : "Langsung setelah dijalankan"], ["Alasan", price.reason]] : []}
                run={changePriceAction}
                runLabel="Jalankan harga baru"
                confirm={{ title: "Jalankan harga baru?", message: `Harga 1 bulan dari ${rupiah(o.plan.monthlyDppIdr)} menjadi ${price ? rupiah(price.payload.monthlyDppIdr) : ""}, dan harga 3, 6 dan 12 bulan seperti yang disetujui. ${price?.payload.startsOn ? `Berlaku untuk tagihan yang dibuat mulai ${tanggalIso(price.payload.startsOn)}.` : "Berlaku untuk semua tagihan yang dibuat setelah ini."}${o.waiting ? ` Harga terjadwal ${tanggalSaja(o.waiting.startsAt)} diganti.` : ""}` }}
                ask={
                  <SidePanel name="harga" title="Ubah harga paket" description="Sebelum PPN, hanya untuk tagihan baru, dan butuh persetujuan orang kedua. Lama yang lebih panjang tidak boleh lebih mahal per bulannya." triggerVariant="outline" triggerSize="sm" trigger="Ubah harga">
                    <KeepForm action={requestPriceAction} className={keepPanelClass} aria-label="Ajukan harga baru">
                      <PanelBody>
                        {SUBSCRIPTION_TERMS.map((t) => (
                          <div key={t} className={field}><Label htmlFor={`p-${t}`}>Harga {termLabel(t)} (Rp)</Label><Input id={`p-${t}`} name={TERM_PRICE[t]} type="number" min={PRICE_STEP_IDR} step={PRICE_STEP_IDR} defaultValue={o.plan[TERM_PRICE[t]]} required /></div>
                        ))}
                        <div className={field}>
                          <Label htmlFor="p-start">Mulai berlaku</Label>
                          <Input id="p-start" name="startsOn" type="date" min={earliestCheaper} aria-describedby="p-start-help" />
                          <p id="p-start-help" className="text-xs text-muted-foreground">Kosong berarti langsung berlaku setelah dijalankan. Kalau ada harga yang naik, wajib diisi: minimal {PRICE_NOTICE_DAYS} hari penuh setelah dijalankan, paling cepat {tanggalIso(earliest)} kalau dijalankan hari ini. Beri jarak untuk persetujuan orang kedua.</p>
                        </div>
                        {o.waiting && <p className="text-sm">Harga terjadwal {tanggalSaja(o.waiting.startsAt)} akan diganti oleh harga ini.</p>}
                        {reason("p-reason")}
                      </PanelBody>
                      <PanelFooter><SubmitButton>Ajukan harga</SubmitButton></PanelFooter>
                    </KeepForm>
                  </SidePanel>
                }
              />
            </dd>
          )}
        </div>
        {o.waiting && (
          <div id="harga-terjadwal" className={planRow} data-testid="plan-waiting">
            <dt className="text-muted-foreground">Harga mulai {tanggalSaja(o.waiting.startsAt)}</dt>
            <dd className="grid gap-0.5 tabular-nums">
              {prices(o.waiting).map(([term, amount]) => <span key={term}>{term}: <span className="font-medium">{amount}</span></span>)}
              {o.waiting.startsAt.getTime() <= now && <span className="text-pretty">Tanggalnya sudah lewat. Harga ini mulai saat penjadwal tagihan berjalan lagi.</span>}
              {rises && (
                <span className="mt-1 text-pretty">
                  <strong className="font-medium">Umumkan ke penjual paling lambat {tanggal(new Date(o.waiting.startsAt.getTime() - PRICE_NOTICE_DAYS * DAY_MS))}.</strong> Ini tidak terkirim sendiri: <Link href="/admin/notices?panel=baru" className={inlineLinkClass}>buat pengumuman</Link> dan centang kirim lewat email. Harga di situs publik juga diubah terpisah.
                </span>
              )}
            </dd>
            {manage && (
              <dd>
                <SidePanel name="batal-harga" title="Batalkan harga terjadwal" description="Harga sekarang tetap berlaku. Kalau sudah diumumkan, beri tahu penjual bahwa harganya batal berubah." triggerVariant="outline" triggerSize="sm" trigger="Batalkan">
                  <KeepForm action={withdrawPriceAction} className={keepPanelClass} aria-label="Batalkan harga terjadwal">
                    <PanelBody>{reason("w-reason")}</PanelBody>
                    <PanelFooter><SubmitButton>Batalkan harga terjadwal</SubmitButton></PanelFooter>
                  </KeepForm>
                </SidePanel>
              </dd>
            )}
          </div>
        )}
        <div className={planRow}>
          <dt className="text-muted-foreground">Masa coba / tenggang</dt>
          <dd className="tabular-nums">{o.plan.trialDays} hari / {o.plan.graceDays} hari</dd>
          {manage && (
            <dd>
              <SidePanel name="hari" title="Hari percobaan dan tenggang" triggerVariant="outline" triggerSize="sm" trigger="Ubah hari">
                <KeepForm action={changeDaysAction} className={keepPanelClass} aria-label="Hari percobaan dan tenggang">
                  <PanelBody>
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
                </KeepForm>
              </SidePanel>
            </dd>
          )}
        </div>
        <div id="ppn" className={planRow}>
          <dt className="text-muted-foreground">PPN</dt>
          <dd className="grid gap-0.5">
            <span data-testid="billing-ppn-state">{o.plan.ppnEnabled ? "Menyala" : "Mati"}</span>
            <span className="text-xs text-muted-foreground" data-testid="billing-ppn-pkp">PPN hanya boleh dipungut oleh PKP. Untuk tiap tagihan lunas, tim membuat faktur di Coretax lalu mencatat nomornya di <Link href="/admin/billing/faktur" className="font-medium underline underline-offset-4">Faktur pajak</Link>.</span>
          </dd>
          {tax && (
            <dd>
              <SidePanel name="ppn" title="Saklar PPN" description="Hanya untuk tagihan baru. Menyalakan butuh kebijakan PPN keluaran yang berlaku." triggerVariant="outline" triggerSize="sm" trigger="Ubah PPN">
                <KeepForm action={setPpnAction} className={keepPanelClass} aria-label="Saklar PPN">
                  <PanelBody>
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
                </KeepForm>
              </SidePanel>
            </dd>
          )}
        </div>
        <div id="perusahaan" className={planRow}>
          <dt className="text-muted-foreground">Data perusahaan</dt>
          <dd className="grid gap-0.5 [overflow-wrap:anywhere]" data-testid="billing-company">
            {companyFacts(company).map(([label, value]) => <span key={label}>{label}: {value || <NotFilled />}</span>)}
          </dd>
          {tax && <dd><CompanyPanel company={company} from="billing" /></dd>}
        </div>
        <div id="rekening" className={planRow}>
          <dt className="text-muted-foreground">Rekening tujuan</dt>
          <dd className="[overflow-wrap:anywhere]" data-testid="billing-account">{account ? <>{account.bank} <span className="tabular-nums">{account.accountNumber}</span>, atas nama {account.holder}</> : "Belum diisi. Penjual diminta menghubungi tim."}</dd>
          {manage && (
            <dd className={asked ? "sm:col-start-2" : undefined}>
              <ApprovalStep
                request={asked}
                facts={asked ? [["Bank", asked.payload.bank], ["Nomor rekening", asked.payload.bankAccountNumber], ["Atas nama", asked.payload.bankAccountHolder], ["Alasan", asked.reason]] : []}
                run={setAccountAction}
                runLabel="Pakai rekening ini"
                confirm={{ title: "Pakai rekening ini?", message: asked ? `${asked.payload.bank} ${asked.payload.bankAccountNumber}, atas nama ${asked.payload.bankAccountHolder}. Semua penjual akan mentransfer langganan ke sini.` : "" }}
                ask={
                  <SidePanel name="rekening" title="Rekening tujuan langganan" description="Penjual mentransfer langganan ke rekening ini. Butuh persetujuan orang kedua." triggerVariant="outline" triggerSize="sm" trigger={account ? "Ubah rekening" : "Isi rekening"}>
                    <KeepForm action={requestAccountAction} className={keepPanelClass} aria-label="Ajukan rekening tujuan">
                      <PanelBody>
                        <div className={field}><Label htmlFor="a-bank">Bank</Label><Input id="a-bank" name="bank" required minLength={2} maxLength={60} defaultValue={account?.bank} /></div>
                        <div className={field}><Label htmlFor="a-number">Nomor rekening</Label><Input id="a-number" name="bankAccountNumber" required inputMode="numeric" maxLength={40} autoComplete="off" /></div>
                        <div className={field}><Label htmlFor="a-holder">Atas nama</Label><Input id="a-holder" name="bankAccountHolder" required minLength={2} maxLength={120} defaultValue={account?.holder} /></div>
                        {reason("a-reason")}
                      </PanelBody>
                      <PanelFooter><SubmitButton>Ajukan rekening</SubmitButton></PanelFooter>
                    </KeepForm>
                  </SidePanel>
                }
              />
            </dd>
          )}
        </div>
        <div id="kontrol" className={planRow}>
          <dt className="text-muted-foreground">Penjadwal tagihan</dt>
          <dd>{o.controls.jobsFrozen ? "Dibekukan" : "Berjalan"} · pengingat email {o.controls.dunningEnabled ? "dijadwalkan (belum tentu terkirim)" : "mati"}</dd>
          {manage && (
            <dd>
              <SidePanel name="cron" title="Kontrol penjadwal" triggerVariant="outline" triggerSize="sm" trigger="Atur penjadwal">
                <KeepForm action={setControlsAction} className={keepPanelClass} aria-label="Kontrol penjadwal tagihan">
                  <PanelBody>
                    <label className={checkRowClass}>
                      <Checkbox name="jobsFrozen" defaultChecked={o.controls.jobsFrozen} className="mt-0.5" />
                      <span>Bekukan penjadwal tagihan (setelah pemulihan basis data)</span>
                    </label>
                    <label className={checkRowClass}>
                      <Checkbox name="dunningEnabled" defaultChecked={o.controls.dunningEnabled} className="mt-0.5" />
                      <span>Jadwalkan pengingat email (belum tentu terkirim)</span>
                    </label>
                    {reason("c-reason")}
                  </PanelBody>
                  <PanelFooter><SubmitButton>Simpan kontrol</SubmitButton></PanelFooter>
                </KeepForm>
              </SidePanel>
            </dd>
          )}
        </div>
      </dl>
      <details className="text-sm">
        <summary className="inline-flex min-h-6 w-fit cursor-pointer items-center font-medium max-sm:min-h-11">Riwayat versi ({o.plans.length})</summary>
        <ol className="mt-2 divide-y">
          {o.plans.map((p) => (
            <li key={p.id} className="grid gap-0.5 py-2 sm:grid-cols-[3rem_1fr]">
              <span className="font-mono text-muted-foreground">v{p.version}</span>
              <span>{SUBSCRIPTION_TERMS.map((t) => rupiah(p[TERM_PRICE[t]])).join(" / ")} · masa coba {p.trialDays} · tenggang {p.graceDays} · PPN {p.ppnEnabled ? "menyala" : "mati"} · {tanggal(p.effectiveFrom)} · {p.reason}</span>
            </li>
          ))}
        </ol>
      </details>
    </ConsoleSection>
  );
}
