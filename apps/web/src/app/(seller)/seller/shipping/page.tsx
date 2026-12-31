import { ConsoleSection, SettingRow } from "@/components/console-section";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Streamed } from "@/components/route-loading";
import { SaveBar } from "@/components/save-bar";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { can, DomainError, getPickupArea, PROVINCES, searchPickupAreas, sellerShippingAccounts, sellerShippingRules, shippingReadiness, shipsOnPlatformAccount, SUGGESTED_COD_BLOCKED, type Area, type ReadinessGap, type SellerScope } from "@bukalaris/db";
import Link from "next/link";
import { Disclosure } from "@/components/disclosure";
import { saveShippingRulesAction, setPickupAddressAction } from "./actions";
import { CodFollows } from "./cod-follows";

export const metadata = { title: "Pengiriman — Bukalaris" };

/** T-105: what still stops a store on its own courier account from shipping (ADR-0013 decision 12). */
const gapText: Partial<Record<ReadinessGap, { text: string; href: string }>> = {
  key: { text: "Kunci Akun Mengantar belum terhubung", href: "/seller/payments#mengantar" },
  check: { text: "Pengecekan kunci terakhir gagal", href: "/seller/payments#mengantar" },
  dedicated: { text: "Akun Mengantar belum dikonfirmasi khusus untuk toko ini", href: "/seller/shipping/account" },
  pickup_area: { text: "Area jemput belum dipilih", href: "#pickup" },
  pickup_registered: { text: "Alamat jemput belum terdaftar di Akun Mengantar", href: "#pickup" },
};

export default async function SellerShippingPage({ searchParams }: PageProps<"/seller/shipping">) {
  const { error, saved, q, area } = await searchParams;
  const scope = await sellerScope();
  const manage = can(scope, "shipping.manage");
  const rules = await sellerShippingRules(scope);
  const own = rules.ownAccount;
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title="Pengiriman"
        description={manage ? undefined : "Hanya pemilik toko yang bisa mengubah pengiriman."}
        action={
          manage && own && (
            <Link href="/seller/shipping/account" className={buttonVariants({ variant: "outline" })} data-testid="own-account-sync-link">
              Akun Mengantar
            </Link>
          )
        }
      />
      <Notice error={error} saved={saved} />

      <Streamed shape="form">{setup(scope, rules, typeof q === "string" ? q : "", typeof area === "string" ? area : "")}</Streamed>
    </section>
  );
}

async function setup(scope: SellerScope, rules: Awaited<ReturnType<typeof sellerShippingRules>>, keyword: string, areaId: string) {
  const manage = can(scope, "shipping.manage");
  const own = rules.ownAccount;
  const [current, shipping] = await Promise.all([getPickupArea(scope), sellerShippingAccounts(scope)]);
  const ready = own ? await shippingReadiness(scope) : null;
  // T-164: a new store ships on its own account only. Until one is connected nothing below can be set: areas and pickup addresses are that account's.
  const unconnected = !own && !(await shipsOnPlatformAccount(scope));
  const activeCouriers = rules.couriers.filter((c) => c.enabled);
  const codCouriers = rules.settings.codEnabled ? activeCouriers.filter((c) => c.codEnabled).length : 0;
  const couriers = [...activeCouriers, ...rules.couriers.filter((c) => !c.enabled)];
  const blocked = rules.settings.codBlockedProvinces;
  const pickupDone = Boolean(current?.addressText) && (!own || !ready?.missing.includes("pickup_registered"));
  let results: Area[] = [];
  let searchError: string | undefined;
  if (manage && keyword && !unconnected) {
    try {
      results = await searchPickupAreas(scope, keyword);
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      searchError = err.message;
    }
  }
  // "Pilih" only shows the area here; it is stored together with its address, so the checkout never waits for the second half (SET-1).
  const chosen = results.find((a) => a.id === areaId);
  const moved = chosen && chosen.id !== current?.areaId;
  const area = chosen ?? current;
  const search = `/seller/shipping?q=${encodeURIComponent(keyword)}`;
  const pickupForms = manage && !unconnected && (
    <div className="grid min-w-0 gap-4">
      <form method="get" action="/seller/shipping" className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div className="grid gap-2">
          <Label htmlFor="q">Cari area (kelurahan, kecamatan, kota atau kode pos)</Label>
          <Input id="q" name="q" defaultValue={keyword} minLength={3} required placeholder="mis. Braga" aria-describedby={searchError ? "q-error" : undefined} aria-invalid={searchError ? true : undefined} />
        </div>
        <Button type="submit" variant="outline" className="max-sm:h-11">Cari</Button>
      </form>
      {searchError && <p id="q-error" role="alert" className="text-sm text-destructive">{searchError}</p>}
      {keyword && !searchError && !chosen && (
        <ul aria-label="Hasil pencarian area" className="divide-y text-sm">
          {results.length === 0 && <li className="py-3 text-muted-foreground">Area tidak ditemukan untuk “{keyword}”. Coba nama kecamatan atau kode pos.</li>}
          {results.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span className="min-w-0 break-words">{a.label}</span>
              <Link href={`${search}&area=${encodeURIComponent(a.id)}#alamat-jemput`} className={buttonVariants({ size: "sm", className: "max-sm:h-11" })} aria-label={`Pilih ${a.label}`}>Pilih</Link>
            </li>
          ))}
        </ul>
      )}
      {/* Keyed on the save, so the contact does not stay in the form. */}
      <KeepForm key={current?.updatedAt.getTime()} id="alamat-jemput" action={setPickupAddressAction} className="mt-2 grid scroll-mt-24 gap-3" aria-label="Alamat jemput">
        {chosen && (
          <div role="note" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm" data-testid="pickup-chosen">
            <input type="hidden" name="areaId" value={chosen.id} />
            <input type="hidden" name="areaLabel" value={chosen.label} />
            <span className="min-w-0 break-words"><span className="block font-medium">{chosen.label}</span>{moved && <span className="text-muted-foreground">Belum disimpan. Isi alamatnya, lalu simpan.</span>}</span>
            <Link href={`${search}#pickup`} className="inline-flex min-h-6 items-center underline underline-offset-4 max-sm:min-h-11">Ganti area</Link>
          </div>
        )}
        <div className="grid gap-2">
          <Label htmlFor="addressText">Alamat jemput lengkap</Label>
          <Textarea
            key={moved ? chosen.id : ""} // the address of the old area must not go along
            id="addressText"
            name="addressText"
            rows={3}
            minLength={10}
            maxLength={500}
            required
            disabled={!area}
            defaultValue={moved ? "" : current?.addressText ?? ""}
            placeholder={area ? "Nama jalan, nomor, patokan" : "Pilih area terlebih dahulu"}
            aria-describedby="address-help"
          />
          <p id="address-help" className="text-xs text-muted-foreground">
            Minimal 10 karakter.
          </p>
        </div>
        {own && (
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="contactName">Nama penanggung jawab</Label>
              <Input id="contactName" name="contactName" required minLength={2} maxLength={120} autoComplete="name" disabled={!area} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="contactPhone">Nomor HP penanggung jawab</Label>
              <Input id="contactPhone" name="contactPhone" type="tel" inputMode="tel" required pattern="\+?[0-9]{10,15}" autoComplete="tel" disabled={!area} aria-describedby="contact-help" />
              <p id="contact-help" className="text-xs text-muted-foreground">10–15 angka. Hanya dikirim ke Mengantar, tidak disimpan di sini.</p>
            </div>
          </div>
        )}
        <SubmitButton disabled={!area} className="justify-self-start">{own ? "Simpan dan daftarkan alamat" : "Simpan alamat"}</SubmitButton>
      </KeepForm>
    </div>
  );

  return (
    <>
      <ConsoleSection
        id="account"
        title={
          <>
            {/* Couriers and COD have no part of their own yet: a link to them (the search, a bookmark) lands on what comes first. */}
            {!own && <><span id="couriers" className="scroll-mt-24" /><span id="cod" className="scroll-mt-24" /></>}
            {own || unconnected ? "Akun Mengantar" : "Akun Bukalaris Kirim"}
          </>
        }
        split
        data-testid="shipping-account"
        action={
          own ? (
            <StatusBadge label={!ready?.ready ? "Belum siap" : activeCouriers.length ? "Siap kirim" : "Belum ada kurir"} tone={ready?.ready && activeCouriers.length ? "success" : "warning"} data-testid="shipping-ready" />
          ) : unconnected ? (
            <StatusBadge label="Belum siap" tone="warning" data-testid="shipping-ready" />
          ) : (
            <StatusBadge
              label={!shipping.selected ? "Dipulihkan" : shipping.selected.kind === "partner_managed" ? "Aktif" : "Sementara"}
              tone={!shipping.selected ? "warning" : shipping.selected.kind === "partner_managed" ? "success" : "secondary"}
            />
          )
        }
      >
        {own ? (
          <div className="grid gap-3 text-sm">
            <p className="font-medium" data-testid="shipping-account-kind">Pesanan dikirim dengan Akun Mengantar milikmu</p>
            {ready && !ready.ready && (
              <ul className="list-disc space-y-1 pl-5" data-testid="shipping-gaps">
                {ready.missing.map((g) => <li key={g}>{gapText[g] ? <Link href={gapText[g].href} className="inline-flex items-center underline underline-offset-4 max-sm:min-h-11">{gapText[g].text}</Link> : g}</li>)}
              </ul>
            )}
            <p className="text-xs text-muted-foreground" data-testid="shipping-money-notice">
              Ongkir, saldo, dan uang COD diurus langsung dengan Mengantar, bukan lewat Bukalaris.
            </p>
            <div data-testid="own-account-key">
              <SettingRow title="Kunci akun" note={ready?.missing.includes("key") ? "Belum terhubung" : ready?.missing.includes("check") ? "Pengecekan terakhir gagal" : "Terhubung"}>
                {manage && <Link href="/seller/payments#mengantar" className={buttonVariants({ variant: "outline" })}>Atur kunci</Link>}
              </SettingRow>
            </div>
          </div>
        ) : unconnected ? (
          <div className="grid justify-items-start gap-3 text-sm">
            <p className="font-medium" data-testid="shipping-account-kind">Akun Mengantar belum terhubung</p>
            {manage && <Link href="/seller/payments#mengantar" className={buttonVariants()}>Hubungkan Akun Mengantar</Link>}
          </div>
        ) : (
          <div className="grid gap-2 text-sm">
            {shipping.selected ? (
              <>
                <p className="font-medium" data-testid="shipping-account-kind">{shipping.selected.kind === "partner_managed" ? "Akun khusus tokomu" : "Akun induk Bukalaris Kirim (sementara)"}</p>
                {shipping.selected.kind !== "partner_managed" && <p className="text-muted-foreground">Akun khusus tokomu sedang disiapkan; pesanan tetap dikirim.</p>}
              </>
            ) : (
              <p role="note" data-testid="shipping-account-waiting">Akun sedang dipulihkan Bukalaris; pesanan baru menunggu sampai siap.</p>
            )}
            <p className="text-xs text-muted-foreground">COD ditawarkan hanya untuk layanan: {shipping.services.filter((s) => s.codAllowed && s.returnFree).map((s) => s.courierCode).join(", ") || "belum ada"}.</p>
            {manage && (
              <p className="text-muted-foreground" data-testid="own-account-link">
                Punya Akun Mengantar sendiri? Hubungkan di <Link href="/seller/payments" className="inline-flex items-center font-medium text-foreground underline underline-offset-4 max-sm:min-h-11">Akun & rekening</Link>.
              </p>
            )}
          </div>
        )}
      </ConsoleSection>

      <ConsoleSection
        id="pickup"
        title="Alamat jemput"
        split
        action={<StatusBadge label={pickupDone ? "Diatur" : current ? "Belum lengkap" : "Belum diatur"} tone={pickupDone ? "success" : "warning"} />}
        data-testid="pickup-area"
      >
        {current ? (
          <div className="grid gap-0.5 text-sm">
            <p className="font-medium break-words">{current.areaLabel}</p>
            <p className="break-words text-muted-foreground">{current.addressText || "Alamat lengkap belum diisi."}</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground" role="note">{unconnected ? "Diisi setelah Akun Mengantar terhubung." : "Pembeli belum bisa melihat ongkir sampai area dipilih."}</p>
        )}
        {pickupForms && (pickupDone ? <Disclosure title="Ubah alamat jemput" open={Boolean(keyword || searchError)}>{pickupForms}</Disclosure> : pickupForms)}
      </ConsoleSection>

      {own && (
        <ConsoleSection id="couriers" title="Kurir dan COD" split data-testid="courier-rules">
          <form action={saveShippingRulesAction} className="flex min-w-0 flex-col gap-4" aria-label="Kurir dan COD">
            <CsrfField />
            <input type="hidden" name="revision" value={rules.settings.revision} />
            <fieldset className="min-w-0" disabled={!manage}>
              <legend className="sr-only">Kurir yang ditawarkan</legend>
              <Disclosure
                open={activeCouriers.length === 0}
                title="Kurir"
                meta={activeCouriers.length > 0 ? `${activeCouriers.length} kurir nyala, ${codCouriers > 0 ? `COD di ${codCouriers}` : "tanpa COD"}` : "belum ada yang nyala"}
              >
                <CodFollows>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-full">Kurir</TableHead>
                        <TableHead>Aktif</TableHead>
                        <TableHead>COD</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {couriers.map((c) => (
                        <TableRow key={c.courierCode} data-testid={`courier-${c.courierCode}`}>
                          <TableCell className="whitespace-normal">
                            <span className="font-medium">{c.label}</span>
                            {c.codRefusedAt && <input type="hidden" name={`refused:${c.courierCode}`} value="1" />}
                            {c.codRefusedAt && (
                              <span className="block text-xs text-destructive" data-testid={`courier-${c.courierCode}-refused`}>
                                COD ditolak Mengantar; nyalakan lagi hanya kalau sudah dibuka.
                              </span>
                            )}
                          </TableCell>
                          <TableCell><label className="flex min-h-11 items-center sm:min-h-6"><Switch name={`enabled:${c.courierCode}`} defaultChecked={c.enabled} aria-label={`Aktifkan ${c.label}`} /></label></TableCell>
                          <TableCell><label className="flex min-h-11 items-center sm:min-h-6"><Switch name={`cod:${c.courierCode}`} defaultChecked={c.enabled && c.codEnabled} aria-label={`COD ${c.label}`} /></label></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CodFollows>
              </Disclosure>
            </fieldset>
            <fieldset id="cod" className="grid min-w-0 scroll-mt-24 gap-4" disabled={!manage} data-testid="cod-settings">
              <legend className="sr-only">COD toko</legend>
              <label className="flex min-h-11 items-start gap-2.5 py-2 text-sm sm:min-h-6 sm:py-0">
                <Switch name="codEnabled" defaultChecked={rules.settings.codEnabled} className="mt-0.5" />
                <span>Terima COD (bayar di tempat)</span>
              </label>
              <div className="grid gap-2 sm:max-w-xs">
                <Label htmlFor="codFeeBearer">Biaya COD ditanggung</Label>
                <NativeSelect key={rules.settings.codFeeBearer} id="codFeeBearer" name="codFeeBearer" defaultValue={rules.settings.codFeeBearer} aria-describedby="bearer-help">
                  <option value="buyer">Pembeli</option>
                  <option value="seller">Toko</option>
                </NativeSelect>
                <p id="bearer-help" className="text-xs text-muted-foreground" data-testid="bearer-help">
                  Pembeli: biaya COD masuk tagihan. Toko: kamu tanggung di Akun Mengantar.
                </p>
              </div>
              <Disclosure
                title={<span id="cod-provinces">Provinsi tanpa COD</span>}
                meta={blocked.length > 0 ? `${blocked.length} provinsi` : "tidak ada"}
              >
                <fieldset className="grid min-w-0 gap-3" aria-labelledby="cod-provinces">
                  <p className="text-xs text-muted-foreground">
                    COD juga ditolak kalau provinsi tujuan tidak bisa dipastikan.
                  </p>
                  <div className="grid gap-x-4 sm:grid-cols-2">
                    {PROVINCES.map(([code, name]) => (
                      <label key={code} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-8">
                        <Checkbox name="blocked" value={code} defaultChecked={blocked.includes(code)} />
                        <span className="min-w-0 break-words">
                          {name}
                          {SUGGESTED_COD_BLOCKED.includes(code) && <span className="text-xs text-muted-foreground"> (disarankan)</span>}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </Disclosure>
            </fieldset>
            {can(scope, "promotions.manage") && <Link href="/seller/promotions/hub#ongkir" className="inline-flex min-h-6 w-fit items-center text-sm underline underline-offset-4 max-sm:min-h-11">Gratis ongkir otomatis</Link>}
            {manage && <SaveBar />}
          </form>
        </ConsoleSection>
      )}
    </>
  );
}
