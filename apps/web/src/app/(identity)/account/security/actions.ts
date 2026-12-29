"use server";

import { authForHost } from "@/lib/auth";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { auditAccountMfa, currentUser, endOwnDevices, isStaffIdentity } from "@/lib/context";
import { savedAt, userError, withError } from "@/lib/errors";
import { db, dbMailer, hit, refundHit, RL_MFA_MANAGE, sanitizeError } from "@bukalaris/db";
import { isAPIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

const PAGE = "/account/security";
export type MfaManageState = { error?: string; codes?: string[] };

/**
 * AU-05 self-service (T-17): regenerate backup codes or switch MFA off. Both need the password AND a current second factor (an authenticator
 * code, or one backup code, which is used up), so a stolen password plus an open session is not enough. The Better Auth HTTP routes for both
 * are closed over HTTP (`hooks.before` in `lib/auth.ts`); these actions are the only way in, with their own per-user limit (`RL-MFA-MANAGE`), an
 * audit row, and for "off" a notice to the account's e-mail. A staff identity can never switch MFA off here (IAM-9; SA-38 four-eyes reset).
 */
async function secondFactor(kind: "regenerate" | "disable", f: FormData): Promise<{ userId: string; email: string; h: Headers; auth: NonNullable<ReturnType<typeof authForHost>>["auth"] } | string> {
  await requirePortalCsrf(f, PAGE);
  const user = await currentUser();
  if (!user) redirect(`/login?next=${PAGE}`);
  const h = await headers();
  const surface = authForHost(h.get("host"));
  if (!surface || !user.twoFactorEnabled) return "Verifikasi dua langkah belum aktif.";
  if (kind === "disable" && (await isStaffIdentity(user.id)))
    return "Akun staf Owner console tidak dapat menonaktifkan verifikasi dua langkah. Minta atur ulang verifikasi dua langkah lewat pengelola staf.";
  const password = String(f.get("password") ?? "");
  const code = String(f.get("code") ?? "").replace(/\s/g, "");
  if (!password || !code) return "Isi kata sandi dan kode verifikasi.";
  const key = `mfa-manage:${user.id}`;
  try {
    if ((await hit(db(), key, RL_MFA_MANAGE)).count > RL_MFA_MANAGE.limit) return "Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.";
  } catch (err) {
    return userError(err); // T-90: not counted, so nothing is checked; any other error is rethrown
  }
  // The password first, so a wrong password never uses up a backup code.
  try {
    await surface.auth.api.verifyPassword({ body: { password }, headers: h });
  } catch {
    return "Kata sandi salah.";
  }
  try {
    if (/^[0-9]{6}$/.test(code)) await surface.auth.api.verifyTOTP({ body: { code }, headers: h });
    else await surface.auth.api.verifyBackupCode({ body: { code, disableSession: true }, headers: h });
  } catch {
    return "Kode verifikasi atau kode cadangan salah.";
  }
  await refundHit(db(), key, RL_MFA_MANAGE);
  return { userId: user.id, email: user.email, h, auth: surface.auth };
}

export async function regenerateBackupCodes(_prev: MfaManageState, f: FormData): Promise<MfaManageState> {
  const ok = await secondFactor("regenerate", f);
  if (typeof ok === "string") return { error: ok };
  const res = await ok.auth.api.generateBackupCodes({ body: { password: String(f.get("password")) }, headers: ok.h });
  await auditAccountMfa(ok.userId, "mfa.backup_codes.regenerate");
  return { codes: res.backupCodes };
}

export async function disableMfa(_prev: MfaManageState, f: FormData): Promise<MfaManageState> {
  const ok = await secondFactor("disable", f);
  if (typeof ok === "string") return { error: ok };
  await ok.auth.api.disableTwoFactor({ body: { password: String(f.get("password")) }, headers: ok.h });
  // MFA is off now: a failing audit or notice must not turn that into an error page (review P3), so it is logged and the redirect still happens.
  await recordDisable(ok.userId, ok.email).catch((err) =>
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "mfa_disable_followup_failed", error: sanitizeError(err) })),
  );
  redirect(`${PAGE}?mfa=off`);
}

async function recordDisable(userId: string, email: string) {
  await auditAccountMfa(userId, "mfa.disable");
  await dbMailer(db()).send({
    to: email,
    subject: "Verifikasi dua langkah Bukalaris dinonaktifkan",
    text: [
      "Verifikasi dua langkah untuk akun Bukalaris kamu baru saja dinonaktifkan.",
      "Jika bukan kamu yang melakukannya, segera atur ulang kata sandi lewat halaman Lupa kata sandi dan aktifkan lagi verifikasi dua langkah.",
    ].join("\n"),
  });
}

// ── Password and own sign-ins (C51), one set of actions for AU-05 and the affiliate profile (AF-06) ──────────────────

/** The page the form was on: one of two fixed paths, so the field cannot send anyone elsewhere. */
const accountPage = (f: FormData) => (f.get("page") === "/affiliate/profile" ? { page: "/affiliate/profile", login: "/affiliate/login" } : { page: PAGE, login: `/login?next=${PAGE}` });

const PASSWORD_ERROR: Record<string, string> = {
  INVALID_PASSWORD: "Kata sandi sekarang salah.",
  PASSWORD_TOO_SHORT: "Kata sandi minimal 8 karakter.",
  PASSWORD_TOO_LONG: "Kata sandi terlalu panjang.",
  PASSWORD_ATTEMPTS_EXCEEDED: "Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.",
  TEMPORARILY_UNAVAILABLE: "Layanan sedang sibuk. Coba lagi sebentar lagi.",
};

/** Ending the other sessions, the notice, the audit row and the limit belong to the endpoint's hooks (`lib/auth.ts`), so no caller can skip them. */
export async function changePassword(_prev: { error?: string }, f: FormData): Promise<{ error?: string }> {
  const { page, login } = accountPage(f);
  await requirePortalCsrf(f, page);
  const h = await headers();
  const surface = authForHost(h.get("host"));
  if (!surface || !(await currentUser())) redirect(login);
  const newPassword = String(f.get("newPassword") ?? "");
  if (newPassword !== f.get("confirm")) return { error: "Konfirmasi kata sandi tidak sama." };
  try {
    await surface.auth.api.changePassword({ body: { currentPassword: String(f.get("currentPassword") ?? ""), newPassword }, headers: h });
  } catch (err) {
    const code = isAPIError(err) ? String(err.body?.code) : "";
    // Already changed: leave the form, so nobody tries again with the old password. The device list is on the same page.
    if (code === "PASSWORD_CHANGED_SESSIONS_KEPT") redirect(withError(page, "Kata sandi sudah diganti, tetapi perangkat lain mungkin masih masuk. Keluarkan lewat daftar perangkat di halaman ini."));
    const message = PASSWORD_ERROR[code];
    if (!message) throw err;
    return { error: message };
  }
  redirect(savedAt(page, "password-heading", "password"));
}

/** End one own sign-in (`session` names it), or every other one on this surface when the form names none. */
export async function endSignIns(f: FormData): Promise<void> {
  const { page, login } = accountPage(f);
  await requirePortalCsrf(f, page);
  const id = f.get("session");
  let target: string;
  try {
    const ended = await endOwnDevices(typeof id === "string" ? id : undefined);
    target = ended === null ? login : savedAt(page, "devices-heading", "devices");
  } catch (err) {
    target = withError(page, userError(err));
  }
  redirect(target);
}
