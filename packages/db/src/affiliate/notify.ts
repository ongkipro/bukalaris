import { sql } from "drizzle-orm";
import type { Tx } from "../client.ts";
import { AUTO_NOTE } from "../ops/jobs/mail-html.ts";
import { rupiah } from "../ops/jobs/notify.ts";
import { surfaceOriginsFromEnv } from "../platform/host.ts";
import { requireMailConfiguration } from "../platform/mail-transport.ts";
import type { SellerScope } from "../platform/scoped.ts";

// The two mails a store's action sends its affiliate (T-182, C61): a decided membership and a recorded payment. `affiliate_notify()` (migration 0049) finds the
// address itself, so the store side never holds it, and writes one mail per event in the transaction of the change. The reason a seller typed is not in
// the mail, only in the portal: the platform mails no seller's free text beyond the store name.

type AffiliateEvent = { kind: "membership"; id: number; to: "active" | "rejected" | "suspended" } | { kind: "payment"; id: number; amountIdr: number };

const DECIDED = {
  active: { subject: "Kamu sudah jadi afiliator di @", text: "Kamu sudah jadi afiliator di @. Buat link promosimu di portal afiliasi:", path: () => "/affiliate/links" },
  rejected: { subject: "Pengajuan afiliasi ke @ ditolak", text: "@ menolak pengajuan afiliasimu. Alasannya ada di portal afiliasi:", path: (id: number) => `/affiliate?panel=toko-${id}` },
  suspended: { subject: "Keanggotaan afiliasi di @ ditangguhkan", text: "@ menangguhkan keanggotaan afiliasimu. Komisi yang sudah tercatat tetap ada. Alasannya ada di portal afiliasi:", path: (id: number) => `/affiliate?panel=toko-${id}` },
} as const;

export async function notifyAffiliate(tx: Tx, scope: SellerScope, e: AffiliateEvent): Promise<void> {
  requireMailConfiguration();
  // The database refuses a subject with control characters or over 300 long; a store name must never stop a decision or a payment record.
  const storeName = scope.storeName.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim().slice(0, 100);
  const copy =
    e.kind === "membership"
      ? { ...DECIDED[e.to], path: DECIDED[e.to].path(e.id) }
      : { subject: "Pembayaran komisi dari @ perlu dikonfirmasi", text: `@ mencatat pembayaran komisi ${rupiah(e.amountIdr)}. Cek rekeningmu. Kalau uangnya sudah masuk, konfirmasi di portal afiliasi. Kalau belum, laporkan di sana juga:`, path: "/affiliate" };
  const named = (text: string) => text.replaceAll("@", () => storeName);
  const text = [named(copy.text), `${surfaceOriginsFromEnv(process.env).affiliateOrigin}${copy.path}`, "", AUTO_NOTE].join("\n");
  await tx.execute(sql`select public.affiliate_notify(${e.kind}, ${e.id}::bigint, ${named(copy.subject)}, ${text}, null)`);
}
