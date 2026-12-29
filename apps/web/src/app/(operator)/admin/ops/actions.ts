"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { listReturn } from "@/lib/paging";
import { requeueDeadGroup, requeueDeadJob, resendRefusedMails, resolveUnknownJob, RETENTION_SETTABLE, setRetentionPeriod } from "@bukalaris/db";
import { redirect } from "next/navigation";

/** The failed jobs as they stood: tab, search and page. */
const back = (from: string) => listReturn(from, "/admin/ops", ["jobStatus", "q", "page"]);
const jobId = (v: number) => (Number.isSafeInteger(v) && v > 0 ? v : -1);

/** Put a dead, replay-safe job back to pending. Needs `ops.jobs.manage` (gate and service); the service writes the audit row. */
export async function requeueJobAction(id: number, from: string, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/ops", "ops.jobs.manage");
    await requirePortalCsrf(f);
    await requeueDeadJob(op, { jobId: jobId(id), reason: String(f.get("reason") ?? "") });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(from), error) : savedAt(back(from), "dead"));
}

/** Every dead job of one equal error, one audit row each. The key only finds them; the service checks each job itself. */
export async function requeueGroupAction(key: string, from: string, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/ops", "ops.jobs.manage");
    await requirePortalCsrf(f);
    if (!(await requeueDeadGroup(op, { key: String(key), reason: String(f.get("reason") ?? "") }))) error = "Tidak ada yang bisa dijalankan ulang. Sudah ditangani orang lain.";
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(from), error) : savedAt(back(from), "dead"));
}

/** Send a group of refused mails again. The service reads the reason itself and leaves every job alone that may have gone out. */
export async function resendMailsAction(key: string, from: string, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/ops", "ops.jobs.manage");
    await requirePortalCsrf(f);
    if (!(await resendRefusedMails(op, { key: String(key), evidence: String(f.get("evidence") ?? "") }))) error = "Tidak ada yang bisa dikirim ulang. Sudah ditangani orang lain.";
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(from), error) : savedAt(back(from), "dead"));
}

/** Settle an `unknown` job after someone established whether its effect happened. Needs `ops.jobs.manage`. */
export async function resolveJobAction(id: number, outcome: "effect_confirmed" | "effect_absent", from: string, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/ops", "ops.jobs.manage");
    await requirePortalCsrf(f);
    await resolveUnknownJob(op, { jobId: jobId(id), outcome, evidence: String(f.get("evidence") ?? "") });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(from), error) : savedAt(back(from), "dead"));
}

/** T-208: how long a kind of data is kept; without `days` nothing of it is deleted any more. Needs `ops.jobs.manage`; the service checks the shortest period and writes the audit row. */
export async function setRetentionAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op } = await consoleActionOp("/admin/ops", "ops.jobs.manage");
    await requirePortalCsrf(f);
    const dataClass = RETENTION_SETTABLE.find((c) => c === f.get("dataClass"));
    if (!dataClass) return { error: "Jenis data tidak ditemukan. Muat ulang halaman." };
    const days = f.get("days");
    await setRetentionPeriod(op, { dataClass, days: days === null ? null : Number(days || NaN), reason: String(f.get("reason") ?? "") });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt("/admin/ops", "retention"));
}
