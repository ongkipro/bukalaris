import { ConsoleSection } from "@/components/console-section";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { sellerScope } from "@/lib/context";
import { can, feedSettings, getStoreSettings, listChannels, listDestinations, sellerProviderAccounts, type Capability, type SellerScope } from "@bukalaris/db";
import { cn } from "cn";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";

export const metadata = { title: "Plugin — Bukalaris" };

type AvailableFeature = {
  title: string;
  description: string;
  href: string;
  action: string;
  /** Whether this store has set it up; asked only for a member who may open its page. Absent where there is nothing to set up. */
  connected?: (scope: SellerScope) => Promise<boolean>;
  cap?: Capability;
};

type ComingPlugin = {
  title: string;
  description: string;
};

const AVAILABLE: readonly AvailableFeature[] = [
  {
    title: "Akun pengiriman Mengantar",
    description: "Ongkir, kurir, COD, dan pelacakan paket.",
    href: "/seller/payments",
    action: "Buka Akun & rekening",
    connected: async (scope) => (await sellerProviderAccounts(scope)).mengantar.connected,
    cap: "integrations.manage",
  },
  {
    title: "Pixel iklan",
    description: "Pelacakan iklan Meta, TikTok, dan Google.",
    href: "/seller/marketing",
    action: "Buka Pemasaran",
    connected: async (scope) => (await listDestinations(scope)).some((d) => d.enabled),
    cap: "marketing.manage",
  },
  {
    title: "Channel storefront",
    description: "Hubungkan storefront lain ke katalog dan checkout.",
    href: "/seller/channels",
    action: "Buka Channel",
    connected: async (scope) => (await listChannels(scope)).some((c) => c.status === "active"),
    cap: "integrations.manage",
  },
  {
    title: "Feed katalog",
    description: "Katalog otomatis untuk Meta dan Google.",
    href: "/seller/marketing#feed",
    action: "Buka Feed katalog",
    connected: async (scope) => (await feedSettings(scope)).token !== null,
    cap: "marketing.manage",
  },
  {
    title: "Tombol WhatsApp",
    description: "Pembeli bisa bertanya dari halaman toko.",
    href: "/seller/settings#profile",
    action: "Buka Pengaturan",
    connected: async (scope) => (await getStoreSettings(scope)).whatsapp !== null,
  },
  {
    title: "Ekspor akuntansi",
    description: "Laporan pemasukan per periode dalam CSV untuk pembukuan.",
    href: "/seller/finance/income",
    action: "Buka Laporan pemasukan",
    cap: "finance.read",
  },
];

const COMING: readonly ComingPlugin[] = [
  {
    title: "Payment gateway",
    description: "QRIS dan virtual account langsung ke akun toko.",
  },
  {
    title: "Notifikasi WhatsApp ke pembeli",
    description: "Status pesanan dan nomor resi.",
  },
  {
    title: "Sinkronisasi stok marketplace",
    description: "Stok sama di semua kanal penjualan.",
  },
  {
    title: "Live chat",
    description: "Balas pembeli dari halaman toko.",
  },
];

/** SC-47: built-in store integrations available today and coming-soon plugins (no plugin runtime or settings yet). */
export default async function PluginsPage() {
  const scope = await sellerScope();
  const available = await Promise.all(AVAILABLE.map(async (item) => ({ ...item, allowed: !item.cap || can(scope, item.cap), connected: !item.cap || can(scope, item.cap) ? await item.connected?.(scope) : undefined })));
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader title="Plugin" description="Plugin tambahan belum bisa dipasang." />
      <ConsoleSection
        id="tersedia"
        title="Sudah tersedia di tokomu"
        split
        data-testid="plugins-available"
      >
        <ul className="-mx-3 grid">
          {available.map((item) => {
            const { allowed } = item;
            return (
              <li key={item.title} className={cn("relative flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg p-3", allowed && "transition-colors hover:bg-muted")}>
                <div className="grid min-w-0 flex-1 basis-52 gap-0.5">
                  <p className="text-sm font-medium">{item.title}</p>
                  <p className="text-sm text-muted-foreground text-pretty">{item.description}</p>
                </div>
                {item.connected !== undefined && <StatusBadge label={item.connected ? "Terhubung" : "Belum diatur"} tone={item.connected ? "success" : "secondary"} />}
                {allowed ? (
                  <Link href={item.href} className="inline-flex min-h-6 items-center gap-1 text-sm font-medium text-primary after:absolute after:inset-0 after:rounded-lg">
                    {item.action}
                    <ArrowRightIcon aria-hidden className="size-4" />
                  </Link>
                ) : (
                  <span className="text-xs text-muted-foreground">Diatur pemilik toko</span>
                )}
              </li>
            );
          })}
        </ul>
      </ConsoleSection>
      <ConsoleSection
        id="segera-hadir"
        title="Segera hadir"
        split
        data-testid="plugins-coming"
      >
        <ul className="grid gap-6">
          {COMING.map((item) => (
            <li key={item.title} className="grid gap-0.5">
              <p className="text-sm font-medium">{item.title}</p>
              <p className="text-sm text-muted-foreground text-pretty">{item.description}</p>
            </li>
          ))}
        </ul>
      </ConsoleSection>
    </section>
  );
}
