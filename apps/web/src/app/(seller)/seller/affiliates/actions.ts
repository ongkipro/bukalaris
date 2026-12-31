"use server";

import { parsePercentToBps, parseWibDateTime } from "@/lib/affiliate";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { savedAt, userError, withError } from "@/lib/errors";
import {
  acceptAffiliateProgrammeTerms,
  blockAffiliate,
  DomainError,
  optInProduct,
  recordAffiliateCorrection,
  recordAffiliatePayment,
  reverseAffiliatePayment,
  reviewMembership,
  saveAffiliatePolicy,
  setOfferRate,
  setOfferStatus,
  unblockAffiliate,
} from "@bukalaris/db";
import type { KeepFormState } from "@/components/keep-form";
import { redirect } from "next/navigation";

const PAGE = "/seller/affiliates";
const PROGRAM = `${PAGE}?tab=program`;
const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const posInt = (raw: string, message: string) => {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n <= 0) throw new DomainError("invalid", message);
  return n;
};
const detailPath = (affiliateId: number) => `${PAGE}/${affiliateId}`;
const tabSaved = (tab: "afiliator" | "program", section: string, saved: string) =>
  `${PAGE}?tab=${tab}&saved=${saved}&t=${Date.now().toString(36)}#${section}`;

async function run(targetPage: string, done: (saved: string) => string, op: () => Promise<string>) {
  let target: string;
  try {
    target = done(await op());
  } catch (err) {
    target = withError(targetPage, userError(err));
  }
  redirect(target);
}

/** The same for a `KeepForm`: the refusal is answered in the form, which keeps what was typed. */
async function keep(done: (saved: string) => string, op: () => Promise<string>): Promise<KeepFormState> {
  let target: string;
  try {
    target = done(await op());
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(target);
}

export async function acceptAffiliateTermsAction(f: FormData) {
  await requirePortalCsrf(f, PROGRAM);
  const scope = await sellerScope();
  await run(PROGRAM, (s) => tabSaved("program", "aff-terms-heading", s), async () => {
    await acceptAffiliateProgrammeTerms(scope, { version: text(f, "version"), agreed: f.get("agreed") === "on" });
    return "terms";
  });
}

export async function saveAffiliatePolicyAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, PROGRAM);
  const scope = await sellerScope();
  return keep((s) => tabSaved("program", "aff-policy-heading", s), async () => {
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

export async function optInOfferAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, PROGRAM);
  const scope = await sellerScope();
  return keep((s) => tabSaved("program", "aff-offers-heading", s), async () => {
    const productId = posInt(text(f, "productId"), "Pilih produk terlebih dahulu.");
    const bps = parsePercentToBps(text(f, "ratePercent"));
    if (bps !== null && Number.isNaN(bps)) throw new DomainError("invalid", "Isi tarif komisi dalam persen (misal 12 atau 7,5) atau kosongkan untuk tarif standar.");
    await optInProduct(scope, { productId, rateBps: bps });
    return "offer_saved";
  });
}

export async function setOfferRateAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, PROGRAM);
  const scope = await sellerScope();
  return keep((s) => tabSaved("program", "aff-offers-heading", s), async () => {
    const offerId = posInt(text(f, "offerId"), "Penawaran tidak valid.");
    const bps = parsePercentToBps(text(f, "ratePercent"));
    if (bps !== null && Number.isNaN(bps)) throw new DomainError("invalid", "Isi tarif komisi dalam persen atau kosongkan untuk tarif standar.");
    await setOfferRate(scope, { offerId, rateBps: bps });
    return "offer_rate";
  });
}

export async function setOfferStatusAction(f: FormData) {
  await requirePortalCsrf(f, PROGRAM);
  const scope = await sellerScope();
  await run(PROGRAM, (s) => tabSaved("program", "aff-offers-heading", s), async () => {
    const offerId = posInt(text(f, "offerId"), "Penawaran tidak valid.");
    const status = text(f, "status");
    if (status !== "active" && status !== "paused" && status !== "withdrawn") throw new DomainError("invalid", "Status penawaran tidak valid.");
    await setOfferStatus(scope, { offerId, status });
    return "offer_status";
  });
}

/** T-214: keeps one affiliate away from this store only, also from applying again. What was earned stays owed. */
export async function blockAffiliateAction(affiliateId: number, f: FormData) {
  const back = `${PAGE}?tab=afiliator`;
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, (s) => tabSaved("afiliator", "aff-members-heading", s), async () => {
    await blockAffiliate(scope, { affiliateId, reason: text(f, "reason") });
    return "member_blocked";
  });
}

export async function unblockAffiliateAction(affiliateId: number, f: FormData) {
  const back = `${PAGE}?tab=afiliator`;
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, (s) => tabSaved("afiliator", "aff-members-heading", s), async () => {
    await unblockAffiliate(scope, affiliateId);
    return "member_unblocked";
  });
}

export async function decideMembershipAction(membershipId: number, to: "active" | "rejected" | "suspended", f: FormData) {
  const back = `${PAGE}?tab=afiliator`;
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, (s) => tabSaved("afiliator", "aff-members-heading", s), async () => {
    if (!Number.isSafeInteger(membershipId) || membershipId <= 0) throw new DomainError("invalid", "Pengajuan tidak valid.");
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

export async function recordPaymentAction(affiliateId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  const page = detailPath(affiliateId);
  await requirePortalCsrf(f, page);
  const scope = await sellerScope();
  try {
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
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt(page, "seller-payments-heading", "payment_recorded"));
}

export async function recordCorrectionAction(affiliateId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  const page = detailPath(affiliateId);
  await requirePortalCsrf(f, page);
  const scope = await sellerScope();
  return keep((s) => savedAt(page, "record-correction-heading", s), async () => {
    const rawAmount = Number(text(f, "amountIdr"));
    if (!Number.isSafeInteger(rawAmount) || rawAmount === 0) throw new DomainError("invalid", "Isi nominal koreksi dalam Rupiah bulat (bukan nol).");
    const direction = text(f, "direction");
    const amountIdr = direction === "deduct" ? -Math.abs(rawAmount) : direction === "add" ? Math.abs(rawAmount) : rawAmount;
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

export async function reversePaymentByIdAction(affiliateId: number, paymentId: number, f: FormData) {
  const page = detailPath(affiliateId);
  await requirePortalCsrf(f, page);
  const scope = await sellerScope();
  await run(page, (s) => savedAt(page, "seller-payments-heading", s), async () => {
    if (!Number.isSafeInteger(paymentId) || paymentId <= 0) throw new DomainError("invalid", "Pembayaran tidak valid.");
    await reverseAffiliatePayment(scope, { paymentId, reason: text(f, "reason") });
    return "payment_reversed";
  });
}
