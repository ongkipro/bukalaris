import { signOut } from "@/app/(identity)/login/actions";
import { AdminShell, ShellNotice } from "@/components/admin-shell";
import { PlatformNotices } from "@/components/platform-notices";
import { SupportContact } from "@/components/support-contact";
import { ReadOnlyProvider } from "@/components/read-only";
import { StoreLabel, StoreSwitcher } from "@/components/store-switcher";
import { portalCsrfToken } from "@/lib/auth-csrf";
import { CsrfField, CsrfProvider } from "@/lib/auth-csrf-form";
import { billingStateLabel, daysUntil } from "@/lib/billing";
import { seller } from "@/lib/context";
import { tanggal, tanggalIso } from "@/lib/format";
import { sellerNotices } from "@/lib/seller-notices";
import { roleLabel } from "@/lib/status";
import { storefrontUrl } from "@/lib/storefront";
import { can, gatewayEnabled, pausedUntil, sellerWaiting } from "@bukalaris/db";
import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { CreditCardIcon, ExternalLinkIcon, ShieldCheckIcon } from "lucide-react";
import Link from "next/link";
import { switchStore } from "./actions";
import { LateOrdersBar } from "./late-orders-bar";
import { sellerActions, sellerNav, sellerSettings } from "./nav";
import { lateHref } from "./orders/narrowing";

export const metadata = { title: "Seller Admin — Bukalaris" };

/** Only a state that needs the owner has a colour. */
const billingTone = { trial: "", active: "", past_due: "text-warning", suspended: "text-destructive", vip: "" } as const;

/** From this many days on, the end of the trial is said on every page; before that it stands at the foot of the menu. */
const TRIAL_NOTICE_DAYS = 7;

export default async function SellerLayout({ children }: LayoutProps<"/seller">) {
  const { user, ctx } = await seller();
  const csrfToken = await portalCsrfToken();
  const scope = ctx.ok ? ctx.scope : null;
  const billing = scope?.billing;
  const [waiting, notices, closed] = scope ? await Promise.all([sellerWaiting(scope), sellerNotices(scope), pausedUntil(scope)]) : [{}, [], null];
  // How long Seller Admin still takes changes: to the end of what is covered, or of the grace. The banner below says what an unpaid subscription means.
  const until = billing?.vip ? billing.vip.until : billing?.graceEndsAt ?? billing?.coveredUntil;
  const daysLeft = billing?.writable && until ? daysUntil(until) : null;
  const label = ctx.ok && <StoreLabel name={ctx.scope.storeName} role={roleLabel[ctx.scope.role]} />;
  return (
    <CsrfProvider token={csrfToken}>
    <AdminShell
      tone="seller"
      brand="Seller"
      home="/seller"
      navLabel="Seller"
      groups={scope ? sellerNav(scope, waiting) : []}
      live={scope ? { from: "/seller/waiting", title: "/seller/orders", store: scope.storeId } : undefined}
      search={scope ? { placeholder: "Cari halaman, pesanan, pelanggan, produk", href: "/seller/search", tip: "Coba nomor pesanan, nama atau nomor HP pembeli, atau nama produk.", actions: sellerActions(scope), settings: sellerSettings(scope), hint: "Di daftar: ↑ ↓ pindah, Enter buka, X centang, Esc lepas" } : undefined}
      context={
        ctx.ok && (
          <>
            {/* Persistent store scope (UI-7): name + role; a menu only when the account has several stores. */}
            {ctx.stores.length > 1 ? (
              <StoreSwitcher stores={ctx.stores.map(({ id, name }) => ({ id, name }))} current={ctx.scope.storeId} action={switchStore}>{label}</StoreSwitcher>
            ) : (
              <span className="flex min-w-0 items-center gap-2 max-lg:pl-1">{label}</span>
            )}
          </>
        )
      }
      visit={scope ? await storefrontUrl(scope.storeSlug) : undefined}
      status={
        billing && (
          <Link href="/seller/billing" className="flex min-h-8 items-center justify-between gap-2 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground max-lg:min-h-11">
            <span className={billingTone[billing.state]}>{billingStateLabel[billing.state]}</span>{" "}
            {daysLeft !== null && <span className="shrink-0 tabular-nums">{daysLeft} hari lagi</span>}
          </Link>
        )
      }
      account={{
        email: user.email,
        role: scope ? `${roleLabel[scope.role]} · ${scope.storeName}` : undefined,
        signOut: signOut.bind(null, csrfToken),
        links: [
          { href: "/account/security", label: "Keamanan akun", icon: <ShieldCheckIcon /> },
          ...(scope && billing ? [{ href: "/seller/billing", label: "Langganan", icon: <CreditCardIcon />, note: billingStateLabel[billing.state] }, { href: await storefrontUrl(scope.storeSlug), label: "Lihat toko", icon: <ExternalLinkIcon /> }] : []),
        ],
      }}
    >
      {ctx.ok ? (
        <>
          {waiting.late && <LateOrdersBar late={waiting.late} hrefs={{ late: lateHref(48), veryLate: lateHref(72) }} renew={!ctx.scope.billing.writable} />}
          {/* The store in the cookie is suspended or not this account's: say so once, until the reader has seen it or picks a store. A stale cookie of another account reads the same as a removal. */}
          {ctx.moved && (
            <aside aria-label="Toko berganti" data-testid="store-moved" className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-warning-soft px-4 py-2 text-sm print:hidden">
              <span>{ctx.moved.from ? `Toko ${ctx.moved.from} sedang ditangguhkan.` : "Toko yang terakhir dibuka di sini tidak ada di akunmu."} Kamu sekarang di <strong>{ctx.scope.storeName}</strong>.</span>
              <form action={switchStore}>
                <CsrfField />
                <input type="hidden" name="storeId" value={ctx.scope.storeId} />
                <button className="inline-flex min-h-6 items-center font-medium underline underline-offset-4 max-sm:min-h-11">Mengerti</button>
              </form>
            </aside>
          )}
          <PlatformNotices notices={notices} />
          {/* T-50 (UX-18): unpaid: until when everything still works, then the same restriction the server enforces on every write. No role="status": each page keeps its one live region. */}
          {ctx.scope.billing.graceEndsAt && (
            <aside aria-label="Langganan toko" data-testid="billing-banner" className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-lg bg-warning-soft px-4 py-3 text-sm print:hidden">
              <span>
                <strong>{billingStateLabel[ctx.scope.billing.state]}.</strong>{" "}
                {ctx.scope.billing.writable
                  ? <>Kamu masih bisa mengubah data sampai <strong>{tanggal(ctx.scope.billing.graceEndsAt)}</strong>. Setelah itu Seller Admin hanya bisa dibaca; toko tetap berjalan.</>
                  : <>Seller Admin hanya bisa dibaca sampai langganan {gatewayEnabled() ? "dibayar" : "diperpanjang"}; toko tetap berjalan.</>}
              </span>
              <Link href="/seller/billing" className="shrink-0 font-medium underline underline-offset-4">{gatewayEnabled() ? "Lihat tagihan dan bayar" : "Lihat langganan"}</Link>
            </aside>
          )}
          {ctx.scope.billing.state === "trial" && daysLeft !== null && daysLeft <= TRIAL_NOTICE_DAYS && (
            <aside aria-label="Langganan toko" data-testid="trial-line" className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-lg bg-accent px-4 py-2.5 text-sm print:hidden">
              <span>{daysLeft === 0 ? "Masa coba habis hari ini." : `Masa coba habis ${daysLeft} hari lagi.`}</span>
              <Link href="/seller/billing" className="inline-flex min-h-6 shrink-0 items-center font-medium underline underline-offset-4">{gatewayEnabled() ? "Lihat tagihan dan bayar" : "Lihat langganan"}</Link>
            </aside>
          )}
          {closed && (
            <aside aria-label="Toko tutup sementara" data-testid="paused-line" className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-lg bg-warning-soft px-4 py-2.5 text-sm print:hidden">
              <span>Toko tutup sampai {tanggalIso(closed)}. Pembeli belum bisa pesan.</span>
              {can(ctx.scope, "settings.manage") && <Link href="/seller/settings#tutup" className="inline-flex min-h-6 shrink-0 items-center font-medium underline underline-offset-4">Atur</Link>}
            </aside>
          )}
          {/* Another store is another page: what was typed, ticked or picked for the one before must not be saved into it. */}
          <ReadOnlyProvider key={ctx.scope.storeId} renewHref={ctx.scope.billing.writable ? null : "/seller/billing"}>{children}</ReadOnlyProvider>
        </>
      ) : ctx.reason === "suspended" ? (
        <ShellNotice title={`Toko ${ctx.storeName} sedang ditangguhkan`}>Pengelolaan toko dan checkout pembeli dinonaktifkan. Hubungi tim Bukalaris.<SupportContact storeName={ctx.storeName} className="mt-2 justify-center" /></ShellNotice>
      ) : ctx.reason === "identity_suspended" ? (
        <ShellNotice title="Akun ini sedang ditangguhkan">Akses ke Seller Admin dinonaktifkan. Hubungi tim Bukalaris.<SupportContact className="mt-2 justify-center" /></ShellNotice>
      ) : (
        <ShellNotice title="Akun ini belum terhubung ke toko">Minta pemilik toko atau tim Bukalaris menambahkan akunmu. Kamu afiliator? <a href={`${surfaceOriginsFromEnv().affiliateOrigin}/affiliate/login`} className="font-medium underline underline-offset-4">Masuk ke Portal Afiliasi</a>.<SupportContact className="mt-2 justify-center" /></ShellNotice>
      )}
    </AdminShell>
    </CsrfProvider>
  );
}
