"use server";

import { completeAffiliateVerifyToken, startAffiliateRegistration } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { clientIp } from "@/lib/storefront";
import { DomainError } from "@bukalaris/db";
import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { hashPassword } from "better-auth/crypto";
import { redirect } from "next/navigation";

const APPLY_PAGE = "/affiliate/apply";
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function registerAffiliateAccountAction(f: FormData) {
  let target: string;
  try {
    if (f.get("agreed") !== "on") throw new DomainError("invalid", "Centang pernyataan bahwa komisi dibayarkan oleh penjual terlebih dahulu.");
    const password = text(f, "password");
    if (password.length < 8) throw new DomainError("invalid", "Kata sandi minimal 8 karakter.");
    if (password.length > 128) throw new DomainError("invalid", "Kata sandi terlalu panjang.");
    if (password !== text(f, "confirm")) throw new DomainError("invalid", "Konfirmasi kata sandi tidak sama.");
    const origin = surfaceOriginsFromEnv().affiliateOrigin;
    await startAffiliateRegistration(
      {
        email: text(f, "email"),
        displayName: text(f, "displayName"),
        phone: text(f, "phone"),
        clientIp: (await clientIp()) ?? "unknown",
      },
      () => hashPassword(password),
      (token) => `${origin}/affiliate/apply/verify/${token}`,
    );
    target = `${APPLY_PAGE}?submitted=1`;
  } catch (err) {
    target = withError(APPLY_PAGE, userError(err));
  }
  redirect(target);
}

export async function verifyAffiliateEmailAction(token: string) {
  let target: string;
  try {
    const res = await completeAffiliateVerifyToken(token);
    if (res.ok) {
      target = "/affiliate/login?verified=1";
    } else {
      target = `${APPLY_PAGE}/verify/${encodeURIComponent(token)}?status=${res.code}`;
    }
  } catch (err) {
    target = withError(`${APPLY_PAGE}/verify/${encodeURIComponent(token)}`, userError(err));
  }
  redirect(target);
}
