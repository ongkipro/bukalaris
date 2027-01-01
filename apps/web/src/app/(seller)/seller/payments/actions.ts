"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { savedAt, userError, withError } from "@/lib/errors";
import { stepUpWithCode } from "@/lib/step-up";
import { clientIp } from "@/lib/storefront";
import { acceptSellerTerms, addBankAccount, BANK_ACCOUNT_STEP_UP, cancelMengantarRequest, checkProviderNow, confirmPaymentByHand, DomainError, gatewayEnabled, issueSellerStepUp, MENGANTAR_REQUEST_PROOF, mengantarAccountRequest, PROVIDERS, reconnectMengantarAccount, removeBankAccount, removeProviderKey, requestMengantarAccount, saveProviderKey, sellerRequestPaymentCheck, setBankTransferSettings, setPaymentAccountDetails, setPaymentPreferences, wakeMengantarRequest, type Provider } from "@bukalaris/db";
import type { KeepFormState } from "@/components/keep-form";
import { redirect } from "next/navigation";
import { keep, text } from "../_run";
import { checkLabel } from "./labels";

// SC-32 provider accounts (T-104). The store comes from the seller scope, never from the form; the provider is one of two fixed values. A key
// change needs the owner's fresh second factor: the 6-digit code becomes a single-use proof bound to this session, the action and the provider,
// consumed by the service in the transaction that writes the key. The key itself never comes back: errors are DomainError messages only.

const PAGE = "/seller/payments";
function providerOf(f: FormData): Provider {
  const p = text(f, "provider");
  if (!(PROVIDERS as readonly string[]).includes(p)) throw new DomainError("invalid_provider", "Penyedia tidak dikenal.");
  if (p === "autolaris" && !gatewayEnabled()) throw new DomainError("gateway_disabled", "Gateway pembayaran sedang tidak aktif.");
  return p as Provider;
}
async function run(section: string | (() => string), op: () => Promise<string>) {
  const at = () => (typeof section === "function" ? section() : section);
  let target: string;
  try {
    const saved = await op();
    target = savedAt(PAGE, at(), saved);
  } catch (err) {
    target = withError(`${PAGE}?buka=${at()}`, userError(err));
  }
  redirect(target);
}

export async function saveProviderKeyAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  return keep((provider) => savedAt(PAGE, provider, "key"), async () => {
    const provider = providerOf(f);
    const proofId = await stepUpWithCode(scope, text(f, "code"), { action: "integrations.provider_key", subjectId: provider });
    await saveProviderKey(scope, { provider, environment: text(f, "environment"), apiKey: text(f, "apiKey"), proofId });
    return provider;
  });
}

export async function removeProviderKeyAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  let provider: Provider = "mengantar";
  await run(() => provider, async () => {
    provider = providerOf(f);
    const proofId = await stepUpWithCode(scope, text(f, "code"), { action: "integrations.provider_key", subjectId: provider });
    await removeProviderKey(scope, { provider, proofId });
    return "removed";
  });
}

// T-241 (ADR-0018): the web process saves what the owner asked for; the worker talks to Mengantar. The e-mail is the owner's own and never comes from the form.
export async function requestMengantarAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  return keep(() => savedAt(PAGE, "mengantar", "requested"), async () => {
    const proofId = await stepUpWithCode(scope, text(f, "code"), MENGANTAR_REQUEST_PROOF);
    await requestMengantarAccount(scope, { environment: text(f, "environment"), name: text(f, "name"), phone: text(f, "phone"), consent: f.get("consent") === "on", terms: f.get("terms") === "on", textVersion: Number(text(f, "textVersion")) }, proofId);
  });
}

/** One code, two single-use proofs while a key is stored: one gives up the stored key, the other asks for the current one. */
export async function reconnectMengantarAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  return keep(() => savedAt(PAGE, "mengantar", "reconnecting"), async () => {
    const requestProofId = await stepUpWithCode(scope, text(f, "code"), MENGANTAR_REQUEST_PROOF);
    // No second proof is left over when there is no key to give up.
    const keyProofId = (await mengantarAccountRequest(scope)).connected ? await issueSellerStepUp(scope, { action: "integrations.provider_key", subjectId: "mengantar" }) : "";
    await reconnectMengantarAccount(scope, { environment: text(f, "environment"), requestProofId, keyProofId });
  });
}

export async function cancelMengantarRequestAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run("mengantar", async () => {
    await cancelMengantarRequest(scope);
    return "request_cancelled";
  });
}

export async function wakeMengantarRequestAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run("mengantar", async () => {
    await wakeMengantarRequest(scope);
    return "request_woken";
  });
}

export async function checkProviderNowAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  let provider: Provider = "mengantar";
  await run(() => provider, async () => {
    provider = providerOf(f);
    const result = await checkProviderNow(scope, provider);
    if (!result.ok) throw new DomainError("check_failed", `Pengecekan gagal: ${checkLabel[result.code]}. Kunci tetap tersimpan; toko belum siap memakai akun ini sampai pengecekan berhasil.`);
    return "check";
  });
}

export async function savePaymentDetailsAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run("autolaris", async () => {
    await setPaymentAccountDetails(scope, {
      originAreaId: text(f, "originAreaId"),
      destinationAreaId: text(f, "destinationAreaId"),
      shipperEmail: text(f, "shipperEmail"),
      senderAddress: text(f, "senderAddress"),
      paymentOnlyConfirmed: f.get("paymentOnly") === "on",
    });
    return "details";
  });
}

// T-106: the seller's AutoLaris preferences (owner, `integrations.manage`) and, on the transactions screen, the manual confirmation and the
// status "check now" (owner, `finance.confirm_payment`). The store comes from the seller scope; the attempt id is checked by the service in that store.
export async function savePaymentPreferencesAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run("autolaris", async () => {
    await setPaymentPreferences(scope, {
      enabled: f.get("enabled") === "on",
      excludedChannels: f.getAll("excluded").map(String),
      feeBearer: text(f, "feeBearer"),
    });
    return "preferences";
  });
}

const TX_PAGE = "/seller/payments/transactions";
async function runTx(op: () => Promise<string>) {
  let target: string;
  try {
    target = `${TX_PAGE}?saved=${await op()}`;
  } catch (err) {
    target = withError(TX_PAGE, userError(err));
  }
  redirect(target);
}

export async function confirmPaymentAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, TX_PAGE);
  const scope = await sellerScope();
  return keep(() => `${TX_PAGE}?saved=confirmed`, () => confirmPaymentByHand(scope, { attemptId: text(f, "attemptId"), reason: text(f, "reason"), evidence: text(f, "evidence") }));
}

export async function sellerRecheckAction(f: FormData) {
  await requirePortalCsrf(f, TX_PAGE);
  const scope = await sellerScope();
  await runTx(async () => {
    await sellerRequestPaymentCheck(scope, text(f, "orderId"), { clientIp: await clientIp() });
    return "recheck";
  });
}

// T-113: the store's bank accounts for bank transfer. Listing and removing need the owner's fresh second factor (the code becomes a single-use
// proof bound to this session and the bank-account list, consumed in the write); the switch and the payment window do not move money.
export async function addBankAccountAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  return keep(() => savedAt(PAGE, "rekening", "bank_added"), async () => {
    const proofId = await stepUpWithCode(scope, text(f, "code"), BANK_ACCOUNT_STEP_UP);
    await addBankAccount(scope, { bankCode: text(f, "bankCode"), accountNumber: text(f, "accountNumber"), holderName: text(f, "holderName"), proofId });
  });
}
export async function removeBankAccountAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run("rekening", async () => {
    const proofId = await stepUpWithCode(scope, text(f, "code"), BANK_ACCOUNT_STEP_UP);
    await removeBankAccount(scope, { id: text(f, "id"), proofId });
    return "bank_removed";
  });
}
export async function saveBankTransferSettingsAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run("rekening", async () => {
    await setBankTransferSettings(scope, { enabled: f.get("enabled") === "on", paymentWindowHours: text(f, "paymentWindowHours"), uniqueCode: f.get("uniqueCode") === "on", revision: text(f, "revision") });
    return "bank_settings";
  });
}

// T-116: owner accepts the current versioned seller terms (append-only, audited). Required before saving a provider key or bank account.
export async function acceptSellerTermsAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run("syarat-penjual", async () => {
    await acceptSellerTerms(scope, { version: text(f, "version"), agreed: f.get("agreed") === "on" });
    return "terms_accepted";
  });
}
