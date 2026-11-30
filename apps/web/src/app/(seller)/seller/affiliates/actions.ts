"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import {
  acceptAffiliateProgrammeTerms,
  blockAffiliate,
  DomainError,
  jakartaInstant,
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
import { run, text } from "../_run";

// SC-30, SC-35 to SC-37 (T-110). The store always comes from the seller scope (membership), never from the form; every capability, rate bound, state
// move and money rule is checked by the service and the database. These actions only turn form fields into the service input.

const PROGRAMME = "/seller/affiliates";
const MEMBERS = "/seller/affiliates/members";
const statementOf = (affiliateId: number) => `/seller/affiliates/statement/${affiliateId}`;
const done = (back: string, key: string) => () => `${back}?saved=${key}`;

const id = (f: FormData, k: string) => {
  const v = text(f, k);
  return /^[0-9]{1,15}$/.test(v) ? Number(v) : NaN;
};
/** A percentage as typed ("10", "12,5") → basis points; empty → null (the store default). */
function rate(f: FormData, k: string): number | null {
  const v = text(f, k).trim().replace(",", ".");
  if (v === "") return null;
  if (!/^[0-9]{1,3}(\.[0-9]{1,2})?$/.test(v)) throw new DomainError("bad_rate", "Isi tarif komisi dalam persen, misalnya 10 atau 12,5.");
  return Math.round(Number(v) * 100);
}
/** Rupiah as typed ("Rp 12.000", "12000") → integer IDR. */
function rupiahInput(f: FormData, k: string): number {
  const v = text(f, k).replace(/^\s*Rp\s*/i, "").replace(/[.\s]/g, "");
  if (!/^[0-9]{1,15}$/.test(v)) throw new DomainError("bad_amount", "Isi jumlah dalam rupiah tanpa desimal, misalnya 125000.");
  return Number(v);
}

export async function acceptTermsAction(f: FormData) {
  await requirePortalCsrf(f, PROGRAMME);
  const scope = await sellerScope();
  await run(PROGRAMME, done(PROGRAMME, "terms"), () => acceptAffiliateProgrammeTerms(scope, { version: text(f, "version"), agreed: f.get("agreed") === "on" }));
}

export async function savePolicyAction(f: FormData) {
  await requirePortalCsrf(f, PROGRAMME);
  const scope = await sellerScope();
  await run(PROGRAMME, done(PROGRAMME, "policy"), async () => {
    const participation = text(f, "participation") === "open" ? "open" : "closed";
    await saveAffiliatePolicy(scope, { participation, defaultRateBps: rate(f, "defaultRate"), autoApprove: f.get("autoApprove") === "on" });
  });
}

/** A per-product rule (D-38 B): an override rate, or an exclusion (the offer row then exists only to earn nothing). */
export async function productRuleAction(f: FormData) {
  await requirePortalCsrf(f, PROGRAMME);
  const scope = await sellerScope();
  await run(PROGRAMME, done(PROGRAMME, "offer"), async () => {
    const exclude = text(f, "mode") === "exclude";
    const rateBps = exclude ? null : rate(f, "rate");
    if (!exclude && rateBps === null) throw new DomainError("bad_rate", "Isi tarif khusus untuk produk ini, atau pilih kecualikan.");
    const offerId = await optInProduct(scope, { productId: id(f, "productId"), rateBps });
    if (exclude) await setOfferStatus(scope, { offerId, status: "withdrawn" });
  });
}

export async function offerRateAction(f: FormData) {
  await requirePortalCsrf(f, PROGRAMME);
  const scope = await sellerScope();
  await run(PROGRAMME, done(PROGRAMME, "offer"), () => setOfferRate(scope, { offerId: id(f, "offerId"), rateBps: rate(f, "rate") }));
}

export async function offerStatusAction(f: FormData) {
  await requirePortalCsrf(f, PROGRAMME);
  const scope = await sellerScope();
  const status = text(f, "status") === "active" ? "active" : "withdrawn";
  await run(PROGRAMME, done(PROGRAMME, "offer"), () => setOfferStatus(scope, { offerId: id(f, "offerId"), status }));
}

export async function blockAction(f: FormData) {
  await requirePortalCsrf(f, PROGRAMME);
  const scope = await sellerScope();
  await run(PROGRAMME, done(PROGRAMME, "block"), () => blockAffiliate(scope, { affiliateId: id(f, "affiliateId"), reason: text(f, "reason") }));
}

export async function unblockAction(f: FormData) {
  await requirePortalCsrf(f, PROGRAMME);
  const scope = await sellerScope();
  await run(PROGRAMME, done(PROGRAMME, "unblock"), () => unblockAffiliate(scope, id(f, "affiliateId")));
}

export async function reviewAction(f: FormData) {
  await requirePortalCsrf(f, MEMBERS);
  const scope = await sellerScope();
  const to = text(f, "to");
  await run(MEMBERS, done(MEMBERS, to), async () => {
    if (to === "active") return reviewMembership(scope, { membershipId: id(f, "membershipId"), to });
    if (to === "rejected" || to === "suspended") return reviewMembership(scope, { membershipId: id(f, "membershipId"), to, reason: text(f, "reason") });
    throw new DomainError("bad_action", "Aksi tidak dikenal.");
  });
}

/** Decision 5: the commissions this transfer covers and the typed bank data. The database re-checks the amount against the covered items at COMMIT. */
export async function recordPaymentAction(f: FormData) {
  const affiliateId = id(f, "affiliateId");
  const back = statementOf(affiliateId);
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, done(back, "payment"), () =>
    recordAffiliatePayment(scope, {
      affiliateId,
      commissionIds: f.getAll("commissionId").map((v) => Number(v)),
      amountIdr: rupiahInput(f, "amountIdr"),
      method: "bank_transfer",
      payerBankCode: text(f, "payerBankCode"),
      payerAccountName: text(f, "payerAccountName"),
      payeeBankCode: text(f, "payeeBankCode"),
      payeeAccountNumber: text(f, "payeeAccountNumber").replace(/[\s-]/g, ""),
      bankReference: text(f, "bankReference"),
      transferredAt: jakartaInstant(text(f, "transferredAt")),
    }),
  );
}

export async function correctionAction(f: FormData) {
  const affiliateId = id(f, "affiliateId");
  const back = statementOf(affiliateId);
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, done(back, "correction"), async () => {
    const amount = rupiahInput(f, "amountIdr");
    const commission = text(f, "commissionId");
    await recordAffiliateCorrection(scope, {
      affiliateId,
      amountIdr: text(f, "direction") === "add" ? amount : -amount,
      reason: text(f, "reason"),
      ...(commission ? { commissionId: Number(commission) } : {}),
    });
  });
}

export async function reversePaymentAction(f: FormData) {
  const affiliateId = id(f, "affiliateId");
  const back = statementOf(affiliateId);
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, done(back, "reversal"), () => reverseAffiliatePayment(scope, { paymentId: id(f, "paymentId"), reason: text(f, "reason") }));
}
