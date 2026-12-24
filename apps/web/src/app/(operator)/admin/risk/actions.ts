"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { userError, withError } from "@/lib/errors";
import { listReturn } from "@/lib/paging";
import { acknowledgeRisk, DomainError } from "@bukalaris/db";
import { redirect } from "next/navigation";

const DAYS = [1, 7, 30];

/** Acknowledge a flag (tenants.manage) for 1, 7 or 30 days: the reason is required; the flag stays derived and returns when the acknowledgement ends. */
export async function acknowledgeRiskAction(storeId: number, flagKey: string, from: string, f: FormData) {
  const back = listReturn(from, "/admin/risk", ["ack", "q", "page"]);
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/risk", "tenants.manage");
    await requirePortalCsrf(f);
    const days = Number(f.get("days"));
    if (!DAYS.includes(days)) throw new DomainError("invalid", "Pilih 1, 7 atau 30 hari.");
    await acknowledgeRisk(op, storeId, { flagKey, reason: String(f.get("reason") ?? ""), expiresAt: new Date(Date.now() + days * 86_400_000) });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back, error) : `${back}${back.includes("?") ? "&" : "?"}saved=risk_ack`);
}
