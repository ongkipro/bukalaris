import type { PaletteAction, PaletteSetting } from "@/components/command-palette";
import type { ConsoleNavGroup } from "@/components/console-nav";
import { MotionIcon } from "@/components/motion-icon";
import { consoleNavigation, consoleWaiting, gatewayEnabled, type OperatorScope, type PlatformCapability } from "@bukalaris/db";
import { FolderPlusIcon, MegaphoneIcon, PlusIcon, SearchIcon, TruckIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Section icons of the Owner console. */
const ADMIN_GROUP_ICONS: Record<string, ReactNode> = {
  Ringkasan: <MotionIcon name="home" />,
  Persetujuan: <MotionIcon name="approval" />,
  Kasus: <MotionIcon name="case" />,
  Toko: <MotionIcon name="store" />,
  Pengiriman: <TruckIcon strokeWidth={1.9} aria-hidden />,
  Afiliasi: <MotionIcon name="affiliate" />,
  "Akun pengguna": <MotionIcon name="customers" />,
  Keuangan: <MotionIcon name="finance" />,
  Platform: <MotionIcon name="settings" />,
  Operasional: <MotionIcon name="jobs" />,
  "Staf dan akses": <MotionIcon name="security" />,
};

const SYSTEM_GROUPS = new Set(["Platform", "Operasional", "Staf dan akses"]);

/** The work waiting behind a row, by its address: rendered with the menu, then asked again by an open console (`GET /admin/waiting`). */
export async function waitingRows(op: OperatorScope): Promise<Record<string, number>> {
  const { approvals, cases, claims } = await consoleWaiting(op);
  return { ...(approvals !== undefined && { "/admin/approvals": approvals }), ...(cases !== undefined && { "/admin/cases": cases }), ...(claims !== undefined && { "/admin/billing": claims }) };
}
const WAITS: Record<string, string> = { "/admin/approvals": "permintaan menunggu keputusan", "/admin/cases": "kasus terbuka", "/admin/billing": "transfer perlu dicek" };

/**
 * The Owner console navigation, derived from the route registry (`packages/db/src/ops/console-routes.ts`) and the
 * operator's capabilities on every request: a group appears only with a permitted child, and dormant (P2, P1.5) items
 * never appear. Core commerce operations stay together; platform, operational and access governance form a second block.
 */
export async function adminNav(op: OperatorScope, caps: readonly PlatformCapability[]): Promise<ConsoleNavGroup[]> {
  const counts = await waitingRows(op);
  return consoleNavigation(caps, { gateway: gatewayEnabled() }).map((g) => ({
    ...g,
    items: g.items.map((i) => (counts[i.href] === undefined ? i : { ...i, badge: { count: counts[i.href]!, what: WAITS[i.href]! } })),
    icon: ADMIN_GROUP_ICONS[g.label],
    block: SYSTEM_GROUPS.has(g.label) ? "Sistem" : undefined,
  }));
}

/** Single settings by name, found by Ctrl/⌘ K. */
const SETTINGS: (PaletteSetting & { cap: PlatformCapability })[] = [
  { href: "/admin/settings#terms", label: "Syarat penjual", note: "Pengaturan platform", words: "versi tinjauan penasihat", cap: "settings.manage" },
  { href: "/admin/settings#referensi", label: "Referensi teknis", note: "Pengaturan platform", words: "host domain label alamat dicadangkan subdomain batas laju rate limit", cap: "settings.manage" },
  { href: "/admin/settings/providers#gates", label: "Saklar live", note: "Saklar penyedia", words: "produksi autolaris", cap: "providers.read" },
  { href: "/admin/shipping?tab=tarif#margin", label: "Margin ongkir", note: "Kurir dan ongkir", cap: "shipping.manage" },
  { href: "/admin/shipping?tab=tarif#kebijakan", label: "Diskon ongkir dan rute akun", note: "Kurir dan ongkir", cap: "shipping.manage" },
  { href: "/admin/shipping?tab=kurir#layanan", label: "Layanan kurir", note: "Kurir dan ongkir", words: "ekspedisi", cap: "shipping.manage" },
  { href: "/admin/shipping?tab=tarif#cashback", label: "Pembagian cashback ongkir", note: "Kurir dan ongkir", cap: "shipping.manage" },
  { href: "/admin/shipping?tab=akses#produksi", label: "Mode produksi Mengantar", note: "Kurir dan ongkir", words: "sandbox gerbang", cap: "shipping.manage" },
  { href: "/admin/billing?tab=paket", label: "Paket dan harga langganan", note: "Langganan", words: "ppn pajak masa coba tenggang pengingat tarif", cap: "billing.read" },
  { href: "/admin/ops#retention", label: "Masa simpan data", note: "Operasional", words: "retensi hapus", cap: "ops.jobs.manage" },
  { href: "/admin/billing", label: "Tagihan langganan", note: "Langganan", words: "transfer invoice pembayaran", cap: "billing.read" },
  { href: "/admin/ops#dead", label: "Job gagal", note: "Kesehatan sistem", words: "antrean worker", cap: "ops.read" },
  { href: "/admin/ops#mail", label: "Email keluar", note: "Kesehatan sistem", words: "surel mail", cap: "ops.read" },
  { href: "/admin/ops", label: "Webhook dan backup", note: "Kesehatan sistem", cap: "ops.read" },
  { href: "/admin/logs?range=24h&level=error", label: "Error sistem", note: "Log sistem", cap: "logs.read" },
];
/** The money pages the menu leaves out while no gateway is set (D-79): still a page to find by name. */
const outOfMenu = (caps: readonly PlatformCapability[]): PaletteSetting[] => {
  const shown = new Set(consoleNavigation(caps, { gateway: gatewayEnabled() }).flatMap((g) => g.items.map((i) => i.href)));
  return consoleNavigation(caps).flatMap((g) => g.items.filter((i) => !shown.has(i.href)).map((i) => ({ href: i.href, label: i.label, note: g.label })));
};
export const adminSettings = (caps: readonly PlatformCapability[]): PaletteSetting[] => [
  ...(caps.includes("tax.manage") && caps.includes("billing.read")
    ? [caps.includes("settings.manage")
      ? { href: "/admin/settings#perusahaan", label: "Data perusahaan", note: "Pengaturan platform", words: "npwp pkp alamat rekening faktur pajak" }
      : { href: "/admin/billing?tab=paket#perusahaan", label: "Data perusahaan", note: "Langganan", words: "npwp pkp alamat rekening faktur pajak" }]
    : []),
  ...SETTINGS.filter((s) => caps.includes(s.cap)).map(({ href, label, note, words }) => ({ href, label, note, words })),
  ...outOfMenu(caps),
  { href: "/account/security", label: "Kata sandi dan verifikasi dua langkah", note: "Keamanan akun", words: "2fa totp password" },
];

/** Frequent operator actions offered first in Ctrl/⌘ K, filtered by the same capabilities as the menu. */
export function adminActions(caps: readonly PlatformCapability[]): PaletteAction[] {
  return [
    ...(caps.includes("tenants.manage") ? [{ href: "/admin/stores/new", label: "Tambah toko", create: "Toko", icon: <PlusIcon /> }] : []),
    ...(caps.includes("cases.write") ? [{ href: "/admin/cases?panel=baru", label: "Buka kasus baru", create: "Kasus", icon: <FolderPlusIcon /> }] : []),
    ...(caps.includes("settings.manage") ? [{ href: "/admin/notices?panel=baru", label: "Buat pengumuman", create: "Pengumuman", icon: <MegaphoneIcon /> }] : []),
    ...(caps.includes("accounts.read") ? [{ href: "/admin/accounts", label: "Cari akun pengguna", icon: <SearchIcon /> }] : []),
  ];
}
