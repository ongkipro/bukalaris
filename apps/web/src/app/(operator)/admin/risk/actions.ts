"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleActionOp } from "@/lib/console-gate";
import { userError, withSaved } from "@/lib/errors";
import { listReturn } from "@/lib/paging";
import { acknowledgeRisks, DomainError } from "@bukalaris/db";
import { redirect } from "next/navigation";

const DAYS = [1, 7, 30];

/** Acknowledge the flags in the form (`flag`: "store:rule") for 1, 7 or 30 days with one reason, all or none. Needs `tenants.manage`; each flag returns when the time ends. */
export async function acknowledgeRisksAction(from: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op } = await consoleActionOp("/admin/risk", "tenants.manage");
    await requirePortalCsrf(f);
    const days = Number(f.get("days"));
    if (!DAYS.includes(days)) throw new DomainError("invalid", "Pilih 1, 7 atau 30 hari.");
    const flags = f.getAll("flag").map((v) => { const [storeId, ...key] = String(v).split(":"); return { storeId: Number(storeId), flagKey: key.join(":") }; });
    await acknowledgeRisks(op, { flags, reason: String(f.get("reason") ?? ""), expiresAt: new Date(Date.now() + days * 86_400_000) });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(withSaved(listReturn(from, "/admin/risk", ["ack", "tanda", "q", "page"]), "risk_ack"));
}
