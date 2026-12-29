import { CsrfProvider } from "@/lib/auth-csrf-form";
import { portalCsrfToken } from "@/lib/auth-csrf";
import { AdminShell, ShellNotice } from "@/components/admin-shell";
import type { ConsoleNavGroup } from "@/components/console-nav";
import { MotionIcon } from "@/components/motion-icon";
import { SupportContact } from "@/components/support-contact";
import { affiliateAccountStatusLabel } from "@/lib/affiliate";
import { affiliateSession, toAffiliateLogin } from "@/lib/context";
import { inlineLinkClass } from "@/lib/ui";
import { LinkIcon } from "lucide-react";
import Link from "next/link";
import { affiliateSignOut } from "../actions";

export const metadata = { title: "Portal Afiliasi — Bukalaris" };

const affiliateNav: ConsoleNavGroup[] = [
  { label: "Laporan & toko", icon: <MotionIcon name="analytics" />, items: [{ href: "/affiliate", label: "Laporan & toko" }] },
  { label: "Komisi", icon: <MotionIcon name="finance" />, items: [{ href: "/affiliate/commissions", label: "Komisi" }] },
  { label: "Tautan", icon: <MotionIcon name="affiliate" />, items: [{ href: "/affiliate/links", label: "Tautan" }] },
  { label: "Profil & rekening", icon: <MotionIcon name="customers" />, items: [{ href: "/affiliate/profile", label: "Profil & rekening" }] },
];

export default async function AffiliatePortalLayout({ children }: { children: React.ReactNode }) {
  const s = await affiliateSession();
  if (!s) return toAffiliateLogin();
  const csrfToken = await portalCsrfToken();

  return (
    <CsrfProvider token={csrfToken}>
      <AdminShell
        tone="seller"
        brand="Afiliasi"
        home="/affiliate"
        navLabel="Portal afiliasi"
        groups={s.ctx.ok ? affiliateNav : []}
        search={s.ctx.ok ? {
          placeholder: "Cari halaman portal",
          actions: s.ctx.affiliate.status === "active" ? [{ href: "/affiliate/links?panel=baru", label: "Buat tautan", create: "Tautan", icon: <LinkIcon /> }] : [],
          settings: [
            { href: "/affiliate/profile#profile-bank-heading", label: "Rekening bank", note: "Profil & rekening", words: "nomor pemilik ganti" },
            { href: "/affiliate/profile?panel=sandi", label: "Ganti kata sandi", note: "Profil & rekening", words: "password" },
            { href: "/affiliate/profile#profile-mfa-heading", label: "Verifikasi dua langkah", note: "Profil & rekening", words: "2fa totp" },
            { href: "/affiliate/profile#devices-heading", label: "Perangkat yang masuk", note: "Profil & rekening", words: "sesi keluar" },
          ],
        } : undefined}
        account={{ email: s.user.email, signOut: affiliateSignOut.bind(null, csrfToken) }}
        context={
          s.ctx.ok && (
            <span className="min-w-0 truncate font-medium max-lg:pl-1">
              {s.ctx.affiliate.displayName} · {affiliateAccountStatusLabel[s.ctx.affiliate.status] ?? s.ctx.affiliate.status}
            </span>
          )
        }
      >
        {s.ctx.ok ? (
          children
        ) : s.ctx.reason === "identity_suspended" ? (
          <ShellNotice title="Akun ini sedang ditangguhkan">
            Portal Afiliasi tidak bisa dibuka. Hubungi tim Bukalaris.<SupportContact className="mt-2 justify-center" />
          </ShellNotice>
        ) : (
          <ShellNotice title="Akun ini belum terdaftar sebagai akun afiliasi">
            Akun penjual atau operator tidak bisa dipakai di sini. Keluar dulu dari menu akun, lalu{" "}
            <Link href="/affiliate/apply" className={inlineLinkClass}>daftar akun afiliasi</Link>.
          </ShellNotice>
        )}
      </AdminShell>
    </CsrfProvider>
  );
}
