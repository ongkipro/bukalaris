"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { requeueDeadGroup, requeueDeadJob, resolveUnknownJob } from "@bukalaris/db";
import { redirect } from "next/navigation";

const jobId = (v: number) => (Number.isSafeInteger(v) && v > 0 ? v : -1);

/** Put a dead, replay-safe job back to pending. Needs `ops.jobs.manage` (gate and service); the service writes the audit row. */
export async function requeueJobAction(id: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/ops", "ops.jobs.manage");
    await requirePortalCsrf(f);
    await requeueDeadJob(op, { jobId: jobId(id), reason: String(f.get("reason") ?? "") });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError("/admin/ops", error) : savedAt("/admin/ops", "dead"));
}

/** Every dead job of one equal error, one audit row each. The key only finds them; the service checks each job itself. */
export async function requeueGroupAction(key: string, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/ops", "ops.jobs.manage");
    await requirePortalCsrf(f);
    if (!(await requeueDeadGroup(op, { key: String(key), reason: String(f.get("reason") ?? "") }))) error = "Tidak ada yang bisa dijalankan ulang. Sudah ditangani orang lain.";
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError("/admin/ops", error) : savedAt("/admin/ops", "dead"));
}

/** Settle an `unknown` job after someone established whether its effect happened. Needs `ops.jobs.manage`. */
export async function resolveJobAction(id: number, outcome: "effect_confirmed" | "effect_absent", f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/ops", "ops.jobs.manage");
    await requirePortalCsrf(f);
    await resolveUnknownJob(op, { jobId: jobId(id), outcome, evidence: String(f.get("evidence") ?? "") });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError("/admin/ops", error) : savedAt("/admin/ops", "dead"));
}
