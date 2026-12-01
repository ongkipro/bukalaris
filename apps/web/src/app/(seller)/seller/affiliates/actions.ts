"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { parsePercentToBps, parseWibDateTime } from "@/lib/affiliate";
import { sellerScope } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import {
  acceptAffiliateProgrammeTerms,
  DomainError,
  optInProduct,
  recordAffiliateCorrection,
  recordAffiliatePayment,
  reverseAffiliatePayment,
  reviewMembership,
  saveAffiliatePolicy,
  setOfferRate,
  setOfferStatus,
} from "@bukalaris/db";
import { redirect } from "next/navigation";

const PAGE = "/seller/affiliates";
const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const posInt = (raw: string, message: string) => {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n <= 0) throw new DomainError("invalid", message);
  return n;
};
const detailPath = (affiliateId: number) => `${PAGE}/${affiliateId}`;

async function run(targetPage: string, op: () => Promise<string>) {
  let target: string;
  try {
    target = `${targetPage}?saved=${await op()}`;
  } catch (err) {
    target = withError(targetPage, userError(err));
  }
  redirect(target);
}

export async function acceptAffiliateTermsAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, async () => {
    await acceptAffiliateProgrammeTerms(scope, { version: text(f, "version"), agreed: f.get("agreed") === "on" });
    return "terms";
  });
}

export async function saveAffiliatePolicyAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, async () => {
    const participation = text(f, "participation") === "open" ? "open" : "closed";
    const bps = parsePercentToBps(text(f, "defaultRatePercent"));
    if (bps !== null && Number.isNaN(bps)) throw new DomainError("invalid", "Isi tarif komisi dalam persen (misal 10 atau 7,5).");
    await saveAffiliatePolicy(scope, {
      participation,
      defaultRateBps: bps,
      autoApprove: f.get("autoApprove") === "on",
    });
    return "policy";
  });
}

export async function optInOfferAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, async () => {
    const productId = posInt(text(f, "productId"), "Pilih produk terlebih dahulu.");
    const bps = parsePercentToBps(text(f, "ratePercent"));
    if (bps !== null && Number.isNaN(bps)) throw new DomainError("invalid", "Isi tarif komisi dalam persen (misal 12 atau 7,5) atau kosongkan untuk tarif standar.");
    await optInProduct(scope, { productId, rateBps: bps });
    return "offer_saved";
  });
}

export async function setOfferRateAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, async () => {
    const offerId = posInt(text(f, "offerId"), "Penawaran tidak valid.");
    const bps = parsePercentToBps(text(f, "ratePercent"));
    if (bps !== null && Number.isNaN(bps)) throw new DomainError("invalid", "Isi tarif komisi dalam persen atau kosongkan untuk tarif standar.");
    await setOfferRate(scope, { offerId, rateBps: bps });
    return "offer_rate";
  });
}

export async function setOfferStatusAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, async () => {
    const offerId = posInt(text(f, "offerId"), "Penawaran tidak valid.");
    const status = text(f, "status");
    if (status !== "active" && status !== "paused" && status !== "withdrawn") throw new DomainError("invalid", "Status penawaran tidak valid.");
    await setOfferStatus(scope, { offerId, status });
    return "offer_status";
  });
}

export async function reviewMembershipAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, async () => {
    const membershipId = posInt(text(f, "membershipId"), "Pengajuan tidak valid.");
    const to = text(f, "to");
    if (to === "active") {
      await reviewMembership(scope, { membershipId, to });
      return "member_active";
    }
    if (to === "rejected" || to === "suspended") {
      await reviewMembership(scope, { membershipId, to, reason: text(f, "reason") });
      return to === "rejected" ? "member_rejected" : "member_suspended";
    }
    throw new DomainError("invalid", "Tindakan keanggotaan tidak valid.");
  });
}

export async function recordPaymentAction(affiliateId: number, f: FormData) {
  const page = detailPath(affiliateId);
  await requirePortalCsrf(f, page);
  const scope = await sellerScope();
  await run(page, async () => {
    const rawIds = f.getAll("commissionId").map((v) => Number(String(v)));
    const commissionIds = rawIds.filter((n) => Number.isSafeInteger(n) && n > 0);
    if (commissionIds.length === 0) throw new DomainError("invalid", "Pilih minimal satu komisi yang siap dibayar.");
    const amountIdr = posInt(text(f, "amountIdr"), "Isi jumlah pembayaran dalam Rupiah bulat positif.");
    const transferredAt = parseWibDateTime(text(f, "transferredAt"));
    if (!transferredAt) throw new DomainError("invalid", "Isi tanggal dan waktu transfer yang valid.");
    await recordAffiliatePayment(scope, {
      affiliateId,
      commissionIds,
      amountIdr,
      method: "bank_transfer",
      payerBankCode: text(f, "payerBankCode"),
      payerAccountName: text(f, "payerAccountName"),
      payeeBankCode: text(f, "payeeBankCode"),
      payeeAccountNumber: text(f, "payeeAccountNumber"),
      bankReference: text(f, "bankReference"),
      transferredAt,
    });
    return "payment_recorded";
  });
}

export async function recordCorrectionAction(affiliateId: number, f: FormData) {
  const page = detailPath(affiliateId);
  await requirePortalCsrf(f, page);
  const scope = await sellerScope();
  await run(page, async () => {
    const amountIdr = Number(text(f, "amountIdr"));
    if (!Number.isSafeInteger(amountIdr) || amountIdr === 0) throw new DomainError("invalid", "Isi nominal koreksi dalam Rupiah bulat (positif atau negatif, bukan nol).");
    const rawCommissionId = text(f, "commissionId").trim();
    const commissionId = rawCommissionId ? posInt(rawCommissionId, "Komisi rujukan tidak valid.") : undefined;
    await recordAffiliateCorrection(scope, {
      affiliateId,
      amountIdr,
      reason: text(f, "reason"),
      ...(commissionId ? { commissionId } : {}),
    });
    return "correction_recorded";
  });
}

export async function reversePaymentAction(affiliateId: number, f: FormData) {
  const page = detailPath(affiliateId);
  await requirePortalCsrf(f, page);
  const scope = await sellerScope();
  await run(page, async () => {
    const paymentId = posInt(text(f, "paymentId"), "Pembayaran tidak valid.");
    await reverseAffiliatePayment(scope, { paymentId, reason: text(f, "reason") });
    return "payment_reversed";
  });
}
