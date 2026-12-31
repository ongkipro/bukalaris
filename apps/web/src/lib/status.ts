import type { DomainState, InvitationStatus, LogLevel, OrderAction, OrderStatus, Template } from "@bukalaris/db";
import { tanggalIso } from "./format";
import { ORDER_STATUS_LABEL } from "@bukalaris/db/schema"; // not the package root: client components draw these labels, and the root needs Node

/** Mirrors `JOB_STATUSES` in packages/db/src/ops/jobs/schema-jobs.ts (not exported from the package root). */
export type JobStatus = "pending" | "running" | "done" | "dead" | "unknown";

// Every enum the admin renders has exactly one Indonesian label and one badge tone here. Pages never
// print a raw enum string; new enums get a row here first.
/** `default` needs work or is running, `transit` is on its way, `secondary` is off or paused, `outline` is over. */
export type Tone = "default" | "secondary" | "outline" | "destructive" | "success" | "warning" | "transit";

/** The group a state belongs to, read from its tone: who waits, what runs, what is over well and what is over badly. `secondary` and `outline` (off, a draft) are in none. */
export type StateGroup = "menunggu" | "berjalan" | "selesai" | "gagal";
export const STATE_GROUP_LABEL: Record<StateGroup, string> = { menunggu: "Menunggu", berjalan: "Berjalan", selesai: "Selesai", gagal: "Gagal" };
const TONE_GROUP: Partial<Record<Tone, StateGroup>> = { warning: "menunggu", default: "berjalan", transit: "berjalan", success: "selesai", destructive: "gagal" };
export const stateGroup = (tone: Tone): StateGroup | null => TONE_GROUP[tone] ?? null;

export const orderStatusLabel = ORDER_STATUS_LABEL;
export const orderStatusTone: Record<OrderStatus, Tone> = {
  awaiting_confirmation: "warning",
  on_hold: "secondary",
  awaiting_payment: "warning",
  placed: "default",
  processing: "default",
  shipped: "transit",
  completed: "success",
  cancelled: "destructive",
  returned: "destructive",
};

/** The colours of the order statuses (`data-hue` in globals.css): badge and board column. Every other badge takes the colour of its tone. */
export type Hue = "unpaid" | "confirm" | "hold" | "new" | "process" | "ship" | "done" | "stop" | "return";
export const orderStatusHue: Record<OrderStatus, Hue> = {
  awaiting_confirmation: "confirm",
  on_hold: "hold",
  awaiting_payment: "unpaid",
  placed: "new",
  processing: "process",
  shipped: "ship",
  completed: "done",
  cancelled: "stop",
  returned: "return",
};

export const orderActionLabel: Record<OrderAction, string> = {
  confirm: "Konfirmasi pesanan",
  hold: "Tahan pesanan",
  reject: "Tolak pesanan",
  pay: "Tandai sudah dibayar",
  process: "Proses pesanan",
  ship: "Kirim pesanan",
  cancel: "Batalkan pesanan",
};

export const paymentLabel = { cod: "COD (bayar di tempat)", manual_transfer: "Transfer manual", bank_transfer: "Transfer bank ke rekening toko" } as const;
export const paymentShortLabel = { cod: "COD", manual_transfer: "Transfer", bank_transfer: "Transfer bank" } as const;

export type ProductStatus = "draft" | "active" | "archived";
export const productStatusLabel: Record<ProductStatus, string> = { draft: "Draf", active: "Aktif", archived: "Diarsipkan" };
export const productStatusTone: Record<ProductStatus, Tone> = { draft: "secondary", active: "success", archived: "outline" };

export type PublishStatus = "draft" | "published";
export const publishStatusLabel: Record<PublishStatus, string> = { draft: "Draf", published: "Terbit" };
export const publishStatusTone: Record<PublishStatus, Tone> = { draft: "secondary", published: "success" };

export type StoreStatus = "active" | "suspended";
export const storeStatusLabel: Record<StoreStatus, string> = { active: "Aktif", suspended: "Ditangguhkan" };
export const storeStatusTone: Record<StoreStatus, Tone> = { active: "success", suspended: "destructive" };

export type Role = "owner" | "staff";
export const roleLabel: Record<Role, string> = { owner: "Pemilik", staff: "Staf" };

export const invitationStatusLabel: Record<InvitationStatus, string> = { pending: "Menunggu", accepted: "Diterima", revoked: "Dibatalkan", expired: "Kedaluwarsa" };
export const invitationStatusTone: Record<InvitationStatus, Tone> = { pending: "warning", accepted: "success", revoked: "outline", expired: "destructive" };

/** T-15: what one domain of a store needs, in one word; the primary one says so instead of "Aktif". */
const DOMAIN_STATE: Record<DomainState, [string, Tone]> = { waiting: ["Menunggu", "warning"], active: ["Aktif", "success"], lost: ["Terputus", "destructive"], removing: ["Dihapus", "outline"] };
export const domainStatus = (d: { state: DomainState; primary: boolean }) => (d.primary ? { label: "Utama", tone: "default" as const } : { label: DOMAIN_STATE[d.state][0], tone: DOMAIN_STATE[d.state][1] });
/** Why it is not served, by the code of `domains.ts`. */
export const domainReason: Record<string, string> = {
  dns: "Record DNS belum terbaca.",
  certificate: "DNS sudah benar, sertifikat sedang dibuat.",
  proof: "Record TXT belum terbaca.",
  caa: "Record CAA di domain ini menolak sertifikat. Hapus record itu.",
  blocked: "Penyedia sertifikat menolak domain ini. Pakai domain lain.",
  rejected: "Domain ini ditolak. Cek ejaannya, lalu tambahkan lagi.",
};

export type ChannelState = "active" | "expired" | "revoked";
export const channelStateLabel: Record<ChannelState, string> = { active: "Aktif", expired: "Kedaluwarsa", revoked: "Dicabut" };
export const channelStateTone: Record<ChannelState, Tone> = { active: "success", expired: "warning", revoked: "outline" };

export const jobStatusLabel: Record<JobStatus, string> = { pending: "Menunggu", running: "Berjalan", done: "Selesai", dead: "Gagal permanen", unknown: "Hasil belum diketahui" };
export const jobStatusTone: Record<JobStatus, Tone> = { pending: "warning", running: "default", done: "success", dead: "destructive", unknown: "warning" };

export const logLevelLabel: Record<LogLevel, string> = { debug: "Debug", info: "Info", warn: "Peringatan", error: "Error", fatal: "Fatal" };
export const logLevelTone: Record<LogLevel, Tone> = { debug: "outline", info: "secondary", warn: "warning", error: "destructive", fatal: "destructive" };

export type StoreTheme = "responsive" | "mobile";
export const themeLabel: Record<StoreTheme, string> = { responsive: "Responsif", mobile: "Mobile" };
/** Unknown values fall back to the raw code so a new theme is still visible rather than blank. */
export const themeName = (t: string) => themeLabel[t as StoreTheme] ?? t;

export const templateLabel: Record<Template, string> = { etalase: "Etalase", minimalis: "Minimalis", galeri: "Galeri", "custom-a": "Custom A", "custom-b": "Custom B" };
export const templateName = (t: string) => templateLabel[t as Template] ?? t;

/**
 * Audit-log action codes written by packages/db (`<verb>` or `<verb>:<id>[:<arg>]`), as operators read them.
 * Unknown codes fall back to the raw string so a new action is still visible rather than blank.
 */
const AUDIT_VERB: Record<string, (id?: string, arg?: string) => string> = {
  "store.create": () => "Toko dibuat",
  "store.active": () => "Toko diaktifkan kembali",
  "store.suspended": () => "Toko ditangguhkan",
  "store.settings": (theme) => `Pengaturan toko disimpan${theme ? ` (tema ${themeName(theme)})` : ""}`,
  "store.pause": (until) => `Toko ditutup sementara${until ? ` sampai ${tanggalIso(until)}` : ""}`,
  "store.reopen": () => "Toko dibuka lagi",
  "store.template": (tpl) => `Tema toko diganti${tpl ? ` (${templateName(tpl)})` : ""}`,
  "store.theme": (look = "") => {
    const [template = "", theme = "", , logo] = look.split("/");
    return `Tema, tata letak, warna${logo ? ", dan logo" : ""} disimpan (${templateName(template)}, ${themeName(theme)})${logo === "logo-removed" ? ", logo dihapus" : ""}`;
  },
  "store.logo": (id) => (id === "removed" ? "Logo toko dihapus" : "Logo toko diunggah"),
  "domain.add": (host) => `Domain ${host} ditambahkan`,
  "domain.active": (host) => `Domain ${host} aktif`,
  "domain.lost": (host) => `Domain ${host} terputus`,
  "domain.primary": (id) => (id === "default" ? "Alamat utama toko kembali ke alamat Bukalaris" : "Domain utama toko diganti"),
  "domain.remove": (host) => `Domain ${host} dihapus`,
  "domain.expire": (host) => `Domain ${host} dilepas karena tidak tersambung`,
  "member.role": (_id, role) => `Peran anggota diubah${role ? ` menjadi ${roleLabel[role as Role] ?? role}` : ""}`,
  "member.remove": () => "Anggota dikeluarkan",
  "session.end": () => "Satu sesi sendiri diakhiri",
  "session.end_others": () => "Sesi lain milik sendiri diakhiri",
  "landing.publish": (id) => `Landing page #${id} diterbitkan`,
  "landing.unpublish": (id) => `Landing page #${id} disembunyikan`,
  "feed_token.create": (id) => `Kunci feed produk #${id} dibuat`,
  "feed_token.revoke": (id) => `Kunci feed produk #${id} dicabut`,
  "channel.create": (id) => `Channel #${id} dibuat`,
  "channel.revoke": (id) => `Channel #${id} dicabut`,
  "invite.create": (id, role) => `Undangan #${id} dikirim${role ? ` (${roleLabel[role as Role] ?? role})` : ""}`,
  "invite.revoke": (id) => `Undangan #${id} dibatalkan`,
  "invite.accept": (id, role) => `Undangan #${id} diterima${role ? ` (${roleLabel[role as Role] ?? role})` : ""}`,
  "session.revoke": () => "Sesi anggota dicabut",
  "menu.save": (menu) => `Menu ${menu} disimpan`,
  "menu.reset": (menu) => `Menu ${menu} dikembalikan ke otomatis`,
  "review.shown": (id) => `Ulasan #${id} ditampilkan`,
  "review.hidden": (id) => `Ulasan #${id} disembunyikan`,
  "review.waiting": (id) => `Ulasan #${id} kembali menunggu`,
  "review.reply": (id) => `Ulasan #${id} dibalas`,
  "review.auto": (on) => (on === "on" ? "Ulasan baru langsung tampil" : "Ulasan baru menunggu persetujuan"),
  "logs.list": () => "Log dibaca (daftar)",
  "logs.read": () => "Log dibaca (detail)",
};
export const auditAction = (code: string) => {
  const [verb, id, arg] = code.split(":");
  const fn = AUDIT_VERB[verb!];
  // The Audit list redacts the id for some codes ("menu.save" alone): the sentence then leaves it out.
  return fn ? fn(id, arg).replace(/ #?undefined\b/, "") : code;
};
