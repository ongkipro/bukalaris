import { asc, count, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "../client.ts";
import { hasPlatformCap, requirePlatformCap } from "../ops/capabilities.ts";
import { consoleMutation } from "../ops/console.ts";
import { approvedRequest, consumeApproval, liveApproval, payloadHash, requestApproval } from "../ops/capabilities-approvals.ts";
import type { ShippingRequest } from "./policy.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { store } from "../schema.ts";
import { assertSellerTermsReviewed } from "../platform/terms.ts";
import { wakeOpenRequests } from "./account-request.ts";
import { MENGANTAR_REQUEST_STATES, storeMengantarRequest, type MengantarRequestState } from "./schema-accounts.ts";
import { providerLiveSetting } from "./schema-shipping.ts";

// T-105 (ADR-0013 decision 34, C-P4): the Mengantar production switch in the Owner console (SA-07). Off by default (no row = off); it can be
// switched on only after a sandbox pass was recorded, and every change is an audited console mutation with its reason. Only calls on sellers'
// PRODUCTION keys depend on it (`shipping/seller.ts`); sandbox accounts and the local fake do not. The AutoLaris row is T-106's.

export type LiveSettingView = { provider: "mengantar"; sandboxPassedAt: Date | null; sandboxPassNote: string | null; productionEnabled: boolean; revision: number; updatedAt: Date | null };

export async function mengantarLiveSetting(op: OperatorScope): Promise<LiveSettingView> {
  await requirePlatformCap(op, "shipping.manage");
  const [row] = await op.exec
    .select({ sandboxPassedAt: providerLiveSetting.sandboxPassedAt, sandboxPassNote: providerLiveSetting.sandboxPassNote, productionEnabled: providerLiveSetting.productionEnabled, revision: providerLiveSetting.revision, updatedAt: providerLiveSetting.updatedAt })
    .from(providerLiveSetting)
    .where(eq(providerLiveSetting.provider, "mengantar"));
  return { provider: "mengantar", sandboxPassedAt: row?.sandboxPassedAt ?? null, sandboxPassNote: row?.sandboxPassNote ?? null, productionEnabled: row?.productionEnabled ?? false, revision: row?.revision ?? 0, updatedAt: row?.updatedAt ?? null };
}

const revision = z.coerce.number().int().nonnegative();
const passInput = z.strictObject({ revision, note: z.string().trim().min(10, "Tulis bukti uji sandbox minimal 10 karakter (tanggal, hasil, tempat bukti disimpan).").max(500) });
const reason = z.string().trim().min(5, "Alasan minimal 5 karakter.").max(300);
const switchInput = z.strictObject({ revision, enabled: z.boolean(), reason, approvalId: z.coerce.number().int().positive().optional() });
const requestInput = z.strictObject({ revision, reason });
/**
 * The four-eyes action and payload of switching ON, shared with T-106's AutoLaris switch (target id = the provider, same payload shape). The
 * payload names the recorded sandbox pass and the row revision it was requested at, so an approval never survives a new sandbox pass.
 */
export const PRODUCTION_ON_ACTION = "providers.production_on" as const;
const productionOnPayload = (row: { sandboxPassedAt: Date | null; revision: number }) => ({ provider: "mengantar", enabled: true, sandboxPassAt: row.sandboxPassedAt?.toISOString() ?? null, revision: row.revision });

const PRODUCTION_ON = { actionKey: PRODUCTION_ON_ACTION, targetKind: "provider_production_switch", targetId: "mengantar" } as const;
const storedProductionOn = z.strictObject({ provider: z.literal("mengantar"), enabled: z.literal(true), sandboxPassAt: z.string().nullable(), revision: z.number().int().nonnegative() });

/** The live request to switch ON, for whoever may ask for it (`mayAsk`: the rule's own capability). */
export async function mengantarProductionRequest(op: OperatorScope): Promise<{ mayAsk: boolean; request: ShippingRequest<{ revision: number }> | null }> {
  await requirePlatformCap(op, "shipping.manage");
  if (!(await hasPlatformCap(op, "providers.manage"))) return { mayAsk: false, request: null };
  const [r, current] = [await liveApproval(op, PRODUCTION_ON), await mengantarLiveSetting(op)];
  if (!r) return { mayAsk: true, request: null };
  const asked = storedProductionOn.safeParse(r.payload);
  return { mayAsk: true, request: asked.success ? { id: r.id, step: r.step, status: r.status, reason: r.reason, asked: asked.data, stale: asked.data.revision !== current.revision } : null };
}

/** Run the actor's own approved request to switch ON; the revision and the reason are the approved ones. */
export async function runApprovedMengantarProduction(op: OperatorScope, approvalId: number): Promise<void> {
  await requirePlatformCap(op, "shipping.manage");
  const { payload, reason: why } = await approvedRequest(op.exec, op, approvalId, PRODUCTION_ON, storedProductionOn);
  await setMengantarProductionCalls(op, { revision: payload.revision, enabled: true, reason: why.slice(0, 300), approvalId });
}

async function lockedRow(tx: Tx, userId: string, expected: number) {
  await tx.insert(providerLiveSetting).values({ provider: "mengantar", updatedBy: userId }).onConflictDoNothing();
  const [row] = await tx.select().from(providerLiveSetting).where(eq(providerLiveSetting.provider, "mengantar")).for("update");
  if (row!.revision !== expected) throw new DomainError("conflict", "Pengaturan berubah; muat ulang halaman sebelum menyimpan.");
  return row!;
}

/** Records the sandbox pass (the evidence note says where the run is recorded). A new pass replaces the previous one; the switch is unchanged. */
export async function recordMengantarSandboxPass(op: OperatorScope, raw: unknown): Promise<void> {
  const input = passInput.parse(raw);
  await consoleMutation(op, { capability: "shipping.manage", action: "provider.sandbox_pass", targetKind: "provider_live_setting", targetId: "mengantar", reason: input.note, reasonCode: "sandbox_pass" }, async (tx) => {
    await lockedRow(tx, op.userId, input.revision);
    await tx.update(providerLiveSetting).set({ sandboxPassedAt: sql`now()`, sandboxPassNote: input.note, sandboxPassBy: op.userId, revision: input.revision + 1, updatedBy: op.userId, updatedAt: sql`now()` }).where(eq(providerLiveSetting.provider, "mengantar"));
  });
}

/** Step 1 of switching ON (four-eyes, review minor 1): needs a recorded sandbox pass; a second operator approves it in the approvals screen. */
export async function requestMengantarProductionOn(op: OperatorScope, raw: unknown): Promise<{ approvalId: number }> {
  await requirePlatformCap(op, "shipping.manage");
  const input = requestInput.parse(raw);
  const current = await mengantarLiveSetting(op);
  if (current.revision !== input.revision) throw new DomainError("conflict", "Pengaturan berubah; muat ulang halaman sebelum mengajukan.");
  if (!current.sandboxPassedAt) throw new DomainError("sandbox_pass_missing", "Catat dulu uji sandbox yang lolos sebelum membuka panggilan produksi.");
  await assertSellerTermsReviewed(op.exec);
  const request = await requestApproval(op, { actionKey: PRODUCTION_ON_ACTION, targetKind: "provider_production_switch", targetId: "mengantar", payload: productionOnPayload(current), reason: input.reason });
  return { approvalId: request.id };
}

/**
 * Switches calls on sellers' production Mengantar keys on or off. ON needs a recorded sandbox pass (also a database check) and an approval of a
 * second operator consumed once by the requester, bound to the recorded sandbox pass and the revision it was requested at (a new pass or any
 * later change refuses it); OFF is immediate (the safe direction).
 */
export async function setMengantarProductionCalls(op: OperatorScope, raw: unknown): Promise<void> {
  const input = switchInput.parse(raw);
  await consoleMutation(op, { capability: "shipping.manage", action: input.enabled ? "provider.production.on" : "provider.production.off", targetKind: "provider_live_setting", targetId: "mengantar", reason: input.reason, reasonCode: "production_switch" }, async (tx) => {
    const row = await lockedRow(tx, op.userId, input.revision);
    if (input.enabled && !row.sandboxPassedAt) throw new DomainError("sandbox_pass_missing", "Catat dulu uji sandbox yang lolos sebelum membuka panggilan produksi.");
    if (input.enabled) {
      await assertSellerTermsReviewed(tx);
      if (!input.approvalId) throw new DomainError("approval_invalid", "Membuka panggilan produksi memerlukan persetujuan operator kedua.");
      await consumeApproval(tx, op, { approvalId: input.approvalId, actionKey: PRODUCTION_ON_ACTION, targetKind: "provider_production_switch", targetId: "mengantar", payloadSha256: payloadHash(productionOnPayload(row)) });
    }
    await tx.update(providerLiveSetting).set({ productionEnabled: input.enabled, revision: input.revision + 1, updatedBy: op.userId, updatedAt: sql`now()` }).where(eq(providerLiveSetting.provider, "mengantar"));
  });
}

// ── T-241 (ADR-0018 decision 10): the switch for accounts that stores ask Bukalaris to open ─────────────────────────
// Separate from the one above: sellers' own keys work whatever this says. Opening takes two operators, closing and resuming one.
const ACCOUNT_REQUESTS_ON = { actionKey: "providers.account_requests_on", targetKind: "provider_account_requests_switch", targetId: "mengantar" } as const;
const accountRequestsPayload = z.strictObject({ provider: z.literal("mengantar"), accountRequestsOpen: z.literal(true), revision: z.number().int().nonnegative() });
const WAITING = ["queued", "unknown", "key_pending", "restricted"] as const satisfies readonly (typeof MENGANTAR_REQUEST_STATES)[number][];

export type AccountRequestsSetting = {
  open: boolean;
  /** Mengantar refused Bukalaris itself: every request waits until an operator resumes. */
  blockedAt: Date | null;
  revision: number;
  mayAsk: boolean;
  request: ShippingRequest<{ revision: number }> | null;
  /** The requests that are not finished, the oldest first, at most 50. */
  waiting: { id: number; storeId: number; storeName: string; environment: string; state: MengantarRequestState; resultCode: string | null; attempts: number; createdAt: Date }[];
  waitingTotal: number;
};
export async function mengantarAccountRequestsSetting(op: OperatorScope): Promise<AccountRequestsSetting> {
  await requirePlatformCap(op, "shipping.manage");
  const R = storeMengantarRequest;
  const [row] = await op.exec.select({ open: providerLiveSetting.accountRequestsOpen, blockedAt: providerLiveSetting.accountRequestsBlockedAt, revision: providerLiveSetting.revision }).from(providerLiveSetting).where(eq(providerLiveSetting.provider, "mengantar"));
  const waiting = await op.exec.select({ id: R.id, storeId: R.storeId, storeName: store.name, environment: R.environment, state: R.state, resultCode: R.resultCode, attempts: R.attempts, createdAt: R.createdAt }).from(R).innerJoin(store, eq(store.id, R.storeId)).where(inArray(R.state, [...WAITING])).orderBy(asc(R.id)).limit(50);
  const [total] = await op.exec.select({ n: count() }).from(R).where(inArray(R.state, [...WAITING]));
  const mayAsk = await hasPlatformCap(op, "providers.manage");
  const r = mayAsk ? await liveApproval(op, ACCOUNT_REQUESTS_ON) : null;
  const asked = accountRequestsPayload.safeParse(r?.payload);
  const revisionNow = row?.revision ?? 0;
  return { open: row?.open ?? false, blockedAt: row?.blockedAt ?? null, revision: revisionNow, mayAsk, waiting, waitingTotal: total!.n,
    request: r && asked.success ? { id: r.id, step: r.step, status: r.status, reason: r.reason, asked: asked.data, stale: asked.data.revision !== revisionNow } : null };
}

/** Step 1 of opening; a second operator decides in the approvals screen. */
export async function requestMengantarAccountRequestsOn(op: OperatorScope, raw: unknown): Promise<{ approvalId: number }> {
  await requirePlatformCap(op, "shipping.manage");
  const input = requestInput.parse(raw);
  const current = await mengantarAccountRequestsSetting(op);
  if (current.revision !== input.revision) throw new DomainError("conflict", "Pengaturan berubah; muat ulang halaman sebelum mengajukan.");
  if (current.open) throw new DomainError("conflict", "Permintaan akun sudah dibuka.");
  const request = await requestApproval(op, { ...ACCOUNT_REQUESTS_ON, payload: { provider: "mengantar", accountRequestsOpen: true, revision: input.revision }, reason: input.reason });
  return { approvalId: request.id };
}

const ACCOUNT_REQUESTS_CHANGE = { capability: "shipping.manage", targetKind: "provider_live_setting", targetId: "mengantar", reasonCode: "account_requests_switch" } as const;
const writeAccountRequests = async (tx: Tx, op: OperatorScope, expected: number, set: Partial<typeof providerLiveSetting.$inferInsert>) => {
  await lockedRow(tx, op.userId, expected);
  await tx.update(providerLiveSetting).set({ ...set, revision: expected + 1, updatedBy: op.userId, updatedAt: sql`now()` }).where(eq(providerLiveSetting.provider, "mengantar"));
};

/** Step 2: the actor's own approved request, consumed once, bound to the revision it was asked at. Requests that waited go on. */
export async function runApprovedMengantarAccountRequests(op: OperatorScope, approvalId: number): Promise<void> {
  await requirePlatformCap(op, "shipping.manage");
  const { payload, reason: why } = await approvedRequest(op.exec, op, approvalId, ACCOUNT_REQUESTS_ON, accountRequestsPayload);
  await consoleMutation(op, { ...ACCOUNT_REQUESTS_CHANGE, action: "provider.account_requests.on", reason: why.slice(0, 300) }, async (tx) => {
    await writeAccountRequests(tx, op, payload.revision, { accountRequestsOpen: true });
    await consumeApproval(tx, op, { ...ACCOUNT_REQUESTS_ON, approvalId, payloadSha256: payloadHash(payload) });
    await wakeOpenRequests(tx);
  });
}

/** Immediate. A request that waits stays saved and goes on when the switch is opened again. */
export async function closeMengantarAccountRequests(op: OperatorScope, raw: unknown): Promise<void> {
  const input = requestInput.parse(raw);
  await consoleMutation(op, { ...ACCOUNT_REQUESTS_CHANGE, action: "provider.account_requests.off", reason: input.reason }, (tx) => writeAccountRequests(tx, op, input.revision, { accountRequestsOpen: false }));
}

/** After a refusal of Bukalaris itself was solved with Mengantar. Opens nothing: the switch stays as it was. */
export async function resumeMengantarAccountRequests(op: OperatorScope, raw: unknown): Promise<void> {
  const input = requestInput.parse(raw);
  await consoleMutation(op, { ...ACCOUNT_REQUESTS_CHANGE, action: "provider.account_requests.resume", reason: input.reason }, async (tx) => {
    await writeAccountRequests(tx, op, input.revision, { accountRequestsBlockedAt: null });
    await wakeOpenRequests(tx);
  });
}
