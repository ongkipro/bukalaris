import { and, eq } from "drizzle-orm";
import type { Tx } from "../client.ts";
import { dbMailer } from "../platform/accounts.ts";
import { rupiah } from "../ops/jobs/notify.ts";
import { surfaceOriginsFromEnv } from "../platform/host.ts";
import { membership, user } from "../schema.ts";
import { lastDay } from "./period.ts";
import { subscriptionNotice } from "./schema-billing.ts";

// Automated dunning (UX-18, BILL-7): the SCHEDULE and the MESSAGE INTENTS only. A message is an intent in the durable mail outbox (`mail_enqueue`,
// T-73); real delivery needs the approved provider and sender (PR-21/Q-16), so nothing here, and nothing in the UI, ever says a reminder was
// "sent": the only claim is "queued". Each notice is unique per store, kind and reference (a replayed cycle sends nothing twice) and is
// written in the same transaction as the mail intent, so a failed enqueue leaves no notice and the next run retries.

export type DunningKind = (typeof subscriptionNotice.$inferInsert)["kind"];

const wib = (at: Date) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "long", year: "numeric" }).format(at);

export type DunningContext = { storeName: string; trialEndsAt: Date; pastDueAt?: Date | null; graceEndsAt?: Date | null; invoice?: { number: string; totalIdr: number; periodStart: string; periodEnd: string } | null };

export function dunningMessage(kind: DunningKind, c: DunningContext): { subject: string; text: string } {
  const link = `${surfaceOriginsFromEnv().appOrigin}/seller/billing`;
  const tail = `\n\nLihat tagihan dan cara bayarnya: ${link}\n\nData dan tokomu tetap aman.`;
  switch (kind) {
    case "trial_ending":
      return { subject: `Masa coba ${c.storeName} berakhir ${wib(c.trialEndsAt)}`, text: `Masa coba toko ${c.storeName} berakhir pada ${wib(c.trialEndsAt)}. Supaya Seller Admin tetap bisa dipakai penuh, bayar langganannya sebelum tanggal itu.${tail}` };
    case "invoice_ready":
      return { subject: `Tagihan langganan ${c.storeName} ${c.invoice?.number ?? ""}`.trim(), text: `Tagihan langganan toko ${c.storeName} sudah bisa dibayar.\n\nNomor tagihan: ${c.invoice?.number ?? ""}\nPeriode: ${c.invoice ? `${wib(new Date(c.invoice.periodStart))} sampai ${wib(new Date(lastDay(c.invoice.periodEnd)))}` : ""}\nJumlah: ${rupiah(c.invoice?.totalIdr ?? 0)}${tail}` };
    case "past_due":
      return { subject: `Langganan ${c.storeName} belum dibayar`, text: `Langganan toko ${c.storeName} sudah lewat masa aktifnya. Seller Admin masih bisa dipakai penuh sampai ${c.graceEndsAt ? wib(c.graceEndsAt) : "masa tenggangnya habis"}. Setelah itu cuma bisa dilihat sampai langganannya dibayar. Tokomu tetap buka dan pembeli tetap bisa belanja.${tail}` };
    case "grace_ending":
      return { subject: `Masa tenggang ${c.storeName} segera berakhir`, text: `Masa tenggang langganan toko ${c.storeName} berakhir ${c.graceEndsAt ? wib(c.graceEndsAt) : ""}. Setelah itu Seller Admin cuma bisa dilihat sampai langganannya dibayar.${tail}` };
    case "suspended":
      return { subject: `Langganan ${c.storeName} habis`, text: `Masa tenggang langganan toko ${c.storeName} sudah berakhir. Seller Admin sekarang cuma bisa dilihat. Tokomu tetap buka, pembeli tetap bisa belanja, dan kamu bisa bayar kapan saja.${tail}` };
    case "reminder":
      return { subject: `Pengingat: tagihan ${c.invoice?.number ?? ""} belum dibayar`, text: `Tagihan ${c.invoice?.number ?? ""} untuk toko ${c.storeName} sebesar ${rupiah(c.invoice?.totalIdr ?? 0)} belum dibayar. Kalau sudah transfer, kabari kami lewat halaman tagihannya.${tail}` };
  }
}

/** To the owners when the team recorded their bank transfer. The date is the one on the bank statement, as the team confirmed it. */
export function transferRecordedMail(c: { storeName: string; invoice: { id: string; number: string; totalIdr: number }; transferDate: string; activeUntil: Date }): { subject: string; text: string } {
  return {
    subject: `Pembayaran langganan ${c.storeName} sudah dicatat`,
    text: `Transfer ${rupiah(c.invoice.totalIdr)} tanggal ${wib(new Date(c.transferDate))} untuk tagihan ${c.invoice.number} sudah dicatat. Langganan toko ${c.storeName} aktif sampai ${wib(c.activeUntil)}.\n\nLihat tagihannya: ${surfaceOriginsFromEnv().appOrigin}/seller/billing/invoices/${c.invoice.id}`,
  };
}

/** T-205 (N-14): to the owners when the faktur of their paid invoice was recorded; its date reads as UTC midnight, the same day in WIB. Never the tax identity on it: the link asks for a sign-in. */
export function fakturRecordedMail(c: { storeName: string; invoice: { id: string; number: string }; fakturNumber: string; fakturDate: string }): { subject: string; text: string } {
  return {
    subject: `Faktur pajak untuk tagihan ${c.invoice.number} sudah ada`,
    text: `Faktur pajak untuk tagihan ${c.invoice.number}, toko ${c.storeName}, sudah kami catat.\n\nNomor faktur: ${c.fakturNumber}\nTanggal faktur: ${wib(new Date(c.fakturDate))}\n\nLihat tagihannya: ${surfaceOriginsFromEnv().appOrigin}/seller/billing/invoices/${c.invoice.id}`,
  };
}

/** T-204: the team's answer to "Saya sudah transfer" when it cannot be recorded (not on the statement, or the wrong amount), or when the invoice can no longer be paid. */
export function transferNotFoundMail(c: { storeName: string; invoice: { id: string; number: string }; reason: string; again: boolean }): { subject: string; text: string } {
  return {
    subject: c.again ? `Transfer untuk tagihan ${c.invoice.number} belum bisa dicatat` : `Kabar transfer tagihan ${c.invoice.number} sudah dijawab`,
    text: `${c.again ? `Transfer untuk tagihan ${c.invoice.number} belum bisa kami catat` : `Kami sudah mengecek kabar transfermu untuk tagihan ${c.invoice.number}`}, toko ${c.storeName}.\n\nCatatan tim: ${c.reason}\n\n${c.again ? "Ikuti catatan tim, lalu kabari lagi" : "Lihat tagihannya"}: ${surfaceOriginsFromEnv().appOrigin}/seller/billing/invoices/${c.invoice.id}`,
  };
}
/** To the owners when the team cancelled an unpaid invoice by hand. */
export function invoiceVoidedMail(c: { storeName: string; invoice: { number: string }; reason: string }): { subject: string; text: string } {
  return {
    subject: `Tagihan ${c.invoice.number} dibatalkan`,
    text: `Tagihan ${c.invoice.number} untuk toko ${c.storeName} dibatalkan. Jangan transfer untuk tagihan ini.\n\nAlasan: ${c.reason}\n\nLihat langgananmu: ${surfaceOriginsFromEnv().appOrigin}/seller/billing`,
  };
}
/** To the owners when a transfer that was recorded by mistake is taken back. */
export function transferCorrectedMail(c: { storeName: string; invoice: { number: string; totalIdr: number } }): { subject: string; text: string } {
  return {
    subject: `Catatan pembayaran ${c.storeName} dikoreksi`,
    text: `Pembayaran ${rupiah(c.invoice.totalIdr)} untuk tagihan ${c.invoice.number} ternyata salah dicatat, jadi kami batalkan. Masa aktif toko ${c.storeName} kembali seperti sebelum pembayaran itu dicatat.\n\nLihat langgananmu: ${surfaceOriginsFromEnv().appOrigin}/seller/billing`,
  };
}

/**
 * Queue one dunning notice for a store (the owners' addresses). Returns the number of recipients queued, or null when this
 * (store, kind, ref) notice already exists. Runs inside the caller's store transaction on the platform pool.
 */
export async function queueNotice(tx: Tx, input: { storeId: number; kind: DunningKind; ref: string; context: DunningContext }): Promise<number | null> {
  const owners = await tx
    .select({ email: user.email })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(eq(membership.storeId, input.storeId), eq(membership.role, "owner")));
  const [row] = await tx.insert(subscriptionNotice).values({ storeId: input.storeId, kind: input.kind, ref: input.ref, recipients: owners.length }).onConflictDoNothing().returning({ id: subscriptionNotice.id });
  if (!row) return null;
  const { subject, text } = dunningMessage(input.kind, input.context);
  const mailer = dbMailer(tx);
  for (const o of owners) await mailer.send({ to: o.email, subject, text });
  return owners.length;
}
