import { ConsoleSection, SettingRow } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Streamed } from "@/components/route-loading";
import { SaveBar } from "@/components/save-bar";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { billingStateLabel, billingStateTone } from "@/lib/billing";
import { sellerScope } from "@/lib/context";
import { storefrontUrl } from "@/lib/storefront";
import { tanggalIso } from "@/lib/format";
import type { Tone } from "@/lib/status";
import { can, getPickupArea, getStoreSettings, jakartaDate, listMembers, PAUSE_MAX_DAYS, PAUSE_MESSAGE_MAX, reopensOn, sellerBankTransfer, sellerDomains, sellerProviderAccounts, sellerShippingRules, sellerTermsStatus, shippingReadiness, shipsOnPlatformAccount, type SellerScope } from "@bukalaris/db";
import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { pauseStoreAction, reopenStoreAction, updateSettingsAction } from "./actions";

export const metadata = { title: "Pengaturan toko — Bukalaris" };

const FIELD = "w-full sm:w-80";

const SAVED_TEXT: Record<string, string> = { tutup: "Toko ditutup sementara. Pembeli melihat tanggalnya di toko.", buka: "Toko dibuka lagi." };

const OTHERS = [
  { href: "/seller/shipping", label: "Pengiriman" },
  { href: "/seller/payments", label: "Akun & rekening", cap: "integrations.manage" as const },
  { href: "/seller/settings/domains", label: "Domain", cap: "domains.manage" as const },
  { href: "/seller/members", label: "Anggota" },
  { href: "/seller/theme", label: "Tema" },
  { href: "/seller/billing", label: "Langganan" },
  { href: "/seller/privacy", label: "Data pembeli", cap: "privacy.manage" as const },
];

export default async function SettingsPage({ searchParams }: PageProps<"/seller/settings">) {
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const owner = scope.role === "owner";
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader title="Pengaturan toko" description={owner ? undefined : "Hanya pemilik toko yang bisa mengubah pengaturan."} />
      <Notice error={error} saved={saved} savedText={typeof saved === "string" ? SAVED_TEXT[saved] : undefined} />
      <Streamed shape="form">{profile(scope, owner)}</Streamed>
    </section>
  );
}

async function profile(scope: SellerScope, owner: boolean) {
  const [{ closedUntil, closedMessage, ...s }, terms, shippingData, providerData, domainData, members] = await Promise.all([
    getStoreSettings(scope),
    sellerTermsStatus(scope),
    can(scope, "shipping.read") ? Promise.all([sellerShippingRules(scope), getPickupArea(scope), shipsOnPlatformAccount(scope)]) : Promise.resolve(null),
    can(scope, "integrations.manage") ? Promise.all([sellerProviderAccounts(scope), sellerBankTransfer(scope)]) : Promise.resolve(null),
    can(scope, "domains.manage") ? sellerDomains(scope) : Promise.resolve(null),
    listMembers(scope),
  ]);
  const shippingReady = shippingData?.[0].ownAccount ? await shippingReadiness(scope) : null;
  const address = await storefrontUrl(s.slug);
  const day = (ahead: number) => jakartaDate(new Date(Date.now() + ahead * 86_400_000));
  const statusOf = new Map<string, { label: string; tone: Tone }>();
  if (shippingData) {
    const [rules, pickup, onPlatform] = shippingData;
    const activeCouriers = rules.couriers.filter((c) => c.enabled).length;
    statusOf.set(
      "/seller/shipping",
      rules.ownAccount
        ? !shippingReady?.ready
          ? { label: "Belum siap", tone: "warning" }
          : activeCouriers > 0
            ? { label: "Siap kirim", tone: "success" }
            : { label: "Belum ada kurir", tone: "warning" }
        : !onPlatform
          ? { label: "Belum siap", tone: "warning" }
          : pickup?.addressText
            ? { label: "Diatur", tone: "success" }
            : { label: "Belum lengkap", tone: "warning" },
    );
  }
  if (providerData) {
    const [providers] = providerData;
    statusOf.set("/seller/payments", providers.readiness.canOpen ? { label: "Siap", tone: "success" } : { label: "Belum siap", tone: "warning" });
  }
  if (domainData) {
    const activeCount = domainData.domains.filter((d) => d.state === "active").length;
    statusOf.set(
      "/seller/settings/domains",
      domainData.domains.some((d) => d.state === "lost")
        ? { label: "Terputus", tone: "destructive" }
        : activeCount > 0
          ? { label: `${activeCount} aktif`, tone: "success" }
          : domainData.domains.some((d) => d.state === "waiting")
            ? { label: "Menunggu DNS", tone: "warning" }
            : { label: "Alamat Bukalaris", tone: "secondary" },
    );
  }
  statusOf.set("/seller/members", { label: `${members.length} anggota`, tone: "secondary" });
  statusOf.set("/seller/billing", { label: billingStateLabel[scope.billing.state], tone: billingStateTone[scope.billing.state] });
  return (
    <>
      <ConsoleSection id="others" title="Pengaturan lain">
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {OTHERS.filter((o) => !o.cap || can(scope, o.cap)).map((o) => {
            const badge = statusOf.get(o.href);
            return (
              <li key={o.href}>
                <Link href={o.href} className="-mx-3 flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-canvas sm:min-h-10">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{o.label}</span>
                  {badge && <StatusBadge label={badge.label} tone={badge.tone} className="shrink-0" />}
                  <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      </ConsoleSection>
      <KeepForm key={JSON.stringify(s)} action={updateSettingsAction} aria-label="Pengaturan toko" className="flex min-w-0 flex-col gap-6">
        <input type="hidden" name="shown" value={JSON.stringify({ name: s.name, description: s.description, whatsapp: s.whatsapp ?? "", publicAddress: s.publicAddress ?? "", publicCity: s.publicCity ?? "", publicEmail: s.publicEmail ?? "", instagram: s.instagram ?? "", tiktok: s.tiktok ?? "" })} />
        <ConsoleSection id="profile" title="Profil toko">
          <fieldset disabled={!owner} aria-label="Profil toko" className="min-w-0 divide-y max-sm:[&>div>div:last-child]:w-full">
            <SettingRow
              title="Alamat toko"
              note={<>Tim Bukalaris bisa menggantinya sebelum pesanan pertama, termasuk pesanan cobamu. Setelah itu alamat ini tetap, tapi kamu bisa pakai {can(scope, "domains.manage") ? <Link href="/seller/settings/domains" className="underline underline-offset-4">domain sendiri</Link> : "domain sendiri"}.</>}
            >
              <a href={address} aria-label={address} className="min-w-0 truncate text-sm underline underline-offset-4">{address.replace(/^https?:\/\//, "")}</a>
              <CopyButton value={address} label="alamat toko" daily />
            </SettingRow>
            <SettingRow title="Nama toko" htmlFor="name">
              <Input id="name" name="name" required maxLength={200} defaultValue={s.name} className={FIELD} />
            </SettingRow>
            <SettingRow title="Deskripsi singkat" htmlFor="description">
              <Textarea id="description" name="description" rows={3} maxLength={2000} defaultValue={s.description} className={FIELD} />
            </SettingRow>
            <SettingRow title="Nomor WhatsApp (opsional)" note={<span id="whatsapp-help">Dipakai pembeli untuk bertanya. Kosongkan hanya jika Email di Kontak publik diisi.</span>} htmlFor="whatsapp">
              <Input id="whatsapp" name="whatsapp" type="tel" inputMode="tel" placeholder="0812xxxxxxxx" defaultValue={s.whatsapp ?? ""} aria-describedby="whatsapp-help" className={FIELD} />
            </SettingRow>
          </fieldset>
        </ConsoleSection>
        <ConsoleSection id="contact" title="Kontak publik" description="Tampil di bagian bawah toko. Alamat dan email juga tercetak di struk pesanan dan invoice langganan.">
          <fieldset disabled={!owner} aria-label="Kontak publik" className="min-w-0 divide-y max-sm:[&>div>div:last-child]:w-full">
            <SettingRow title="Alamat" htmlFor="publicAddress">
              <Textarea id="publicAddress" name="publicAddress" rows={2} maxLength={300} defaultValue={s.publicAddress ?? ""} className={FIELD} />
            </SettingRow>
            <SettingRow title="Kota" htmlFor="publicCity">
              <Input id="publicCity" name="publicCity" maxLength={100} defaultValue={s.publicCity ?? ""} className={FIELD} />
            </SettingRow>
            <SettingRow title="Email" htmlFor="publicEmail">
              <Input id="publicEmail" name="publicEmail" type="email" maxLength={254} autoComplete="off" defaultValue={s.publicEmail ?? ""} className={FIELD} />
            </SettingRow>
            <SettingRow title="Instagram" htmlFor="instagram">
              <Input id="instagram" name="instagram" maxLength={200} placeholder="@namatoko" autoCapitalize="none" spellCheck={false} defaultValue={s.instagram ? `@${s.instagram}` : ""} className={FIELD} />
            </SettingRow>
            <SettingRow title="TikTok" htmlFor="tiktok">
              <Input id="tiktok" name="tiktok" maxLength={200} placeholder="@namatoko" autoCapitalize="none" spellCheck={false} defaultValue={s.tiktok ? `@${s.tiktok}` : ""} className={FIELD} />
            </SettingRow>
          </fieldset>
        </ConsoleSection>
        {owner && <SaveBar />}
      </KeepForm>
      <ConsoleSection
        id="tutup"
        title={<span className="flex flex-wrap items-center gap-2">Tutup sementara<StatusBadge label={closedUntil ? `Tutup sampai ${tanggalIso(closedUntil)}` : "Toko buka"} tone={closedUntil ? "warning" : "success"} /></span>}
        description={closedUntil
          ? `Toko buka lagi sendiri ${tanggalIso(reopensOn(closedUntil))}. Pesanan yang sudah masuk tetap perlu diproses.`
          : "Untuk libur. Toko tetap terlihat, tapi pembeli tidak bisa pesan sampai tanggalnya lewat. Pesanan yang sudah masuk tetap jalan."}
        action={owner && closedUntil && <form action={reopenStoreAction}><CsrfField /><SubmitButton variant="outline" pendingText="Membuka…">Buka sekarang</SubmitButton></form>}
      >
        {owner && (
          <KeepForm key={`${closedUntil} ${closedMessage}`} action={pauseStoreAction} aria-label="Tutup sementara" className="grid min-w-0 gap-4">
            <div className="min-w-0 divide-y max-sm:[&>div>div:last-child]:w-full">
              <SettingRow title="Tutup sampai" note={<span id="until-help">Hari terakhir tutup, paling lama {PAUSE_MAX_DAYS} hari dari sekarang.</span>} htmlFor="until">
                <Input id="until" name="until" type="date" required min={day(0)} max={day(PAUSE_MAX_DAYS)} defaultValue={closedUntil ?? ""} aria-describedby="until-help" className={FIELD} />
              </SettingRow>
              <SettingRow title="Pesan untuk pembeli (opsional)" htmlFor="message">
                <Input id="message" name="message" maxLength={PAUSE_MESSAGE_MAX} placeholder="Kami libur Lebaran." defaultValue={closedMessage ?? ""} className={FIELD} />
              </SettingRow>
            </div>
            <SubmitButton variant="outline" className="justify-self-start">{closedUntil ? "Simpan perubahan" : "Tutup toko"}</SubmitButton>
          </KeepForm>
        )}
      </ConsoleSection>
      <ConsoleSection
        id="terms"
        title={<span className="flex flex-wrap items-center gap-2">Syarat penjual<StatusBadge label={terms.acceptedCurrent ? "Disetujui" : "Belum disetujui"} tone={terms.acceptedCurrent ? "success" : "warning"} /></span>}
        data-testid="settings-terms-notice"
      >
        <SettingRow
          title={`Versi ${terms.current.version}${terms.current.isDraft ? ", draf" : ""}`}
          note={terms.acceptedCurrent
            ? `Pemilik toko sudah menyetujui versi ${terms.current.version}.`
            : terms.needsReacceptance
              ? `Layanan tetap jalan; setujui versi ${terms.current.version} sebelum menyimpan kunci atau rekening baru.`
              : `Pemilik toko perlu menyetujui versi ${terms.current.version} sebelum menyimpan kunci atau rekening.`}
        >
          {owner && <Link href="/seller/payments#syarat-penjual" className={buttonVariants({ variant: "outline" })}>Baca syarat penjual</Link>}
        </SettingRow>
      </ConsoleSection>
    </>
  );
}
