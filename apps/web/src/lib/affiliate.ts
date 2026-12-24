import { bpsPercent } from "@/lib/billing";
import type { Tone } from "@/lib/status";
import type { CommissionFilter } from "@bukalaris/db";

// Indonesian display labels and tones for the seller-run affiliate programme (T-110).
export const membershipStatusLabel: Record<string, string> = {
  pending: "Menunggu persetujuan",
  active: "Aktif",
  rejected: "Ditolak",
  suspended: "Ditangguhkan",
};
export const membershipStatusTone: Record<string, Tone> = {
  pending: "warning",
  active: "success",
  rejected: "outline",
  suspended: "destructive",
};

export const commissionStatusLabel: Record<string, string> = {
  pending: "Belum siap dibayar",
  void: "Batal",
  payable: "Siap dibayar",
  paid: "Sudah dibayar toko",
  confirmed: "Dikonfirmasi",
  disputed: "Disengketakan",
};
/** The same states as the affiliate reads them in the portal: only the last one is their own act. */
export const portalCommissionLabel: Record<string, string> = { ...commissionStatusLabel, confirmed: "Sudah kamu terima" };
export const commissionStatusTone: Record<string, Tone> = {
  pending: "secondary",
  void: "outline",
  payable: "warning",
  paid: "default",
  confirmed: "success",
  disputed: "destructive",
};

export const affiliateAccountStatusLabel: Record<string, string> = {
  pending: "Menunggu",
  active: "Aktif",
  rejected: "Ditolak",
  suspended: "Ditangguhkan",
  closed: "Ditutup",
};
export const affiliateAccountStatusTone: Record<string, Tone> = {
  pending: "warning",
  active: "success",
  rejected: "outline",
  suspended: "destructive",
  closed: "outline",
};

export const offerStatusLabel: Record<string, string> = {
  active: "Aktif",
  paused: "Dijeda (dikecualikan)",
  withdrawn: "Ditarik (dikecualikan)",
};
export const offerStatusTone: Record<string, Tone> = {
  active: "success",
  paused: "warning",
  withdrawn: "outline",
};

export const paymentMethodLabel: Record<string, string> = {
  bank_transfer: "Transfer bank",
};

export const responseOutcomeLabel: Record<string, string> = {
  confirmed: "Dikonfirmasi",
  disputed: "Disengketakan",
};
export const portalOutcomeLabel: Record<string, string> = { ...responseOutcomeLabel, confirmed: portalCommissionLabel.confirmed! };
export const responseOutcomeTone: Record<string, Tone> = {
  confirmed: "success",
  disputed: "destructive",
};

export const rateLabel = (bps: number | null) => (bps === null ? "—" : bpsPercent(bps));

/** Convert a seller-typed percentage string (e.g. "10" or "7.5" or "7,5") to basis points. */
export function parsePercentToBps(raw: string): number | null {
  const cleaned = raw.trim().replace(",", ".");
  if (!cleaned) return null;
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  return Math.round(Number(cleaned) * 100);
}

/** Format current time (shifted back 1 minute to stay safely <= now()) as a WIB `datetime-local` input default. */
export function defaultWibDateTimeInput(now = new Date()): string {
  const wib = new Date(now.getTime() - 60_000 + 7 * 3_600_000);
  return wib.toISOString().slice(0, 16);
}

/** Parse a `datetime-local` value typed in WIB ("YYYY-MM-DDTHH:mm") into a Date. */
export function parseWibDateTime(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed}:00+07:00`
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)
      ? `${trimmed}+07:00`
      : trimmed;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Plain-Indonesian disclosure required on application screens and statements (ADR-0015 decision 8). */
export const SELLER_PAYS_DISCLOSURE = "Komisi ditanggung dan dibayarkan langsung oleh penjual toko. Bukalaris tidak memegang, menjamin atau menalanginya.";

const PORTAL = "/affiliate";
/** Where a sign-in goes: an internal path of the affiliate portal, else the portal home (no open redirect, no cross-surface hop). A query stays only when it is made of plain filter values. */
export function affiliateNext(raw: unknown): string {
  const [, path, query] = (typeof raw === "string" && /^(\/affiliate(?:\/[a-z0-9/-]*)?)(?:\?(.*))?$/.exec(raw)) || [];
  return path ? (query && /^[a-z0-9=&_-]+$/.test(query) ? `${path}?${query}` : path) : PORTAL;
}
/** `path` carrying the destination of the sign-in after it; the portal home needs none. */
export const withNext = (path: string, next: string) => (next === PORTAL ? path : `${path}${path.includes("?") ? "&" : "?"}next=${encodeURIComponent(next)}`);
/** The page behind a seller's recruiting link, and the store it names. */
export const joinPath = (slug: string) => `${PORTAL}/join/${slug}`;
export const joinSlug = (path: string) => /^\/affiliate\/join\/([a-z0-9-]+)$/.exec(path)?.[1];

/** The ledger filter as the address holds it, read the same by the page and by the CSV; a value that is none of the known shapes is no filter. */
export function ledgerFilter(get: (key: string) => unknown): CommissionFilter {
  const status = get("status"), store = get("toko"), month = get("bulan");
  return {
    status: typeof status === "string" && Object.hasOwn(commissionStatusLabel, status) ? (status as CommissionFilter["status"]) : undefined,
    storeId: typeof store === "string" && /^[1-9][0-9]{0,14}$/.test(store) ? Number(store) : undefined,
    month: typeof month === "string" && /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month) ? month : undefined,
  };
}
export const ledgerHref = (f: CommissionFilter, extra: Record<string, string> = {}, path = "/affiliate/commissions") => {
  const query = new URLSearchParams({ ...(f.status && { status: f.status }), ...(f.storeId && { toko: String(f.storeId) }), ...(f.month && { bulan: f.month }), ...extra });
  return query.size ? `${path}?${query}` : path;
};
