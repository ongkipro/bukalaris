"use server";

import { affiliateNext, joinSlug, withNext } from "@/lib/affiliate";
import { completeAffiliateVerifyToken, publicAffiliateProgramme, startAffiliateRegistration } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { clientIp } from "@/lib/storefront";
import { DomainError } from "@bukalaris/db";
import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { hashPassword } from "better-auth/crypto";
import { redirect } from "next/navigation";

const APPLY_PAGE = "/affiliate/apply";
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function registerAffiliateAccountAction(f: FormData) {
  const next = affiliateNext(f.get("next"));
  let target: string;
  try {
    if (f.get("agreed") !== "on") throw new DomainError("invalid", "Centang dulu pernyataan bahwa komisi dibayarkan oleh penjual.");
    const password = text(f, "password");
    if (password.length < 8) throw new DomainError("invalid", "Kata sandi minimal 8 karakter.");
    if (password.length > 128) throw new DomainError("invalid", "Kata sandi terlalu panjang.");
    if (password !== text(f, "confirm")) throw new DomainError("invalid", "Konfirmasi kata sandi tidak sama.");
    const origin = surfaceOriginsFromEnv().affiliateOrigin;
    // D-53: the applicant chooses the address the mail goes to, so the link in it carries only the page of a programme that is open, never any other typed path.
    const slug = joinSlug(next);
    const back = slug && (await publicAffiliateProgramme(slug)) ? next : "/affiliate";
    await startAffiliateRegistration(
      {
        email: text(f, "email"),
        displayName: text(f, "displayName"),
        phone: text(f, "phone"),
        clientIp: (await clientIp()) ?? "unknown",
      },
      () => hashPassword(password),
      (token) => withNext(`${origin}${APPLY_PAGE}/verify/${token}`, back),
    );
    target = withNext(`${APPLY_PAGE}?submitted=1`, next);
  } catch (err) {
    target = withError(withNext(APPLY_PAGE, next), userError(err));
  }
  redirect(target);
}

export async function verifyAffiliateEmailAction(token: string, rawNext: string) {
  const next = affiliateNext(rawNext);
  const page = `${APPLY_PAGE}/verify/${encodeURIComponent(token)}`;
  let target: string;
  try {
    const res = await completeAffiliateVerifyToken(token);
    if (res.ok) {
      target = withNext("/affiliate/login?verified=1", next);
    } else {
      target = withNext(`${page}?status=${res.code}`, next);
    }
  } catch (err) {
    target = withError(withNext(page, next), userError(err));
  }
  redirect(target);
}
