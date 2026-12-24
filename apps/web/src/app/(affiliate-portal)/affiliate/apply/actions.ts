"use server";

import { affiliateNext, joinSlug, withNext } from "@/lib/affiliate";
import { completeAffiliateVerifyToken, publicAffiliateProgramme, startAffiliateRegistration } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { clientIp } from "@/lib/storefront";
import { DomainError } from "@bukalaris/db";
import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { hashPassword } from "better-auth/crypto";
import { redirect } from "next/navigation";
import { ZodError } from "zod";

const APPLY_PAGE = "/affiliate/apply";
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

const FIELDS = ["displayName", "email", "phone", "password", "confirm", "agreed"] as const;
export type ApplyField = (typeof FIELDS)[number];
/** What a refused sign-up answers with: the reasons, and what was typed without the password. */
export type ApplyState = { error?: string; errors?: Partial<Record<ApplyField, string>>; values?: { displayName: string; email: string; phone: string; agreed: boolean } };

/** The reasons beside their fields; one that belongs to no field stands above the form. */
function refusal(err: unknown): Pick<ApplyState, "error" | "errors"> {
  if (err instanceof DomainError && err.code === "bad_phone") return { errors: { phone: err.message } };
  if (err instanceof ZodError) {
    const errors: ApplyState["errors"] = {};
    for (const issue of err.issues) {
      const field = FIELDS.find((k) => k === issue.path[0]);
      if (field) errors[field] ??= issue.message;
    }
    if (Object.keys(errors).length > 0) return { errors };
  }
  return { error: userError(err) };
}

export async function registerAffiliateAccountAction(_: ApplyState, f: FormData): Promise<ApplyState> {
  const next = affiliateNext(f.get("next"));
  const agreed = f.get("agreed") === "on";
  const password = text(f, "password");
  const values = { displayName: text(f, "displayName"), email: text(f, "email"), phone: text(f, "phone"), agreed };
  const errors: ApplyState["errors"] = {
    ...(!agreed && { agreed: "Centang dulu pernyataan bahwa komisi dibayarkan oleh penjual." }),
    ...(password.length < 8 ? { password: "Kata sandi minimal 8 karakter." } : password.length > 128 ? { password: "Kata sandi terlalu panjang." } : password !== text(f, "confirm") && { confirm: "Konfirmasi kata sandi tidak sama." }),
  };
  if (Object.keys(errors).length > 0) return { errors, values };
  try {
    const origin = surfaceOriginsFromEnv().affiliateOrigin;
    // D-53: the applicant chooses the address the mail goes to, so the link in it carries only the page of a programme that is open, never any other typed path.
    const slug = joinSlug(next);
    const back = slug && (await publicAffiliateProgramme(slug)) ? next : "/affiliate";
    await startAffiliateRegistration(
      {
        email: values.email,
        displayName: values.displayName,
        phone: values.phone,
        clientIp: (await clientIp()) ?? "unknown",
      },
      () => hashPassword(password),
      (token) => withNext(`${origin}${APPLY_PAGE}/verify/${token}`, back),
    );
  } catch (err) {
    return { ...refusal(err), values };
  }
  redirect(withNext(`${APPLY_PAGE}?submitted=1`, next));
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
