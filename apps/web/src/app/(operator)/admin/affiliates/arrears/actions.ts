"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { listReturn } from "@/lib/paging";
import { DomainError, freezeAffiliateProgramme, setAffiliateArrearsDays, unfreezeAffiliateProgramme } from "@bukalaris/db";
import { redirect } from "next/navigation";

const PAGE = "/admin/affiliates/arrears";
const back = (from: string) => listReturn(from, PAGE, ["status", "q", "page"]);
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function freezeAffiliateProgrammeAction(storeId: number, from: string, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/affiliates/arrears", "affiliate.programme.freeze");
    await requirePortalCsrf(f);
    await freezeAffiliateProgramme(op, { storeId, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(from), error) : savedAt(back(from), "arrears-queue-heading", "frozen"));
}

export async function unfreezeAffiliateProgrammeAction(storeId: number, from: string, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/affiliates/arrears", "affiliate.programme.freeze");
    await requirePortalCsrf(f);
    await unfreezeAffiliateProgramme(op, { storeId, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(from), error) : savedAt(back(from), "arrears-queue-heading", "unfrozen"));
}

export async function setAffiliateArrearsDaysAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/affiliates/arrears", "affiliate.policy.manage");
    await requirePortalCsrf(f);
    const days = Number(text(f, "days"));
    if (!Number.isSafeInteger(days) || days < 1 || days > 365) {
      throw new DomainError("invalid", "Batas hari tunggakan harus antara 1 sampai 365 hari.");
    }
    await setAffiliateArrearsDays(op, { days, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt(PAGE, "policy-heading", "arrears_days"));
}
