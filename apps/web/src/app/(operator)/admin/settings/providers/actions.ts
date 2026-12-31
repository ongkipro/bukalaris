"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleActionOp } from "@/lib/console-gate";
import { userError, withError } from "@/lib/errors";
import {
  DomainError,
  publishPaymentFeeRates,
  recordAutoLarisSandboxPass,
  requestAutoLarisProduction,
  setAutoLarisProduction,
  setPaymentChannelLock,
} from "@bukalaris/db";
import { redirect } from "next/navigation";

// Every SA-35 write starts with the console gate (T-62) + CSRF check and re-validates `providers.manage` inside `payments/seller.ts`.
// Keep the route template string literal in each `consoleActionOp("/admin/settings/providers", ...)` call so `t62-routes.test.ts` scans it.
const PAGE = "/admin/settings/providers";
const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const done = (error: string | undefined, saved: string, extra = "") =>
  error ? withError(PAGE, error) : `${PAGE}?saved=${saved}${extra}`;

const DECIMAL_PERCENT = /^\d+(?:[.,]\d{1,2})?$/;
const WHOLE_DIGITS = /^\d+$/;
const POSITIVE_ID = /^\d{1,15}$/;

function parsePercentBps(raw: string, base: string): number {
  const s = raw.trim();
  if (!s && base === "flat") return 0;
  if (!DECIMAL_PERCENT.test(s)) {
    throw new DomainError("invalid_rate", "Persen tarif harus angka 0–100 dengan maksimal 2 angka di belakang koma.");
  }
  const [whole, frac = ""] = s.replace(",", ".").split(".");
  const bps = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 10_000) {
    throw new DomainError("invalid_rate", "Persen tarif harus antara 0% dan 100%.");
  }
  if (base === "flat" && bps !== 0) {
    throw new DomainError("invalid_rate", "Tarif tetap tidak memakai persen.");
  }
  return bps;
}

function parseWholeIdr(raw: string): number {
  const s = raw.trim();
  if (!WHOLE_DIGITS.test(s)) {
    throw new DomainError("invalid_fixed_idr", "Biaya tetap harus bilangan bulat rupiah tanpa titik atau koma (0–1.000.000).");
  }
  const idr = Number(s);
  if (!Number.isSafeInteger(idr) || idr < 0 || idr > 1_000_000) {
    throw new DomainError("invalid_fixed_idr", "Biaya tetap harus antara Rp 0 dan Rp 1.000.000.");
  }
  return idr;
}

/** Locks from the panel, unlocks from the row menu, which shows a refusal on the page. */
export async function setChannelLockAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  const locked = text(f, "locked") === "lock";
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/settings/providers", "providers.manage");
    await requirePortalCsrf(f);
    await setPaymentChannelLock(op, {
      channelCode: text(f, "channelCode").trim().toUpperCase(),
      locked,
      reason: text(f, "reason"),
    });
  } catch (err) {
    error = userError(err);
  }
  if (error && locked) return { error };
  redirect(done(error, locked ? "channel_locked" : "channel_unlocked"));
}

export async function publishFeeRateAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  let version = 0;
  try {
    const { op } = await consoleActionOp("/admin/settings/providers", "providers.manage");
    await requirePortalCsrf(f);
    const channelCode = text(f, "channelCode").trim().toUpperCase();
    const base = text(f, "base");
    const rateBps = parsePercentBps(text(f, "ratePercent"), base);
    const fixedIdr = parseWholeIdr(text(f, "fixedIdr"));
    version = await publishPaymentFeeRates(op, {
      rates: [{ channelCode, base, rateBps, fixedIdr }],
      reason: text(f, "reason"),
    });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(done(error, "fee_rate_published", version > 0 ? `&version=${version}` : ""));
}

export async function recordAutoLarisSandboxPassAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/settings/providers", "providers.manage");
    await requirePortalCsrf(f);
    await recordAutoLarisSandboxPass(op, {
      evidence: text(f, "evidence"),
      reason: text(f, "reason"),
    });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(done(error, "sandbox_pass"));
}

export async function requestAutoLarisProductionAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  let approvalId = 0;
  try {
    const { op } = await consoleActionOp("/admin/settings/providers", "providers.manage");
    await requirePortalCsrf(f);
    const res = await requestAutoLarisProduction(op, { reason: text(f, "reason") });
    approvalId = res.approvalId;
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(done(error, "production_requested", approvalId > 0 ? `&approval=${approvalId}` : ""));
}

export async function setAutoLarisProductionAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  const enabled = text(f, "enabled") === "on";
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/settings/providers", "providers.manage");
    await requirePortalCsrf(f);
    let approvalId: number | undefined;
    if (enabled) {
      const rawId = text(f, "approvalId").trim();
      const parsed = POSITIVE_ID.test(rawId) ? Number(rawId) : Number.NaN;
      if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new DomainError("approval_invalid", "Isi ID persetujuan yang sudah disetujui operator kedua.");
      }
      approvalId = parsed;
    }
    await setAutoLarisProduction(op, {
      enabled,
      reason: text(f, "reason"),
      ...(approvalId !== undefined ? { approvalId } : {}),
    });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(done(error, enabled ? "production_on" : "production_off"));
}
