import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { approvedRequest, consumeApproval, liveApproval, payloadHash, requestApproval, type LiveApproval } from "../ops/capabilities-approvals.ts";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { consoleMutation } from "../ops/console.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { withStore } from "../platform/tenant.ts";
import type { Tx } from "../client.ts";
import { deriveSubscription, latestVip } from "./access.ts";
import { voidPendingInvoices } from "./invoices.ts";
import { DAY_MS, jakartaDate, jakartaMidnight, vipResume, vipRuns } from "./period.ts";
import { storeSubscription, storeVip } from "./schema-billing.ts";
import { TRIAL_DAYS_MAX, TRIAL_EXTENSION_MAX_DAYS } from "./settings.ts";
import { closeVip, lockSubscription, recordEvent, syncSubscriptionState, vipLeftMs, type Subscription } from "./state.ts";

// T-198: a store free of charge ("VIP") and a longer trial, for the Owner console (`billing.manage`). A grant is four-eyes like a comp; ending one early and a
// longer trial need one person and a reason. What a VIP changes is decided where the billing state is derived (`deriveBillingState`), not here.

const note = z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500);
const target = z.strictObject({
  storeId: z.number().int().positive(),
  /** The last free day (WIB), or null: until somebody ends it. */
  endsOn: z.iso.date("Tanggal selesai tidak valid.").refine((d) => d >= jakartaDate(new Date()), "Tanggal selesai tidak boleh sudah lewat.").refine((d) => d < "2100-01-01", "Tanggal selesai terlalu jauh. Kosongkan kalau VIP tanpa batas waktu.").nullable(),
});
export const vipInput = target.extend({ reason: note });
const vipSubject = (storeId: number) => ({ actionKey: "billing.vip", targetKind: "store", targetId: String(storeId) }) as const;
const endOf = (endsOn: string) => new Date(jakartaMidnight(endsOn).getTime() + DAY_MS);

export type VipState = {
  active: { reason: string; until: Date | null; since: Date } | null;
  /** The open request about this store; `endsOn` as it was asked. */
  request: (Omit<LiveApproval, "payload"> & { endsOn: string | null }) | null;
  /** The covered time the store had left when it became VIP, or has now: it runs again after the VIP. */
  leftMs: number;
  graceDays: number;
  /** Until when the store stays covered if a running VIP ends now. */
  resumeIfEnded: Date | null;
  /** The longest extension of the trial that is possible now, in days; 0 when there is none. */
  trialExtendable: number;
};

/** The longer trial is for a store that still tries it and has not paid: at most `TRIAL_EXTENSION_MAX_DAYS` at a time and `TRIAL_DAYS_MAX` days from its start. */
const extendable = (sub: Subscription, vip: boolean, now: Date) =>
  vip || sub.currentPeriodEnd || now >= sub.trialEndsAt ? 0 : Math.max(0, Math.min(TRIAL_EXTENSION_MAX_DAYS, Math.floor((sub.createdAt.getTime() + TRIAL_DAYS_MAX * DAY_MS - sub.trialEndsAt.getTime()) / DAY_MS)));

export async function vipState(op: OperatorScope, storeId: number): Promise<VipState> {
  await requirePlatformCap(op, "billing.manage");
  const now = new Date();
  const [sub] = await op.exec.select().from(storeSubscription).where(eq(storeSubscription.storeId, storeId));
  if (!sub) throw new DomainError("not_found", "Toko tidak ditemukan.");
  const [row] = await op.exec.select().from(storeVip).where(and(eq(storeVip.storeId, storeId), isNull(storeVip.endedAt)));
  const open = row && vipRuns(row, now) ? row : null;
  // With a VIP that ran out and is not closed yet, as a new grant would close it first: the time given back counts.
  const { graceDays, covered } = await deriveSubscription(op.exec, sub, row ?? null, now);
  const has = { ...sub, currentPeriodEnd: covered };
  const leftMs = vipLeftMs(has, open?.grantedAt ?? now);
  const found = open ? null : await liveApproval(op, vipSubject(storeId));
  const asked = target.safeParse(found?.payload); // a last day that has passed meanwhile: that request can no longer run
  return {
    active: open && { reason: open.reason, until: open.endsAt, since: open.grantedAt },
    request: found && asked.success ? { id: found.id, step: found.step, status: found.status, reason: found.reason, expiresAt: found.expiresAt, endsOn: asked.data.endsOn } : null,
    leftMs, graceDays, resumeIfEnded: open && vipResume(sub.billingAnchorDate, now, leftMs, graceDays), trialExtendable: extendable(has, open !== null, now),
  };
}

export async function requestVip(op: OperatorScope, raw: unknown) {
  const { reason, ...payload } = vipInput.parse(raw);
  await requirePlatformCap(op, "billing.manage");
  const { open } = await latestVip(op.exec, payload.storeId);
  if (vipRuns(open, new Date())) throw new DomainError("already_vip", "Toko ini sudah VIP.");
  return requestApproval(op, { ...vipSubject(payload.storeId), payload, reason });
}

/**
 * Make a store VIP (four-eyes `billing.vip`), with exactly the last day and the reason that were approved. Its unpaid invoices are voided (`vip`), unless a payment
 * is under way: then nothing changes. The covered time it still has is kept and runs again after the VIP (`vipResume`).
 */
export async function grantApprovedVip(op: OperatorScope, raw: unknown): Promise<{ until: Date | null }> {
  const i = z.strictObject({ storeId: z.number().int().positive(), approvalId: z.number().int().positive() }).parse(raw);
  await requirePlatformCap(op, "billing.manage");
  const { payload, reason } = await approvedRequest(op.exec, op, i.approvalId, vipSubject(i.storeId), target);
  if (payload.storeId !== i.storeId) throw new DomainError("approval_invalid", "Persetujuan ini bukan untuk toko ini.");
  const now = new Date();
  return consoleMutation(op, { capability: "billing.manage", action: "billing.vip.grant", targetKind: "store", targetId: String(i.storeId), reason, reasonCode: "vip_grant" }, (tx) =>
    withStore(tx, i.storeId, async (stx) => {
      const { sub, graceDays, running } = await locked(stx, i.storeId, now, op.userId);
      if (running) throw new DomainError("already_vip", "Toko ini sudah VIP.");
      await consumeApproval(tx, op, { approvalId: i.approvalId, ...vipSubject(i.storeId), payloadSha256: payloadHash(payload) });
      await voidPendingInvoices(stx, "vip", op.userId);
      const endsAt = payload.endsOn === null ? null : endOf(payload.endsOn);
      await stx.insert(storeVip).values({ storeId: i.storeId, reason, grantedBy: op.userId, grantedAt: now, endsAt, resumeUntil: endsAt && vipResume(sub.billingAnchorDate, endsAt, vipLeftMs(sub, now), graceDays) });
      await recordEvent(stx, { storeId: i.storeId, kind: "vip_granted", actor: op.userId, detail: { endsAt: endsAt?.toISOString() ?? null } });
      await syncSubscriptionState(stx, i.storeId, now, op.userId);
      return { until: endsAt };
    }),
  );
}

/** End a running VIP now (one person and a reason). The store stays covered until the returned instant. */
export async function endVip(op: OperatorScope, raw: unknown): Promise<{ resumeUntil: Date }> {
  const i = z.strictObject({ storeId: z.number().int().positive(), reason: note }).parse(raw);
  const now = new Date();
  return consoleMutation(op, { capability: "billing.manage", action: "billing.vip.end", targetKind: "store", targetId: String(i.storeId), reason: i.reason, reasonCode: "vip_end" }, (tx) =>
    withStore(tx, i.storeId, async (stx) => {
      const { sub, graceDays, running } = await locked(stx, i.storeId, now, op.userId);
      if (!running) throw new DomainError("not_vip", "Toko ini tidak sedang VIP.");
      const resumeUntil = await closeVip(stx, sub, { at: now, graceDays, actor: op.userId, reason: i.reason, now });
      await syncSubscriptionState(stx, i.storeId, now, op.userId);
      return { resumeUntil };
    }),
  );
}

/** Make the running trial of a store longer (one person and a reason): before the first paid invoice, within the bounds of `extendable`. The billing anchor moves with it. */
export async function extendTrial(op: OperatorScope, raw: unknown): Promise<{ trialEndsAt: Date }> {
  const i = z.strictObject({ storeId: z.number().int().positive(), days: z.number().int().min(1, "Minimal 1 hari.").max(TRIAL_EXTENSION_MAX_DAYS, `Maksimal ${TRIAL_EXTENSION_MAX_DAYS} hari sekali tambah.`), reason: note }).parse(raw);
  const now = new Date();
  return consoleMutation(op, { capability: "billing.manage", action: "billing.trial.extend", targetKind: "store", targetId: String(i.storeId), reason: i.reason, reasonCode: "trial_extend" }, (tx) =>
    withStore(tx, i.storeId, async (stx) => {
      const { sub, running } = await locked(stx, i.storeId, now, op.userId);
      const most = extendable(sub, running, now);
      if (most === 0) throw new DomainError("trial_over", "Trial toko ini tidak bisa diperpanjang: sudah selesai, sudah pernah dibayar, atau sudah paling lama.");
      if (i.days > most) throw new DomainError("trial_max", `Trial toko ini paling banyak ditambah ${most} hari.`);
      await voidPendingInvoices(stx, "trial_extended", op.userId);
      const trialEndsAt = new Date(sub.trialEndsAt.getTime() + i.days * DAY_MS);
      await stx.update(storeSubscription).set({ trialEndsAt, billingAnchorDate: jakartaDate(trialEndsAt), updatedAt: now }).where(eq(storeSubscription.storeId, i.storeId));
      await recordEvent(stx, { storeId: i.storeId, kind: "trial_extended", actor: op.userId, detail: { days: i.days, trialEndsAt: trialEndsAt.toISOString() } });
      return { trialEndsAt };
    }),
  );
}

/** The subscription under its lock, with a VIP that ran out closed first. */
async function locked(stx: Tx, storeId: number, now: Date, actor: string) {
  await syncSubscriptionState(stx, storeId, now, actor);
  const sub = await lockSubscription(stx, storeId);
  const { open } = await latestVip(stx, storeId);
  return { sub, running: vipRuns(open, now), graceDays: (await deriveSubscription(stx, sub, open, now)).graceDays };
}
