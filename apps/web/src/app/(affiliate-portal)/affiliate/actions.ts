"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { authForHost } from "@/lib/auth";
import { requireAffiliate } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { verifyAffiliateStepUp } from "@/lib/step-up";
import {
  applyToStore,
  createCode,
  createLink,
  db,
  DomainError,
  listOwnMemberships,
  respondToAffiliatePayment,
  revokeCode,
  revokeLink,
  setOwnBankDetails,
  storefrontScope,
} from "@bukalaris/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

const HOME = "/affiliate";
const LINKS = "/affiliate/links";
const PROFILE = "/affiliate/profile";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const posInt = (raw: string, message: string) => {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n <= 0) throw new DomainError("invalid", message);
  return n;
};

async function run(targetPage: string, op: () => Promise<string>) {
  let target: string;
  try {
    target = `${targetPage}?saved=${await op()}`;
  } catch (err) {
    target = withError(targetPage, userError(err));
  }
  redirect(target);
}

export async function affiliateSignOut(csrfInput: unknown) {
  await requirePortalCsrf(csrfInput, "/affiliate/login");
  const h = await headers();
  await authForHost(h.get("host"))?.auth.api.signOut({ headers: h });
  redirect("/affiliate/login");
}

export async function applyToStoreAction(f: FormData) {
  await requirePortalCsrf(f, HOME);
  const { affiliate } = await requireAffiliate();
  await run(HOME, async () => {
    if (f.get("noticeAgreed") !== "on") {
      throw new DomainError("notice_required", "Centang pernyataan bahwa Anda telah membaca pemberitahuan afiliator terlebih dahulu.");
    }
    const noticeVersion = posInt(text(f, "noticeVersion"), "Versi pemberitahuan tidak valid.");
    const rawSlug = text(f, "storeSlug").trim().toLowerCase();
    const rawStoreId = text(f, "storeId").trim();
    let storeId: number;
    if (rawSlug) {
      const found = await storefrontScope(db(), rawSlug);
      if (!found) throw new DomainError("unavailable", "Program afiliasi toko ini tidak tersedia untuk Anda.");
      storeId = found.storeId;
    } else if (rawStoreId) {
      storeId = posInt(rawStoreId, "Pilih toko terlebih dahulu.");
    } else {
      throw new DomainError("invalid", "Pilih toko dari daftar atau masukkan slug toko.");
    }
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
  await run(HOME, async () => {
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

export async function createLinkAction(f: FormData) {
  await requirePortalCsrf(f, LINKS);
  const { affiliate } = await requireAffiliate();
  await run(LINKS, async () => {
    const storeId = posInt(text(f, "storeId"), "Pilih toko yang keanggotaannya aktif.");
    const memberships = await listOwnMemberships(db(), affiliate.id);
    const active = memberships.some((m) => m.storeId === storeId && m.status === "active");
    if (!active) throw new DomainError("not_member", "Anda hanya dapat membuat tautan untuk toko tempat keanggotaan Anda aktif.");
    const rawOffer = text(f, "offerId").trim();
    const offerId = rawOffer ? posInt(rawOffer, "Produk tidak valid.") : null;
    await createLink(db(), affiliate.id, { storeId, offerId });
    return "link_created";
  });
}

export async function revokeLinkAction(f: FormData) {
  await requirePortalCsrf(f, LINKS);
  const { affiliate } = await requireAffiliate();
  await run(LINKS, async () => {
    const linkId = posInt(text(f, "linkId"), "Tautan tidak valid.");
    await revokeLink(db(), affiliate.id, linkId);
    return "link_revoked";
  });
}

export async function createCodeAction(f: FormData) {
  await requirePortalCsrf(f, LINKS);
  const { affiliate } = await requireAffiliate();
  await run(LINKS, async () => {
    await createCode(db(), affiliate.id, { code: text(f, "code") });
    return "code_created";
  });
}

export async function revokeCodeAction(f: FormData) {
  await requirePortalCsrf(f, LINKS);
  const { affiliate } = await requireAffiliate();
  await run(LINKS, async () => {
    const codeId = posInt(text(f, "codeId"), "Kode tidak valid.");
    await revokeCode(db(), affiliate.id, codeId);
    return "code_revoked";
  });
}

export async function saveBankDetailsAction(f: FormData) {
  await requirePortalCsrf(f, PROFILE);
  const { affiliate, sessionId } = await requireAffiliate();
  await run(PROFILE, async () => {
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
