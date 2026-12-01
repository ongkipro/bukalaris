import { CsrfProvider } from "@/lib/auth-csrf-form";
import { portalCsrfToken } from "@/lib/auth-csrf";
import { AdminShell, ShellNotice, type NavItem } from "@/components/admin-shell";
import { affiliateAccountStatusLabel } from "@/lib/affiliate";
import { affiliateSession } from "@/lib/context";
import { redirect } from "next/navigation";
import { affiliateSignOut } from "../actions";

export const metadata = { title: "Portal Afiliasi — Bukalaris" };

const affiliateNav: NavItem[] = [
  { href: "/affiliate", label: "Laporan & toko" },
  { href: "/affiliate/links", label: "Tautan & kode" },
  { href: "/affiliate/profile", label: "Profil & rekening" },
];

export default async function AffiliatePortalLayout({ children }: { children: React.ReactNode }) {
  const s = await affiliateSession();
  if (!s) redirect("/affiliate/login");
  const csrfToken = await portalCsrfToken();

  return (
    <CsrfProvider token={csrfToken}>
      <AdminShell
        tone="seller"
        brand="Afiliasi"
        home="/affiliate"
        email={s.user.email}
        signOut={affiliateSignOut.bind(null, csrfToken)}
        navLabel="Portal afiliasi"
        nav={s.ctx.ok ? affiliateNav : []}
        context={
          s.ctx.ok && (
            <span className="truncate text-muted-foreground">
              {s.ctx.affiliate.displayName} · {affiliateAccountStatusLabel[s.ctx.affiliate.status] ?? s.ctx.affiliate.status}
            </span>
          )
        }
      >
        {s.ctx.ok ? (
          children
        ) : s.ctx.reason === "identity_suspended" ? (
          <ShellNotice title="Akun ini sedang ditangguhkan">
            Akses ke Portal Afiliasi dinonaktifkan. Hubungi tim Bukalaris untuk informasi lebih lanjut.
          </ShellNotice>
        ) : (
          <ShellNotice title="Akun ini belum terdaftar sebagai akun afiliasi">
            Sesi penjual atau operator tidak otomatis memberi akses ke Portal Afiliasi. Daftar atau masuk dengan akun afiliasi Anda.
          </ShellNotice>
        )}
      </AdminShell>
    </CsrfProvider>
  );
}
