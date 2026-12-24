"use server";

import type { KeepFormState } from "@/components/keep-form";
import { authForHost } from "@/lib/auth";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { listPublicStoreProducts, requireAffiliate } from "@/lib/context";
import { savedAt, userError, withError } from "@/lib/errors";
import { listReturn } from "@/lib/paging";
import { verifyAffiliateStepUp } from "@/lib/step-up";
import {
  applyToStore,
  createCode,
  createLink,
  db,
  DomainError,
  listOwnMemberships,
  renameLink,
  respondToAffiliatePayment,
  revokeCode,
  revokeLink,
  setOwnBankDetails,
} from "@bukalaris/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

const HOME = "/affiliate";
const LEDGER = "/affiliate/commissions";
const LINKS = "/affiliate/links";
const PROFILE = "/affiliate/profile";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const posInt = (raw: string, message: string) => {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n <= 0) throw new DomainError("invalid", message);
  return n;
};

async function run(targetPage: string, section: string, op: () => Promise<string>) {
  let target: string;
  try {
    target = savedAt(targetPage, section, await op());
  } catch (err) {
    target = withError(targetPage, userError(err));
  }
  redirect(target);
}

/** For a `KeepForm`: a refusal, that of the form protection included, goes back to the form, which stays open with what was typed; a save leads on. */
async function keep(targetPage: string, section: string, op: () => Promise<string>): Promise<KeepFormState> {
  let target: string;
  try {
    target = savedAt(targetPage, section, await op());
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(target);
}

/** The list a step was taken from, with its filter and page. */
const linksFrom = (back: unknown) => listReturn(back, LINKS, ["hari", "urut", "q", "toko", "tautan", "kode"]);
/** After an answer to a payment: the commission list it was given from, else the home. */
const answeredFrom = (back: unknown): [page: string, section: string] =>
  typeof back === "string" && back.startsWith(LEDGER) ? [listReturn(back, LEDGER, ["status", "toko", "bulan", "sebelum"]), "main"] : [HOME, "aff-history"];

export async function affiliateSignOut(csrfInput: unknown) {
  await requirePortalCsrf(csrfInput, "/affiliate/login");
  const h = await headers();
  await authForHost(h.get("host"))?.auth.api.signOut({ headers: h });
  redirect("/affiliate/login");
}

export async function applyToStoreAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  const { affiliate } = await requireAffiliate();
  return keep(HOME, "aff-stores-heading", async () => {
    await requirePortalCsrf(f);
    if (f.get("noticeAgreed") !== "on") {
      throw new DomainError("notice_required", "Centang dulu bahwa pemberitahuan afiliator sudah dibaca.");
    }
    const noticeVersion = posInt(text(f, "noticeVersion"), "Versi pemberitahuan tidak valid.");
    const storeId = posInt(text(f, "storeId"), "Pilih toko dulu.");
    const channels = text(f, "channels")
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
    const note = text(f, "note").trim();
    const res = await applyToStore(db(), affiliate.id, {
      storeId,
      noticeVersion,
      ...(note ? { note } : {}),
      ...(channels.length > 0 ? { channels } : {}),
    });
    return res.status === "active" ? "applied_active" : "applied_pending";
  });
}

export async function respondPaymentAction(f: FormData) {
  await requirePortalCsrf(f, HOME);
  const { affiliate } = await requireAffiliate();
  await run(...answeredFrom(f.get("back")), async () => {
    const paymentId = posInt(text(f, "paymentId"), "Pembayaran tidak valid.");
    const outcome = text(f, "outcome");
    if (outcome !== "confirmed" && outcome !== "disputed") throw new DomainError("invalid", "Tanggapan pembayaran tidak valid.");
    const reason = text(f, "reason").trim();
    await respondToAffiliatePayment(db(), affiliate.id, {
      paymentId,
      outcome,
      ...(reason ? { reason } : {}),
    });
    return outcome === "confirmed" ? "payment_confirmed" : "payment_disputed";
  });
}

export async function disputePaymentAction(paymentId: number, back: string, f: FormData) {
  await requirePortalCsrf(f, HOME);
  const { affiliate } = await requireAffiliate();
  await run(...answeredFrom(back), async () => {
    if (!Number.isSafeInteger(paymentId) || paymentId <= 0) throw new DomainError("invalid", "Pembayaran tidak valid.");
    const reason = text(f, "reason").trim();
    await respondToAffiliatePayment(db(), affiliate.id, {
      paymentId,
      outcome: "disputed",
      ...(reason ? { reason } : {}),
    });
    return "payment_disputed";
  });
}

export async function createLinkAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  const { affiliate } = await requireAffiliate();
  return keep(LINKS, "links-heading", async () => {
    await requirePortalCsrf(f);
    // One field names both: the store, or the store and one of its products.
    const [rawStore = "", rawProduct = ""] = text(f, "target").split("-");
    const storeId = posInt(rawStore, "Pilih tujuan tautan dulu.");
    const memberships = await listOwnMemberships(db(), affiliate.id);
    const active = memberships.some((m) => m.storeId === storeId && m.status === "active");
    if (!active) throw new DomainError("not_member", "Tautan hanya bisa dibuat untuk toko yang sudah menyetujui.");
    const productId = rawProduct ? posInt(rawProduct, "Produk tidak valid.") : null;
    if (productId && !(await listPublicStoreProducts(storeId)).some((p) => p.productId === productId)) throw new DomainError("not_found", "Produk ini tidak ikut program afiliasi.");
    await createLink(db(), affiliate.id, { storeId, productId, label: text(f, "label") });
    return "link_created";
  });
}

export async function renameLinkAction(linkId: number, back: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  const { affiliate } = await requireAffiliate();
  return keep(linksFrom(back), "links-heading", async () => {
    await requirePortalCsrf(f);
    if (!Number.isSafeInteger(linkId) || linkId <= 0) throw new DomainError("invalid", "Tautan tidak valid.");
    await renameLink(db(), affiliate.id, linkId, text(f, "label"));
    return "link_renamed";
  });
}

export async function revokeLinkAction(f: FormData) {
  await requirePortalCsrf(f, LINKS);
  const { affiliate } = await requireAffiliate();
  await run(linksFrom(f.get("back")), "links-heading", async () => {
    const linkId = posInt(text(f, "linkId"), "Tautan tidak valid.");
    await revokeLink(db(), affiliate.id, linkId);
    return "link_revoked";
  });
}

export async function createCodeAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  const { affiliate } = await requireAffiliate();
  return keep(LINKS, "codes-heading", async () => {
    await requirePortalCsrf(f);
    await createCode(db(), affiliate.id, { code: text(f, "code") });
    return "code_created";
  });
}

export async function revokeCodeAction(f: FormData) {
  await requirePortalCsrf(f, LINKS);
  const { affiliate } = await requireAffiliate();
  await run(linksFrom(f.get("back")), "codes-heading", async () => {
    const codeId = posInt(text(f, "codeId"), "Kode tidak valid.");
    await revokeCode(db(), affiliate.id, codeId);
    return "code_revoked";
  });
}

export async function saveBankDetailsAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  const { affiliate, sessionId } = await requireAffiliate();
  return keep(PROFILE, "profile-bank-heading", async () => {
    await requirePortalCsrf(f);
    await verifyAffiliateStepUp(affiliate.userId, sessionId, text(f, "code"));
    await setOwnBankDetails(db(), affiliate.id, {
      sessionId,
      bankCode: text(f, "bankCode"),
      accountNumber: text(f, "accountNumber"),
      holderName: text(f, "holderName"),
    });
    return "bank_saved";
  });
}
