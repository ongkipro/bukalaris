import { bpsPercent } from "@/lib/billing";
import type { Tone } from "@/lib/status";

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
  pending: "Menunggu kirim/tahan",
  void: "Batal",
  payable: "Siap dibayar",
  paid: "Sudah dicatat bayar",
  confirmed: "Dikonfirmasi",
  disputed: "Disengketakan",
};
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
  confirmed: "Dikonfirmasi diterima",
  disputed: "Disengketakan",
};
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
export const SELLER_PAYS_DISCLOSURE =
  "Komisi afiliasi merupakan kewajiban dan dibayarkan langsung oleh penjual toko di luar Bukalaris. Bukalaris hanya mencatat transaksi dan pembayaran yang dilaporkan, serta tidak memegang, menjamin, atau menalangi dana komisi.";
