import { ConsoleSection, SettingRow } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Streamed } from "@/components/route-loading";
import { SaveBar } from "@/components/save-bar";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { sellerScope } from "@/lib/context";
import { storefrontUrl } from "@/lib/storefront";
import { can, getStoreSettings, sellerTermsStatus, type SellerScope } from "@bukalaris/db";
import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { updateSettingsAction } from "./actions";

export const metadata = { title: "Pengaturan toko — Bukalaris" };

const FIELD = "w-full sm:w-80";

const OTHERS = [
  { href: "/seller/shipping", label: "Pengiriman" },
  { href: "/seller/payments", label: "Akun & rekening", cap: "integrations.manage" as const },
  { href: "/seller/settings/domains", label: "Domain", cap: "domains.manage" as const },
  { href: "/seller/members", label: "Anggota" },
  { href: "/seller/theme", label: "Tema" },
  { href: "/seller/billing", label: "Langganan" },
  { href: "/seller/privacy", label: "Data pembeli" },
];

export default async function SettingsPage({ searchParams }: PageProps<"/seller/settings">) {
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const owner = scope.role === "owner";
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader title="Pengaturan toko" description={owner ? undefined : "Hanya pemilik toko yang bisa mengubah pengaturan."} />
      <Notice error={error} saved={saved} />
      <Streamed shape="form">{profile(scope, owner)}</Streamed>
    </section>
  );
}

async function profile(scope: SellerScope, owner: boolean) {
  const [s, terms] = await Promise.all([getStoreSettings(scope), sellerTermsStatus(scope)]);
  const address = await storefrontUrl(s.slug);
  return (
    <>
      <KeepForm key={JSON.stringify(s)} action={updateSettingsAction} aria-label="Pengaturan toko" className="flex min-w-0 flex-col gap-6">
        <ConsoleSection id="profile" title="Profil toko">
          <fieldset disabled={!owner} aria-label="Profil toko" className="min-w-0 divide-y max-sm:[&>div>div:last-child]:w-full">
            <SettingRow title="Alamat toko">
              <a href={address} aria-label={address} className="min-w-0 truncate text-sm underline underline-offset-4">{address.replace(/^https?:\/\//, "")}</a>
              <CopyButton value={address} label="alamat toko" />
            </SettingRow>
            <SettingRow title="Nama toko" htmlFor="name">
              <Input id="name" name="name" required maxLength={200} defaultValue={s.name} className={FIELD} />
            </SettingRow>
            <SettingRow title="Deskripsi singkat" htmlFor="description">
              <Textarea id="description" name="description" rows={3} maxLength={2000} defaultValue={s.description} className={FIELD} />
            </SettingRow>
            <SettingRow title="Nomor WhatsApp (opsional)" note={<span id="whatsapp-help">Pembeli dapat tombol “Tanya via WhatsApp”.</span>} htmlFor="whatsapp">
              <Input id="whatsapp" name="whatsapp" type="tel" inputMode="tel" placeholder="0812xxxxxxxx" defaultValue={s.whatsapp ?? ""} aria-describedby="whatsapp-help" className={FIELD} />
            </SettingRow>
          </fieldset>
        </ConsoleSection>
        <ConsoleSection id="contact" title="Kontak publik" description="Tampil di bagian bawah toko. Isi yang perlu saja.">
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
      <ConsoleSection id="terms" title="Syarat penjual" data-testid="settings-terms-notice">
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
      {/* From 64rem the sidebar shows the same pages. */}
      <ConsoleSection id="others" title="Pengaturan lain" className="lg:hidden">
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {OTHERS.filter((o) => !o.cap || can(scope, o.cap)).map((o) => (
            <li key={o.href}>
              <Link href={o.href} className="-mx-3 flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-canvas">
                <span className="min-w-0 flex-1 text-sm font-medium">{o.label}</span>
                <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </ConsoleSection>
    </>
  );
}
