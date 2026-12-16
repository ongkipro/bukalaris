import { CsrfField, CsrfProvider } from "@/lib/auth-csrf-form";
import { storefrontUrl } from "@/lib/storefront";
import { portalCsrfToken } from "@/lib/auth-csrf";
import { AdminShell, ShellNotice } from "@/components/admin-shell";
import type { ConsoleNavGroup } from "@/components/console-nav";
import { buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { seller } from "@/lib/context";
import { roleLabel } from "@/lib/status";
import { can } from "@bukalaris/db";
import { billingStateLabel } from "@/lib/billing";
import { tanggal } from "@/lib/format";
import Link from "next/link";
import { signOut } from "@/app/(identity)/login/actions";
import { switchStore } from "./actions";

export const metadata = { title: "Seller Admin — Bukalaris" };

// Grouped like the Owner console (UX-22): the group row, then the active group's pages. Group labels never repeat a page label.
const sellerGroups: ConsoleNavGroup[] = [
  { label: "Penjualan", items: [
    { href: "/seller", label: "Ringkasan" }, // T-41 dashboard (exact-match active state)
    { href: "/seller/orders", label: "Pesanan" },
    { href: "/seller/customers/carts", label: "Keranjang tertinggal" }, // T-45 (SC-26)
  ] },
  // Inventaris immediately follows Produk for keyboard flow
  { label: "Katalog", items: [
    { href: "/seller/products", label: "Produk" },
    { href: "/seller/inventory", label: "Inventaris" },
    { href: "/seller/collections", label: "Koleksi" },
  ] },
  { label: "Konten", items: [
    { href: "/seller/pages", label: "Halaman" },
    { href: "/seller/landing-pages", label: "Landing page" }, // T-42
  ] },
  { label: "Pertumbuhan", items: [
    { href: "/seller/promotions", label: "Promosi" }, // T-46 (SC-27)
    { href: "/seller/affiliates", label: "Afiliasi" }, // T-110 (SC-30)
    { href: "/seller/marketing", label: "Pemasaran" },
    { href: "/seller/channels", label: "Channel" },
  ] },
  { label: "Bayar & kirim", items: [
    { href: "/seller/finance", label: "Keuangan" }, // T-37 (SC-25); owner only (finance.read)
    { href: "/seller/shipping", label: "Pengiriman" },
    { href: "/seller/payments", label: "Akun penyedia" }, // T-104 (SC-32); owner only (integrations.manage)
    { href: "/seller/billing", label: "Langganan" }, // T-50 (UX-18)
  ] },
  { label: "Administrasi", items: [
    { href: "/seller/members", label: "Anggota" },
    { href: "/seller/privacy", label: "Data pembeli" }, // T-43
    { href: "/seller/settings", label: "Pengaturan" },
  ] },
];

export default async function SellerLayout({ children }: LayoutProps<"/seller">) {
  const { user, ctx } = await seller();
  const csrfToken = await portalCsrfToken();
  return (
    <CsrfProvider token={csrfToken}>
    <AdminShell
      tone="seller"
      brand="Seller"
      home="/seller"
      email={user.email}
      signOut={signOut.bind(null, csrfToken)}
      navLabel="Seller"
      groups={ctx.ok ? sellerGroups.map((g) => ({ ...g, items: g.items.filter((n) => (n.href !== "/seller/finance" || can(ctx.scope, "finance.read")) && (n.href !== "/seller/payments" || can(ctx.scope, "integrations.manage"))) })) : []}
      context={
        ctx.ok && (
          <>
            {/* Persistent store scope (UI-7): name + role; the switcher only when the account has several stores. */}
            <span className="min-w-0 truncate font-medium">
              {ctx.scope.storeName} · {roleLabel[ctx.scope.role]}
            </span>
            <a href={storefrontUrl(ctx.scope.storeSlug)} className="inline-flex min-h-6 shrink-0 items-center text-sm underline underline-offset-4">Lihat toko</a>
            {ctx.stores.length > 1 && (
              <form action={switchStore} className="flex items-center gap-1.5">
        <CsrfField />
                <label htmlFor="store" className="sr-only">Toko aktif</label>
                <NativeSelect id="store" name="storeId" defaultValue={ctx.scope.storeId} className="w-40">
                  {ctx.stores.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </NativeSelect>
                <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>Ganti</button>
              </form>
            )}
          </>
        )
      }
    >
      {ctx.ok ? (
        <>
          {/* T-50 (UX-18): the same restriction the server enforces on every write. No role="status": each page keeps its one live region. */}
          {!ctx.scope.billing.writable && (
            <aside aria-label="Status langganan" data-testid="billing-banner" className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-lg border border-amber-600/40 bg-amber-500/5 px-4 py-3 text-sm">
              <span>
                <strong>{billingStateLabel[ctx.scope.billing.state]}.</strong> Seller Admin hanya bisa dibaca sampai langganan dibayar; toko dan checkout pembeli tetap berjalan dan data Anda aman.{" "}
                {ctx.scope.billing.graceEndsAt && ctx.scope.billing.state === "past_due" && <>Masa tenggang sampai {tanggal(ctx.scope.billing.graceEndsAt)}.</>}
              </span>
              <Link href="/seller/billing" className="shrink-0 font-medium underline underline-offset-4">Lihat tagihan dan bayar</Link>
            </aside>
          )}
          {children}
        </>
      ) : ctx.reason === "suspended" ? (
        <ShellNotice title={`Toko ${ctx.storeName} sedang ditangguhkan`}>Pengelolaan toko dan checkout pembeli dinonaktifkan. Hubungi tim Bukalaris.</ShellNotice>
      ) : ctx.reason === "identity_suspended" ? (
        <ShellNotice title="Akun ini sedang ditangguhkan">Akses ke Seller Admin dinonaktifkan. Hubungi tim Bukalaris.</ShellNotice>
      ) : (
        <ShellNotice title="Akun ini belum terhubung ke toko">Minta pemilik toko atau tim Bukalaris menambahkan akun Anda.</ShellNotice>
      )}
    </AdminShell>
    </CsrfProvider>
  );
}
