import { KeepForm } from "@/components/keep-form";
import { ApprovalStep } from "@/components/approval-step";
import { AskButton } from "@/components/ask-button";
import { ConsoleSection, Facts, Nothing } from "@/components/console-section";
import { Disclosure } from "@/components/disclosure";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { Streamed } from "@/components/route-loading";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleGate } from "@/lib/console-gate";
import { capabilityLabel } from "@/lib/console-labels";
import { allowed } from "@/lib/context";
import { angka, rupiah, tanggal } from "@/lib/format";
import { parsePage } from "@/lib/paging";
import { checkRowClass, inlineLinkClass } from "@/lib/ui";
import { ACCOUNT_STATES, applyMargin, db, getMarginRule, marginRuleAudit, mengantarAccountRequestsSetting, mengantarLiveSetting, mengantarProductionRequest, ROUND_TO_OPTIONS, shippingAccountHealth, shippingPolicyOverview, shippingRequests, type OperatorScope } from "@bukalaris/db";
import Link from "next/link";
import { AccessDenied } from "../access-denied";
import { closeProductionAction, recordSandboxPassAction, requestAccountRequestsAction, requestMarginAction, requestProductionAction, requestSettingsAction, runAccountRequestsAction, runMarginAction, runProductionAction, runSettingsAction, saveCashbackRuleAction, setCourierPolicyAction, stopAccountRequestsAction } from "./actions";
import { AccountBadge, AccountReads, KIND_LABEL, UNCONNECTED, usedAccounts } from "./courier-health";
import { keepPanelClass } from "../cases/open-case-panel";

export const metadata = { title: "Kurir dan ongkir" };

/** The rates belong to the platform-held accounts no new store uses (D-27), so they come last. */
const TABS = [["kurir", "Kurir"], ["akses", "Akses penyedia"], ["tarif", "Tarif"]] as const;
type Tab = (typeof TABS)[number][0];
/** Which tab holds a panel: a panel link names only the panel when there is no JavaScript. */
const tabOfPanel = (panel: unknown): Tab => (typeof panel !== "string" ? "kurir" : panel.startsWith("layanan") ? "kurir" : panel === "uji-sandbox" || panel === "buka-produksi" || panel === "buka-akun-toko" ? "akses" : "tarif");

/** Provider costs observed on a Jakarta to Bandung 1 kg route (docs/tracks/shipping.md). */
const SAMPLE_COSTS = [9_000, 10_500, 15_494, 22_320];
const SAVED: Record<string, string> = {
  requested: "Diajukan. Menunggu orang kedua.",
  applied: "Tersimpan.",
  cashback_saved: "Draf tersimpan. Cashback tetap mati.",
  courier_saved: "Tersimpan, hanya berlaku untuk pesanan baru.",
  sandbox_pass: "Uji sandbox tercatat.",
  production_switch: "Tersimpan.",
  account_requests: "Tersimpan.",
};
const STATE_LABEL = { attention: "Perlu perhatian", pending: "Menunggu pembuatan", unconnected: "Belum terhubung", active: "Aktif" } as const;

type Rule = { fixedIdr: number; percentBps: number; roundTo: number };
const persen = (bps: number) => `${(bps / 100).toLocaleString("id-ID")}%`;
const roundText = (r: number) => (r === 1 ? "Tanpa pembulatan" : rupiah(r));
const UNVERIFIED = "Klaim retur gratis dari kurir belum terverifikasi.";
const marginFacts = (r: Rule) => [["Margin tetap", rupiah(r.fixedIdr)], ["Margin persen", `${persen(r.percentBps)} dari biaya kurir`], ["Pembulatan ke atas", roundText(r.roundTo)]] as const;
const settingFacts = (s: { discountIdr: number; discountBps: number; preferPartner: boolean }) => [["Diskon tetap", rupiah(s.discountIdr)], ["Diskon persen", persen(s.discountBps)], ["Akun yang dipakai", s.preferPartner ? "Akun mitra toko" : "Akun induk"]] as const;
/** The stored line `fixed=2000 bps=0 roundTo=500` in words. */
function marginChange(reason: string | null) {
  const m = /^fixed=(\d+) bps=(\d+) roundTo=(\d+)$/.exec(reason ?? "");
  return m ? `${rupiah(Number(m[1]))} + ${persen(Number(m[2]))}, ${m[3] === "1" ? "tanpa pembulatan" : `dibulatkan ke ${rupiah(Number(m[3]))}`}` : (reason ?? "–");
}

async function Rates({ op }: { op: OperatorScope }) {
  const [rule, { settings, cashbackRules }, requests, audit] = await Promise.all([getMarginRule(db()), shippingPolicyOverview(op), shippingRequests(op), marginRuleAudit(op)]);
  const margin = requests.margin?.stale ? null : requests.margin;
  const discount = requests.settings?.stale ? null : requests.settings;
  return (
    <>
      <ConsoleSection
        id="margin"
        title="Margin"
        action={margin?.step !== "ready" && (
          <SidePanel name="ubah-margin" title="Ubah margin" description="Untuk pesanan baru, setelah orang kedua setuju." trigger="Ubah margin" triggerVariant="outline" triggerSize="sm">
            <KeepForm action={requestMarginAction} className={keepPanelClass} aria-label="Ubah margin">
              <PanelBody>
                <div className="grid gap-1.5"><Label htmlFor="fixedIdr">Margin tetap (Rp)</Label><Input id="fixedIdr" name="fixedIdr" type="number" inputMode="numeric" min={0} max={100000} step={1} defaultValue={rule.fixedIdr} required className="max-w-40 tabular-nums" /></div>
                <div className="grid gap-1.5"><Label htmlFor="percent">Margin persen (%)</Label><Input id="percent" name="percent" type="number" inputMode="decimal" min={0} max={100} step={0.01} defaultValue={rule.percentBps / 100} required className="max-w-40 tabular-nums" /></div>
                <div className="grid gap-1.5">
                  <Label htmlFor="roundTo">Pembulatan ke atas</Label>
                  <NativeSelect id="roundTo" name="roundTo" defaultValue={rule.roundTo} className="max-w-52">
                    {ROUND_TO_OPTIONS.map((r) => <option key={r} value={r}>{roundText(r)}</option>)}
                  </NativeSelect>
                </div>
              </PanelBody>
              <PanelFooter><SubmitButton pendingText="Mengajukan…">Ajukan perubahan</SubmitButton></PanelFooter>
            </KeepForm>
          </SidePanel>
        )}
      >
        <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
          <div className="grid content-start gap-6" data-testid="margin-rule">
            <Facts items={marginFacts(rule)} />
            <ApprovalStep request={margin} ask={null} facts={margin ? marginFacts(margin.asked) : []} run={runMarginAction} runLabel="Terapkan margin" confirm={{ title: "Terapkan margin ini?", message: "Berlaku untuk pesanan baru mulai sekarang." }} />
          </div>
          <div className="grid min-w-0 content-start gap-2">
            <h3 className="text-sm font-medium">Contoh hasil</h3>
            <Table aria-label="Contoh hasil margin">
              <TableHeader><TableRow><TableHead numeric>Biaya kurir</TableHead><TableHead numeric>Margin</TableHead><TableHead numeric>Dibayar pembeli</TableHead></TableRow></TableHeader>
              <TableBody>
                {SAMPLE_COSTS.map((cost) => {
                  const fee = applyMargin(cost, rule);
                  return (
                    <TableRow key={cost} data-testid="margin-preview">
                      <TableCell numeric>{rupiah(fee.providerCost)}</TableCell>
                      <TableCell numeric className="text-muted-foreground">{rupiah(fee.margin)}</TableCell>
                      <TableCell numeric className="font-medium">{rupiah(fee.buyerFee)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
        <Disclosure title="Riwayat perubahan margin" meta={audit.length ? tanggal(audit[0]!.createdAt) : "Belum pernah diubah"}>
          {audit.length > 0 && (
            <ol className="grid gap-2">
              {audit.map((a) => (
                <li key={a.id} className="grid gap-0.5 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
                  <Link href={`/admin/audit/${a.id}`} className={inlineLinkClass}><time dateTime={a.createdAt.toISOString()}>{tanggal(a.createdAt)}</time></Link>
                  <span className="tabular-nums">{marginChange(a.reason)}</span>
                </li>
              ))}
            </ol>
          )}
        </Disclosure>
      </ConsoleSection>

      <ConsoleSection
        id="kebijakan"
        title="Diskon ongkir dan rute akun"
        description="Diskon diambil dari margin platform, bukan saldo penjual."
        data-testid="shipping-settings"
        action={discount?.step !== "ready" && (
          <SidePanel name="ubah-diskon" title="Ubah diskon dan rute" description="Untuk pesanan baru, setelah orang kedua setuju." trigger="Ubah diskon" triggerVariant="outline" triggerSize="sm">
            <KeepForm action={requestSettingsAction} className={keepPanelClass} aria-label="Ubah diskon dan rute">
              <PanelBody>
                <input type="hidden" name="revision" value={settings.revision} />
                <div className="grid gap-1.5"><Label htmlFor="discountIdr">Diskon tetap (Rp)</Label><Input id="discountIdr" name="discountIdr" type="number" inputMode="numeric" min={0} max={100000} step={1} defaultValue={settings.discountIdr} required className="max-w-40 tabular-nums" /></div>
                <div className="grid gap-1.5"><Label htmlFor="discountPercent">Diskon persen (%)</Label><Input id="discountPercent" name="discountPercent" type="number" inputMode="decimal" min={0} max={100} step={0.01} defaultValue={settings.discountBps / 100} required className="max-w-40 tabular-nums" /></div>
                <div className="grid gap-1">
                  <label className={checkRowClass}><Checkbox id="preferPartner" name="preferPartner" defaultChecked={settings.preferPartner} className="mt-0.5" aria-describedby="partner-help" /><span>Pakai akun mitra toko</span></label>
                  <p id="partner-help" className="text-xs text-muted-foreground">Jangan nyalakan sebelum pencairan dana akun mitra terverifikasi.</p>
                </div>
                <div className="grid gap-1.5"><Label htmlFor="settings-reason">Alasan</Label><Input id="settings-reason" name="reason" minLength={5} maxLength={300} required /></div>
              </PanelBody>
              <PanelFooter><SubmitButton pendingText="Mengajukan…">Ajukan perubahan</SubmitButton></PanelFooter>
            </KeepForm>
          </SidePanel>
        )}
      >
        <Facts columns={3} items={settingFacts(settings)} />
        <ApprovalStep request={discount} ask={null} facts={discount ? [...settingFacts(discount.asked), ["Alasan", discount.reason]] : []} run={runSettingsAction} runLabel="Terapkan diskon dan rute" confirm={{ title: "Terapkan diskon dan rute ini?", message: "Berlaku untuk pesanan baru mulai sekarang." }} />
      </ConsoleSection>

      <ConsoleSection
        id="cashback"
        title="Pembagian cashback ongkir"
        data-testid="cashback"
        action={<SidePanel name="cashback-draf" title="Draf aturan cashback" description="Draf tidak mengubah saldo siapa pun." trigger="Tulis draf" triggerVariant="outline" triggerSize="sm"><CashbackForm /></SidePanel>}
      >
        <p className="text-sm text-muted-foreground" data-testid="cashback-state">Cashback mati sampai pembagiannya diputuskan.</p>
        {cashbackRules.length > 0 && (
          <ul className="grid gap-3 text-sm">
            {cashbackRules.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={`cashback-rule-${r.id}`}>
                <span className="min-w-0 flex-1 basis-60">{r.courierCode || "Semua kurir"}{r.serviceCode ? ` ${r.serviceCode}` : ""}: penjual dapat {persen(r.sellerShareBps)} + {rupiah(r.fixedSellerBonusIdr)}</span>
                <StatusBadge label="Draf, tidak berlaku" tone="secondary" />
                <SidePanel name={`cashback-${r.id}`} title="Ubah draf cashback" description="Draf tidak mengubah saldo siapa pun." trigger="Ubah" triggerVariant="ghost" triggerSize="sm"><CashbackForm rule={r} /></SidePanel>
              </li>
            ))}
          </ul>
        )}
      </ConsoleSection>
    </>
  );
}

function CashbackForm({ rule }: { rule?: { id: number; courierCode: string; serviceCode: string; sellerShareBps: number; fixedSellerBonusIdr: number; revision: number } }) {
  const id = `cb-${rule?.id ?? "baru"}`;
  return (
    <KeepForm action={saveCashbackRuleAction} className={keepPanelClass} aria-label="Draf aturan cashback">
      <PanelBody>
        <input type="hidden" name="revision" value={rule?.revision ?? 0} />
        <div className="grid gap-1.5"><Label htmlFor={`${id}-courier`}>Kode kurir (kosong = semua)</Label><Input id={`${id}-courier`} name="courierCode" maxLength={40} defaultValue={rule?.courierCode} readOnly={!!rule} className="max-w-52" /></div>
        <div className="grid gap-1.5"><Label htmlFor={`${id}-service`}>Kode layanan (kosong = semua)</Label><Input id={`${id}-service`} name="serviceCode" maxLength={40} defaultValue={rule?.serviceCode} readOnly={!!rule} className="max-w-52" /></div>
        <div className="grid gap-1.5"><Label htmlFor={`${id}-share`}>Bagian penjual (%)</Label><Input id={`${id}-share`} name="sellerSharePercent" type="number" min={0} max={100} step={0.01} defaultValue={(rule?.sellerShareBps ?? 0) / 100} className="max-w-40 tabular-nums" /></div>
        <div className="grid gap-1.5"><Label htmlFor={`${id}-fixed`}>Bonus tetap penjual (Rp)</Label><Input id={`${id}-fixed`} name="fixedSellerBonusIdr" type="number" min={0} max={100000} step={1} defaultValue={rule?.fixedSellerBonusIdr ?? 0} className="max-w-40 tabular-nums" /></div>
        <div className="grid gap-1.5"><Label htmlFor={`${id}-reason`}>Alasan</Label><Input id={`${id}-reason`} name="reason" minLength={5} maxLength={300} required /></div>
      </PanelBody>
      <PanelFooter><SubmitButton>Simpan draf</SubmitButton></PanelFooter>
    </KeepForm>
  );
}

function CourierForm({ service }: { service?: { id: number; courierCode: string; serviceCode: string; codAllowed: boolean; returnFree: boolean; status: string } }) {
  const id = `cp-${service?.id ?? "baru"}`;
  return (
    <KeepForm action={setCourierPolicyAction} className={keepPanelClass} aria-label="Kebijakan layanan kurir">
      <PanelBody>
        <div className="grid gap-1.5"><Label htmlFor={`${id}-courier`}>Kode kurir</Label><Input id={`${id}-courier`} name="courierCode" required maxLength={40} defaultValue={service?.courierCode} readOnly={!!service} className="max-w-52" /></div>
        <div className="grid gap-1.5"><Label htmlFor={`${id}-service`}>Kode layanan (kosong = semua)</Label><Input id={`${id}-service`} name="serviceCode" maxLength={40} defaultValue={service?.serviceCode} readOnly={!!service} className="max-w-52" /></div>
        <div className="grid gap-1.5"><Label htmlFor={`${id}-status`}>Status</Label><NativeSelect id={`${id}-status`} name="status" defaultValue={service?.status ?? "active"} className="max-w-52"><option value="active">Aktif</option><option value="disabled">Nonaktif</option></NativeSelect></div>
        <label className={checkRowClass}><Checkbox name="codAllowed" defaultChecked={service?.codAllowed} className="mt-0.5" /><span>COD diizinkan</span></label>
        <label className={checkRowClass}><Checkbox name="returnFree" defaultChecked={service?.returnFree} className="mt-0.5" /><span>Retur gratis</span></label>
        <div className="grid gap-1.5"><Label htmlFor={`${id}-reason`}>Alasan</Label><Input id={`${id}-reason`} name="reason" minLength={5} maxLength={300} required /></div>
      </PanelBody>
      <PanelFooter><SubmitButton>Simpan kebijakan</SubmitButton></PanelFooter>
    </KeepForm>
  );
}

async function Couriers({ op, q, state, page }: { op: OperatorScope; q: string; state: (typeof ACCOUNT_STATES)[number] | undefined; page: number }) {
  const [{ services }, health] = await Promise.all([shippingPolicyOverview(op), shippingAccountHealth(op, { q, state, page })]);
  const href = (over: { state?: string | undefined; page?: number }) => {
    const p = new URLSearchParams({ tab: "kurir", ...(q && { q }) });
    const s = "state" in over ? over.state : state;
    if (s) p.set("state", s);
    if (over.page && over.page > 1) p.set("page", String(over.page));
    return `/admin/shipping?${p}#akun`;
  };
  return (
    <>
      <ConsoleSection
        id="layanan"
        title="Layanan kurir"
        description="COD muncul kalau layanan aktif, COD diizinkan dan retur gratis."
        data-testid="courier-policy"
        action={<SidePanel name="layanan-kurir" title="Tambah layanan kurir" description={UNVERIFIED} trigger="Tambah layanan" triggerVariant="outline" triggerSize="sm"><CourierForm /></SidePanel>}
      >
        {services.length === 0 ? (
          <Nothing>Belum ada layanan aktif, jadi COD tidak muncul di checkout.</Nothing>
        ) : (
          <ul className="divide-y text-sm">
            {services.map((s) => {
              const cod = s.status === "active" && s.codAllowed && s.returnFree;
              return (
                <li key={s.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0" data-testid={`service-${s.courierCode}`}>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="font-medium sm:w-40">{s.courierCode}{s.serviceCode ? ` ${s.serviceCode}` : ""}</span>
                    <StatusBadge label={s.status !== "active" ? "Nonaktif" : cod ? "COD tersedia" : "Tanpa COD"} tone={s.status !== "active" ? "warning" : cod ? "success" : "secondary"} />
                    <span className="text-muted-foreground">{s.codAllowed ? "COD diizinkan" : "COD tidak"}, {s.returnFree ? "Retur gratis" : "Retur berbayar"}</span>
                  </div>
                  <SidePanel name={`layanan-${s.id}`} title={`Ubah layanan ${s.courierCode}${s.serviceCode ? ` ${s.serviceCode}` : ""}`} description={UNVERIFIED} trigger={<>Ubah<span className="sr-only"> {s.courierCode} {s.serviceCode}</span></>} triggerVariant="ghost" triggerSize="sm"><CourierForm service={s} /></SidePanel>
                </li>
              );
            })}
          </ul>
        )}
      </ConsoleSection>

      <section aria-labelledby="akun" className="grid gap-4" data-testid="shipping-accounts">
        <h2 id="akun" className="scroll-mt-24 text-base font-semibold">Akun pengiriman toko</h2>
        {!q && health.counts.all > 0 && <p className="-mt-3 text-sm text-muted-foreground" data-testid="courier-attention">{angka(health.counts.attention)} dari {angka(health.counts.all)} toko perlu perhatian</p>}
        <FilterTabs
          label="Filter keadaan akun pengiriman"
          current={state ?? ""}
          items={[{ value: "", label: "Semua", href: href({ state: undefined }), count: health.counts.all }, ...ACCOUNT_STATES.map((s) => ({ value: s as string, label: STATE_LABEL[s], href: href({ state: s }), count: health.counts[s] }))]}
        />
        <ListToolbar action="/admin/shipping" keep={{ tab: "kurir", state }} search={{ value: q, label: "Cari toko", placeholder: "Nama, alamat, atau ID toko" }} />
        {health.stores.length === 0 ? <Nothing>{q || state ? "Tidak ada toko yang cocok." : "Belum ada akun."}</Nothing> : (
          <Table cards stickyHeader aria-label="Akun pengiriman per toko">
            <TableHeader><TableRow><TableHead className="w-[28%]">Toko</TableHead><TableHead>Akun</TableHead></TableRow></TableHeader>
            <TableBody>
              {health.stores.map((s) => (
                <TableRow key={s.storeId} data-testid={`account-store-${s.storeId}`}>
                  <TableCell place="name" className="align-top"><Link href={`/admin/stores/${s.storeId}`} className="font-medium underline-offset-4 hover:underline">{s.storeName}</Link></TableCell>
                  <TableCell place="fact" className="whitespace-normal">
                    {s.state === "unconnected" && <span className="text-muted-foreground">{UNCONNECTED}</span>}
                    <ul className="grid gap-2">
                      {usedAccounts(s).map((a) => (
                        <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={`account-${a.id}`}>
                          <span>{KIND_LABEL[a.kind] ?? a.kind}</span>
                          <AccountBadge account={a} />
                          <AccountReads account={a} />
                        </li>
                      ))}
                    </ul>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager page={health.page} pages={health.pages} total={health.total} noun="toko" href={(to) => href({ page: to })} />
      </section>
    </>
  );
}

const REQUEST_STATE = { queued: "Antre", unknown: "Memastikan hasil", key_pending: "Menunggu kunci", restricted: "Perlu dicek orang" } as const;
const REQUEST_CODE: Record<string, string> = {
  paused: "Saklar tertutup", blocked: "Mengantar menolak Bukalaris", store_inactive: "Toko tidak aktif", busy: "Mengantar sibuk", unknown: "Jawaban tidak jelas", key_pending: "Kunci belum ada",
  restricted: "Akun dibatasi Mengantar", owner_changed: "Pemilik toko berubah", account_conflict: "Akun sudah dipakai toko lain", account_mismatch: "Akun tidak cocok", account_not_empty: "Akun sudah berisi pesanan", check_failed: "Kunci gagal dicek",
};

/** T-241 (ADR-0018 decision 10): may stores ask Bukalaris to open their Mengantar account, and which requests still wait. */
async function AccountRequests({ op }: { op: OperatorScope }) {
  const s = await mengantarAccountRequestsSetting(op);
  const request = s.request?.stale ? null : s.request;
  return (
    <ConsoleSection
      id="akun-toko"
      title="Buatkan akun Mengantar untuk toko"
      data-testid="account-requests"
      action={<StatusBadge label={s.blockedAt ? "Dihentikan Mengantar" : s.open ? "Terbuka" : "Tertutup"} tone={s.blockedAt ? "destructive" : s.open ? "success" : "secondary"} data-testid="account-requests-state" />}
    >
      <div className="grid gap-5 text-sm">
        <p className="text-muted-foreground">Pemilik toko bisa minta dibuatkan akun di Akun & rekening. Menempel kunci sendiri selalu bisa, apa pun isi saklar ini.</p>
        {s.blockedAt && (
          <div role="note" className="grid justify-items-start gap-3 rounded-lg bg-warning-soft px-4 py-3">
            <p>Mengantar menolak Bukalaris sejak {tanggal(s.blockedAt)}. Semua permintaan menunggu. Bereskan dulu dengan Mengantar, baru lanjutkan.</p>
            <AskButton action={stopAccountRequestsAction.bind(null, "resume", s.revision)} label="Lanjutkan" title="Lanjutkan permintaan?" message="Permintaan yang menunggu dikirim lagi kalau saklarnya terbuka." ask={{ name: "reason", label: "Alasan", placeholder: "Contoh: izin sudah dipulihkan", minLength: 5, maxLength: 300 }} />
          </div>
        )}
        {s.open ? (
          <div><AskButton action={stopAccountRequestsAction.bind(null, "close", s.revision)} label="Tutup" title="Tutup pembuatan akun?" message="Toko tidak bisa minta akun baru dan permintaan yang berjalan ditunda. Toko yang sudah terhubung tidak terpengaruh. Membuka lagi butuh orang kedua." ask={{ name: "reason", label: "Alasan", placeholder: "Contoh: gangguan di Mengantar", minLength: 5, maxLength: 300 }} danger /></div>
        ) : (
          <div className="grid justify-items-start gap-3">
            <div className="grid gap-1">
              <h3 className="font-medium">Sebelum dibuka</h3>
              <ul className="grid list-disc gap-1 pl-5 text-muted-foreground">
                <li>Bukalaris punya akun mitra sendiri dengan kunci baru, dan kunci lama sudah mati.</li>
                <li>Perjanjian tertulis dengan Mengantar sudah ada.</li>
                <li>Teks persetujuan penjual sudah ditinjau penasihat.</li>
                <li>Uji sandbox lolos.</li>
              </ul>
            </div>
            {!s.mayAsk ? (
              <p className="text-muted-foreground">Butuh izin {capabilityLabel("providers.manage")}.</p>
            ) : (
              <ApprovalStep
                request={request}
                facts={request ? [["Alasan", request.reason]] : []}
                run={runAccountRequestsAction}
                runLabel="Buka pembuatan akun"
                confirm={{ title: "Buka pembuatan akun?", message: "Pemilik toko langsung bisa minta dibuatkan akun Mengantar. Permintaan yang menunggu dilanjutkan." }}
                ask={
                  <SidePanel name="buka-akun-toko" title="Ajukan pembukaan" description="Dibuka setelah orang kedua setuju." trigger="Ajukan pembukaan" triggerSize="sm">
                    <KeepForm action={requestAccountRequestsAction} className={keepPanelClass} aria-label="Ajukan pembukaan pembuatan akun Mengantar">
                      <PanelBody>
                        <input type="hidden" name="revision" value={s.revision} />
                        <div className="grid gap-1.5"><Label htmlFor="accountRequestsReason">Alasan</Label><Input id="accountRequestsReason" name="reason" required minLength={5} maxLength={300} placeholder="Contoh: semua syarat terpenuhi" /></div>
                      </PanelBody>
                      <PanelFooter><SubmitButton pendingText="Mengajukan…">Ajukan pembukaan</SubmitButton></PanelFooter>
                    </KeepForm>
                  </SidePanel>
                }
              />
            )}
          </div>
        )}
        <div className="grid gap-2">
          <h3 className="font-medium">Permintaan yang belum selesai{s.waitingTotal > 0 && ` (${angka(s.waitingTotal)})`}</h3>
          {s.waiting.length === 0 ? <p className="text-muted-foreground">Tidak ada.</p> : (
            <ul className="divide-y" data-testid="account-requests-waiting">
              {s.waiting.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                  <span className="grid min-w-0 gap-0.5">
                    <Link href={`/admin/stores/${r.storeId}`} className={inlineLinkClass}>{r.storeName}</Link>
                    <span className="text-muted-foreground">{tanggal(r.createdAt)}{r.environment === "sandbox" && ", sandbox"}{r.resultCode && `. ${REQUEST_CODE[r.resultCode] ?? "Belum terhubung"}`}</span>
                  </span>
                  <StatusBadge label={REQUEST_STATE[r.state as keyof typeof REQUEST_STATE]} tone={r.state === "restricted" ? "warning" : "secondary"} />
                </li>
              ))}
            </ul>
          )}
          {s.waitingTotal > s.waiting.length && <p className="text-muted-foreground">Menampilkan {angka(s.waiting.length)} yang paling lama menunggu.</p>}
        </div>
      </div>
    </ConsoleSection>
  );
}

async function ProviderAccess({ op }: { op: OperatorScope }) {
  const [health, live, { mayAsk, request: found }] = await Promise.all([shippingAccountHealth(op), mengantarLiveSetting(op), mengantarProductionRequest(op)]);
  const request = found?.stale ? null : found;
  return (
    <>
      <ConsoleSection id="gerbang" title="Panggilan ke penyedia" data-testid="provider-gate" action={<StatusBadge label={health.rotationRecorded ? "Terbuka" : "Terkunci"} tone={health.rotationRecorded ? "success" : "secondary"} />}>
        <p className="text-sm text-muted-foreground" data-testid="gate-state">
          {health.rotationRecorded ? "Terbuka: penggantian kunci mitra sudah tercatat." : "Terkunci sampai penggantian kunci mitra dicatat di server oleh tim teknis."} Hanya untuk akun Bukalaris Kirim yang lama; toko dengan akun Mengantar sendiri tidak terpengaruh.
        </p>
      </ConsoleSection>
      <ConsoleSection
        id="produksi"
        title="Panggilan produksi pada akun Mengantar milik penjual"
        action={<StatusBadge label={live.productionEnabled ? "Terbuka" : "Tertutup"} tone={live.productionEnabled ? "success" : "secondary"} data-testid="production-state" />}
        data-testid="mengantar-production"
      >
        <ol className="grid gap-6 text-sm">
          <li className="grid justify-items-start gap-2">
            <h3 className="font-medium">1. Uji sandbox</h3>
            <p className="text-muted-foreground" data-testid="sandbox-pass">
              {live.sandboxPassedAt ? <>Tercatat {tanggal(live.sandboxPassedAt)}: <span className="break-words">{live.sandboxPassNote}</span></> : "Belum ada uji sandbox yang tercatat."}
            </p>
            <SidePanel name="uji-sandbox" title="Catat uji sandbox" description="Catatan baru menggugurkan persetujuan yang belum dijalankan." trigger={live.sandboxPassedAt ? "Catat uji baru" : "Catat uji sandbox"} triggerVariant={live.sandboxPassedAt ? "outline" : "default"} triggerSize="sm">
              <KeepForm action={recordSandboxPassAction} className={keepPanelClass} aria-label="Catat uji sandbox Mengantar">
                <PanelBody>
                  <input type="hidden" name="revision" value={live.revision} />
                  <div className="grid gap-1.5"><Label htmlFor="sandboxNote">Bukti uji sandbox</Label><Input id="sandboxNote" name="note" required minLength={10} maxLength={500} placeholder="Tanggal, hasil, letak catatan uji" /></div>
                </PanelBody>
                <PanelFooter><SubmitButton pendingText="Mencatat…">Catat uji sandbox</SubmitButton></PanelFooter>
              </KeepForm>
            </SidePanel>
          </li>
          <li className="grid justify-items-start gap-2">
            <h3 className="font-medium">2. Buka panggilan produksi</h3>
            {live.productionEnabled ? (
              <AskButton action={closeProductionAction.bind(null, live.revision)} label="Tutup panggilan produksi" title="Tutup panggilan produksi?" message="Pembeli tidak bisa memesan barang fisik dan penjual tidak bisa booking, di semua toko dengan kunci produksi, sampai dibuka lagi. Membuka lagi butuh persetujuan orang kedua. Kabari penjual lewat Pengumuman." ask={{ name: "reason", label: "Alasan", placeholder: "Contoh: gangguan di penyedia", minLength: 5, maxLength: 300 }} danger />
            ) : !live.sandboxPassedAt ? (
              <p className="text-muted-foreground">Catat uji sandbox dulu.</p>
            ) : !mayAsk ? (
              <p className="text-muted-foreground">Butuh izin {capabilityLabel("providers.manage")}.</p>
            ) : (
              <ApprovalStep
                request={request}
                facts={request ? [["Alasan", request.reason]] : []}
                run={runProductionAction}
                runLabel="Buka panggilan produksi"
                confirm={{ title: "Buka panggilan produksi?", message: "Toko dengan kunci produksi langsung memakai Mengantar yang sebenarnya." }}
                ask={
                  <SidePanel name="buka-produksi" title="Ajukan pembukaan" description="Dibuka setelah orang kedua setuju." trigger="Ajukan pembukaan" triggerSize="sm">
                    <KeepForm action={requestProductionAction} className={keepPanelClass} aria-label="Ajukan pembukaan panggilan produksi Mengantar">
                      <PanelBody>
                        <input type="hidden" name="revision" value={live.revision} />
                        <div className="grid gap-1.5"><Label htmlFor="switchReason">Alasan</Label><Input id="switchReason" name="reason" required minLength={5} maxLength={300} placeholder="Contoh: uji sandbox lolos, pilot dimulai" /></div>
                      </PanelBody>
                      <PanelFooter><SubmitButton pendingText="Mengajukan…">Ajukan pembukaan</SubmitButton></PanelFooter>
                    </KeepForm>
                  </SidePanel>
                }
              />
            )}
          </li>
        </ol>
      </ConsoleSection>
      {await AccountRequests({ op })}
    </>
  );
}

export default async function AdminShippingPage({ searchParams }: PageProps<"/admin/shipping">) {
  const g = await consoleGate("/admin/shipping");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { error, saved, tab: rawTab, panel, q: rawQ, state: rawState, page } = await searchParams;
  const tab = TABS.find(([t]) => t === rawTab)?.[0] ?? tabOfPanel(panel);
  const q = typeof rawQ === "string" ? rawQ.trim().slice(0, 100) : "";
  if ((await allowed(shippingPolicyOverview(g.op))) === undefined) return <AccessDenied capability="shipping.manage" />;
  return (
    <section className="grid gap-6">
      <PageHeader title="Kurir dan ongkir" description={tab === "tarif" && <span data-testid="platform-held-only">Untuk pengiriman lewat akun Bukalaris, bukan akun Mengantar milik toko.</span>} />
      <Notice error={error} saved={saved} savedText={typeof saved === "string" ? SAVED[saved] : undefined} />
      <FilterTabs label="Bagian ongkir" current={tab} items={TABS.map(([value, label]) => ({ value, label, href: value === "kurir" ? "/admin/shipping" : `/admin/shipping?tab=${value}` }))} />
      <Streamed shape={tab === "kurir" ? "list" : "form"}>
        {tab === "tarif" ? Rates({ op: g.op }) : tab === "kurir" ? Couriers({ op: g.op, q, state: ACCOUNT_STATES.find((s) => s === rawState), page: parsePage(page) }) : ProviderAccess({ op: g.op })}
      </Streamed>
    </section>
  );
}
