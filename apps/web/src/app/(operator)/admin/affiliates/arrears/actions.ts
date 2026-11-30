"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { userError, withError } from "@/lib/errors";
import { freezeAffiliateProgramme, setAffiliateArrearsDays, unfreezeAffiliateProgramme } from "@bukalaris/db";
import { redirect } from "next/navigation";

const PAGE = "/admin/affiliates/arrears";
const reasonOf = (f: FormData) => String(f.get("reason") ?? "");

/** Freeze one store's programme (C-A8): `affiliate.programme.freeze`, a reason, audited. No new membership or attribution; existing obligations stay payable. */
export async function freezeProgrammeAction(storeId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(PAGE, "affiliate.programme.freeze");
    await requirePortalCsrf(f);
    await freezeAffiliateProgramme(op, { storeId, reason: reasonOf(f) });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(PAGE, error) : `${PAGE}?saved=frozen`);
}

/** Lift the open freeze of one store, with its own reason. */
export async function unfreezeProgrammeAction(storeId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(PAGE, "affiliate.programme.freeze");
    await requirePortalCsrf(f);
    await unfreezeAffiliateProgramme(op, { storeId, reason: reasonOf(f) });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(PAGE, error) : `${PAGE}?saved=unfrozen`);
}

/** The arrears age in days (decision 7, 1 to 365): `affiliate.policy.manage`, a reason, audited; applies to every store from the next read. */
export async function setArrearsDaysAction(f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(PAGE, "affiliate.policy.manage");
    await requirePortalCsrf(f);
    const days = Number(f.get("days"));
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error("days");
    await setAffiliateArrearsDays(op, { days, reason: reasonOf(f) });
  } catch (err) {
    error = err instanceof Error && err.message === "days" ? "Batas tunggakan harus 1 sampai 365 hari." : userError(err);
  }
  redirect(error ? withError(PAGE, error) : `${PAGE}?saved=days`);
}
