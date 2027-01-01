import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db, Executor, Tx } from "../client.ts";
import { normalizePhone } from "../buyer/normalize.ts";
import { consumeSellerStepUp } from "../ledger/stepup.ts";
import { backoffMs, enqueue } from "../ops/jobs/jobs.ts";
import { DomainError, requireCap, requireRead, type SellerScope } from "../platform/scoped.ts";
import { assertSellerTermsAccepted } from "../platform/terms.ts";
import { surfaceOriginsFromEnv } from "../platform/host.ts";
import { withStore } from "../platform/tenant.ts";
import { auditLog, job, membership, store, user } from "../schema.ts";
import { FakeMengantarAccounts, type AccountRefusal, type MengantarAccountPort } from "./mengantar/account-port.ts";
import { mengantarRotationRecorded } from "./mengantar/gate.ts";
import { MENGANTAR_REQUEST_STATES, PROVIDER_ENVIRONMENTS, storeMengantarConsent, storeMengantarRequest, storeShippingAccount, type MengantarRequestState } from "./schema-accounts.ts";
import { providerLiveSetting } from "./schema-shipping.ts";
import { sellerTransport } from "./seller.ts";

// T-241 (ADR-0018): the store owner asks Bukalaris to open the store's Mengantar account. The web process saves the consent and the request; only the
// worker calls the provider, through `MengantarAccountPort`. Invariants, each with a named test in test/t241-mengantar-request.test.ts:
// - No request without the owner's fresh step-up, consent and verified login e-mail (service and `mengantar_request_guard`).
// - A request keeps one random external id and one consent for life. Before a call leaves, the state is already `unknown`; an unknown outcome is looked
//   up by that id first and then asked again with the same identity.
// - An account id is used only when the lookup by our own id returns it and no other request or store has it.
// - A key is sealed only by the claim that is still current, into the empty account row that claim read. Nothing replaces a pasted key.
// - The switch, the gate and the store status are checked before every round; one refusal of Bukalaris itself stops them all.

const REQ = storeMengantarRequest;
const CONSENT = storeMengantarConsent;
const SHIP = storeShippingAccount;
export const MENGANTAR_REQUEST_JOB = "shipping.account_request";
/** The version of the consent text the owner sees. A new text is a new number, and an old number is refused. */
export const MENGANTAR_CONSENT_VERSION = 1;
/** The two agreements of that version, each with its own box. A test pins the text to the number, so a changed word needs a new version. */
export const MENGANTAR_CONSENT_TEXT = {
  data: "Saya minta Bukalaris mengirim nama, nomor HP dan email di atas ke Mengantar untuk membuka akun Mengantar atas nama saya. Kunci akun itu disimpan Bukalaris dan dipakai untuk pengiriman toko ini. Saldo dan uang COD di akun itu milik saya.",
  terms: "Saya sudah membaca dan setuju dengan Syarat dan Kebijakan Privasi Mengantar.",
} as const;
/** Bound to the action of a provider key; the subject keeps it apart from a pasted key and the webhook secret. */
export const MENGANTAR_REQUEST_PROOF = { action: "integrations.provider_key", subjectId: "mengantar_request" } as const;
/** Longer than one round of calls. Every adapter must time out well below it. */
const LEASE_MS = 5 * 60_000;
const FINAL: MengantarRequestState[] = ["connected", "email_taken", "needs_input", "cancelled", "closed"];
const OPEN = MENGANTAR_REQUEST_STATES.filter((s) => !FINAL.includes(s));
/** Loaded on use, as in `seller.ts`: that module pulls in checkout and the payment jobs. */
const providerAccounts = () => import("../payments/provider-accounts.ts");
const now = () => sql`now()`;
const inMs = (ms: number) => sql`now() + ${ms} * interval '1 millisecond'`;

// ── The seller ────────────────────────────────────────────────────────────────────────────────────────────────
const STATUS = { id: REQ.id, environment: REQ.environment, state: REQ.state, resultCode: REQ.resultCode, resultField: REQ.resultField, nextTryAt: REQ.nextTryAt, createdAt: REQ.createdAt };
export type MengantarRequestStatus = { id: number; environment: "sandbox" | "production"; state: MengantarRequestState; resultCode: string | null; resultField: "name" | "email" | "phone" | null; nextTryAt: Date | null; createdAt: Date };

const requestInput = z.strictObject({
  environment: z.enum(PROVIDER_ENVIRONMENTS, { error: "Pilih lingkungan: sandbox atau produksi." }),
  name: z.string().trim().min(3, "Nama minimal 3 karakter.").max(100, "Nama maksimal 100 karakter.").regex(/^[^\p{C}]+$/u, "Nama berisi karakter yang tidak bisa dipakai."),
  phone: z.string().max(40, "Nomor HP terlalu panjang."),
  consent: z.literal(true, { error: "Centang persetujuan pengiriman data sebelum melanjutkan." }),
  terms: z.literal(true, { error: "Centang persetujuan Syarat dan Kebijakan Privasi Mengantar sebelum melanjutkan." }),
  textVersion: z.literal(MENGANTAR_CONSENT_VERSION, { error: "Teks persetujuan sudah berubah. Muat ulang halaman lalu baca lagi." }),
});

/** The switch of the feature (`off` without a row) and the stop after a refusal of Bukalaris itself. */
async function requestsStopped(exec: Executor): Promise<"paused" | "blocked" | null> {
  const [s] = await exec.select({ open: providerLiveSetting.accountRequestsOpen, blockedAt: providerLiveSetting.accountRequestsBlockedAt }).from(providerLiveSetting).where(eq(providerLiveSetting.provider, "mengantar"));
  return !s?.open ? "paused" : s.blockedAt ? "blocked" : null;
}
/** One writer at a time per store: two clicks, or a click beside a pasted key. */
const lockRequests = (tx: Tx, storeId: number) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`mengantar_request:${storeId}`}, 0))`);
const openRequests = (tx: Tx, storeId: number) => tx.select(STATUS).from(REQ).where(and(eq(REQ.storeId, storeId), inArray(REQ.state, OPEN)));
/**
 * Starts the work on a request unless a job for it waits. One that runs may have decided to stop already, so it does not count; the claim keeps the
 * wait the provider asked for. The row lock puts this before or after a claim as a whole: a claim that comes later reads what this transaction wrote.
 */
async function wake(tx: Tx, storeId: number, requestId: number): Promise<void> {
  await tx.select({ id: REQ.id }).from(REQ).where(and(eq(REQ.storeId, storeId), eq(REQ.id, requestId))).for("update");
  const [live] = await tx.select({ id: job.id }).from(job).where(and(eq(job.storeId, storeId), eq(job.kind, MENGANTAR_REQUEST_JOB), eq(job.status, "pending"), sql`${job.payload}->>'requestId' = ${String(requestId)}`)).limit(1);
  if (!live) await enqueue(tx, { kind: MENGANTAR_REQUEST_JOB, storeId, key: `${requestId}:${randomUUID()}`, payload: { requestId } });
}
/** The ended requests that opened an account this owner still holds, newest first: same person, same verified address as in the consent. One that a pasted key closed counts too. */
const ownConnected = (tx: Tx, scope: SellerScope) =>
  tx.select({ id: REQ.id, environment: REQ.environment }).from(REQ).innerJoin(CONSENT, and(eq(CONSENT.storeId, REQ.storeId), eq(CONSENT.id, REQ.consentId)))
    .innerJoin(user, and(eq(user.id, CONSENT.userId), eq(user.email, CONSENT.accountEmail), eq(user.emailVerified, true)))
    .where(and(eq(REQ.storeId, scope.storeId), inArray(REQ.state, ["connected", "closed"]), REQ.hasAccount, eq(CONSENT.userId, scope.userId))).orderBy(desc(REQ.id));
const audit = (tx: Tx, scope: SellerScope, action: string, requestId: number, reason: string) =>
  tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "integrations.manage", action, subjectKind: "mengantar_request", subjectId: String(requestId), accessLevel: "write", outcome: "allowed", reason });

/**
 * Saves the owner's consent and request in one transaction with the consumed step-up, and leaves the rest to the worker. While a request is open
 * the same row comes back, whatever is typed, and a round that had stopped is started again.
 */
export async function requestMengantarAccount(scope: SellerScope, raw: unknown, proofId: string): Promise<MengantarRequestStatus> {
  requireCap(scope, "integrations.manage");
  const input = requestInput.parse(raw);
  const phone = normalizePhone(input.phone);
  if (!phone) throw new DomainError("invalid_phone", "Isi nomor HP Indonesia yang aktif, misalnya 081234567890.");
  return withStore(scope.exec, scope.storeId, async (tx) => {
    await lockRequests(tx, scope.storeId);
    const stopped = await requestsStopped(tx);
    const rows = await openRequests(tx, scope.storeId);
    // One that waits for a person holds its own environment only.
    const open = rows.find((r) => r.environment === input.environment) ?? rows.find((r) => r.state !== "restricted");
    if (open) {
      if (open.environment !== input.environment) throw new DomainError("request_open", "Masih ada permintaan akun kurir di lingkungan lain. Selesaikan atau batalkan dulu.");
      if (!stopped && open.state !== "restricted") await wake(tx, scope.storeId, open.id);
      return open;
    }
    if (stopped) throw new DomainError("requests_off", "Pembuatan akun kurir sedang tidak tersedia. Kamu tetap bisa menempel kunci dari akunmu sendiri.");
    await sellerTransport(tx, input.environment);
    const [s] = await tx.select({ status: store.status }).from(store).where(eq(store.id, scope.storeId));
    if (s?.status !== "active") throw new DomainError("store_inactive", "Toko ini sedang tidak aktif.");
    await assertSellerTermsAccepted(tx, scope.storeId);
    const [account] = await tx.select({ status: SHIP.status }).from(SHIP).where(and(eq(SHIP.storeId, scope.storeId), eq(SHIP.kind, "seller_owned")));
    if (account?.status === "active") throw new DomainError("already_connected", "Toko ini sudah terhubung ke akun kurir.");
    // The account of that address exists already: a second request would only be told so. Its key is fetched again instead.
    if ((await ownConnected(tx, scope)).some((r) => r.environment === input.environment)) throw new DomainError("reconnect_instead", "Akun kurir tokomu sudah pernah dibuat. Pakai Sambungkan lagi.");
    if (!account) await assertCutover(tx, scope.storeId, input.environment);
    const [me] = await tx.select({ email: user.email, verified: user.emailVerified }).from(user).where(eq(user.id, scope.userId));
    if (!me?.verified) throw new DomainError("email_unverified", "Verifikasi dulu email akunmu. Akun kurir hanya dibuat dengan email yang terbukti milikmu.");
    await consumeSellerStepUp(tx, scope, proofId, MENGANTAR_REQUEST_PROOF);
    // Explicit columns: the application role holds INSERT on exactly these (migration 0077); the database makes the external id.
    const [consent] = await tx.execute<{ id: string }>(sql`insert into public.store_mengantar_consent (store_id, user_id, text_version, account_name, account_email, account_phone) values (${scope.storeId}, ${scope.userId}, ${input.textVersion}, ${input.name}, ${me.email}, ${phone}) returning id`);
    const [made] = await tx.execute<{ id: string }>(sql`insert into public.store_mengantar_request (store_id, environment, consent_id, step_up_ref) values (${scope.storeId}, ${input.environment}, ${consent!.id}::bigint, ${proofId}::uuid) returning id`);
    const id = Number(made!.id);
    await audit(tx, scope, "courier_account.request.create", id, `environment=${input.environment}; consent=${input.textVersion}`);
    await enqueue(tx, { kind: MENGANTAR_REQUEST_JOB, storeId: scope.storeId, key: String(id), payload: { requestId: id } });
    return (await openRequests(tx, scope.storeId)).find((r) => r.id === id)!;
  });
}

/** A store with platform money in flight cannot get an own account yet (T-107). Asked before an account is opened that could not be connected; nothing is kept. */
async function assertCutover(tx: Tx, storeId: number, environment: "sandbox" | "production"): Promise<void> {
  const undo = new Error("undo");
  await tx
    .transaction(async (probe) => {
      await (await providerAccounts()).lockedAccount(probe, storeId, "mengantar", environment);
      throw undo;
    })
    .catch(async (err: unknown) => {
      if (err !== undo) throw (await import("../ledger/boundary.ts")).cutoverError(err);
    });
}

export type MengantarAccountView = {
  connected: boolean;
  /** The rest is for the owner only. */
  available?: boolean;
  /** The stored key came from a request, not from a pasted key. */
  viaRequest?: boolean;
  /** The newest request, and its login e-mail when this owner made it. */
  request?: (MengantarRequestStatus & { email: string | null }) | null;
  /** Where `reconnectMengantarAccount` would be accepted now. */
  reconnect?: ("sandbox" | "production")[];
};
/** What the seller may know. Staff see only whether the store is connected. */
export async function mengantarAccountRequest(scope: SellerScope): Promise<MengantarAccountView> {
  requireRead(scope, "shipping.read");
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const owner = scope.role === "owner";
    // The request before the account: the worker ends both at once, and a round that ends between the two reads then shows as still waiting, which the
    // screen asks about again. The other way round it would show as ended without an account, for good.
    const [row] = owner ? await tx.select({ ...STATUS, by: CONSENT.userId, sent: CONSENT.accountEmail }).from(REQ).innerJoin(CONSENT, and(eq(CONSENT.storeId, REQ.storeId), eq(CONSENT.id, REQ.consentId))).where(eq(REQ.storeId, scope.storeId)).orderBy(desc(REQ.id)).limit(1) : [];
    const open = owner ? await openRequests(tx, scope.storeId) : [];
    const [account] = await tx.select({ status: SHIP.status, via: SHIP.connectedVia, environment: SHIP.environment }).from(SHIP).where(and(eq(SHIP.storeId, scope.storeId), eq(SHIP.kind, "seller_owned")));
    const connected = account?.status === "active";
    if (!owner) return { connected };
    const available = (await requestsStopped(tx)) === null;
    const viaRequest = connected && account?.via === "request";
    const reconnect = !available || (connected && !viaRequest) || open.length > 0 ? [] : (await ownConnected(tx, scope)).map((r) => r.environment).filter((e) => !connected || e === account?.environment);
    if (!row) return { connected, available, viaRequest, request: null, reconnect };
    const { by, sent, ...request } = row;
    return { connected, available, viaRequest, request: { ...request, email: by === scope.userId ? sent : null }, reconnect: [...new Set(reconnect)] };
  });
}

const reconnectInput = z.strictObject({ environment: z.enum(PROVIDER_ENVIRONMENTS), requestProofId: z.string(), keyProofId: z.string() });
/**
 * Fetches the current key of the account this owner had opened: after the key changed at Mengantar, or after the owner removed it here. The stored
 * key goes first, with its own step-up, in the same transaction; the worker then fills the empty account as the first time. So the worker still
 * never replaces a key, and a pasted one is never touched: it has to be removed by the owner before.
 */
export async function reconnectMengantarAccount(scope: SellerScope, raw: unknown): Promise<void> {
  requireCap(scope, "integrations.manage");
  const input = reconnectInput.parse(raw);
  await withStore(scope.exec, scope.storeId, async (tx) => {
    await lockRequests(tx, scope.storeId);
    if (await requestsStopped(tx)) throw new DomainError("requests_off", "Menyambungkan lagi sedang tidak tersedia. Kamu tetap bisa menempel kunci dari akunmu sendiri.");
    await sellerTransport(tx, input.environment); // before the stored key goes: a closed gate must not cost the store its connection
    const [s] = await tx.select({ status: store.status }).from(store).where(eq(store.id, scope.storeId));
    if (s?.status !== "active") throw new DomainError("store_inactive", "Toko ini sedang tidak aktif.");
    if ((await openRequests(tx, scope.storeId)).length > 0) throw new DomainError("request_open", "Masih ada permintaan akun yang berjalan. Tunggu sampai selesai.");
    const mine = (await ownConnected(tx, scope)).find((r) => r.environment === input.environment);
    if (!mine) throw new DomainError("no_account", "Tidak ada akun kurir yang kamu buat lewat Bukalaris dengan email masukmu sekarang. Tempel kunci dari akunmu.");
    const [account] = await tx.select({ status: SHIP.status, via: SHIP.connectedVia, environment: SHIP.environment }).from(SHIP).where(and(eq(SHIP.storeId, scope.storeId), eq(SHIP.kind, "seller_owned"))).for("update");
    if (account?.status === "active") {
      if (account.via !== "request" || account.environment !== input.environment) throw new DomainError("own_key", "Toko ini memakai kunci lain. Hapus dulu kunci itu kalau mau memakai akun yang dibuatkan.");
      await (await providerAccounts()).removeStoredKey(tx, scope, "mengantar", input.keyProofId);
    }
    await consumeSellerStepUp(tx, scope, input.requestProofId, MENGANTAR_REQUEST_PROOF);
    await tx.update(REQ).set({ state: "key_pending", stepUpRef: input.requestProofId, generation: sql`${REQ.generation} + 1`, updatedAt: now() }).where(and(eq(REQ.storeId, scope.storeId), eq(REQ.id, mine.id)));
    await audit(tx, scope, "courier_account.request.reconnect", mine.id, `environment=${input.environment}`);
    await wake(tx, scope.storeId, mine.id);
  });
}

/** "Cek lagi": starts the work again on a request that still waits but has no job left. Sends nothing itself and skips no wait. */
export async function wakeMengantarRequest(scope: SellerScope): Promise<void> {
  requireCap(scope, "integrations.manage");
  await withStore(scope.exec, scope.storeId, async (tx) => {
    await lockRequests(tx, scope.storeId);
    if (await requestsStopped(tx)) throw new DomainError("requests_off", "Pembuatan akun sedang dihentikan sementara. Permintaanmu tetap tersimpan dan dilanjutkan otomatis.");
    for (const r of await openRequests(tx, scope.storeId)) if (r.state !== "restricted") await wake(tx, scope.storeId, r.id);
  });
}

/** In the transaction of an operator who opens or resumes the requests: what waited goes on, without its owner having to come back. */
export async function wakeOpenRequests(tx: Tx): Promise<void> {
  if (await requestsStopped(tx)) return; // resumed while the switch is closed, or opened while Mengantar still refuses
  for (const r of await tx.select({ id: REQ.id, storeId: REQ.storeId }).from(REQ).where(and(inArray(REQ.state, OPEN), ne(REQ.state, "restricted"))).orderBy(REQ.id)) await wake(tx, r.storeId, r.id);
}

/** Only before the first call: after it an account may exist. Works while billing is read-only, like every other way to take access away. */
export async function cancelMengantarRequest(scope: SellerScope): Promise<void> {
  requireCap(scope, "integrations.revoke");
  await withStore(scope.exec, scope.storeId, async (tx) => {
    await lockRequests(tx, scope.storeId);
    const [gone] = await tx.update(REQ).set({ state: "cancelled", generation: sql`${REQ.generation} + 1`, updatedAt: now() }).where(and(eq(REQ.storeId, scope.storeId), eq(REQ.state, "queued"), eq(REQ.attempts, 0))).returning({ id: REQ.id });
    if (!gone) throw new DomainError("not_cancellable", "Permintaan ini sudah dikirim atau tidak ada, jadi tidak bisa dibatalkan.");
    await audit(tx, scope, "courier_account.request.cancel", gone.id, "before_first_call");
  });
}

// ── The paste path (`saveProviderKey`) ──────────────────────────────────────────────────────────────────────────
/**
 * In the transaction that saves the pasted key: closes an open request, whatever its state (ADR-0018 decision 2: pasting never waits for this
 * feature). An answer that comes later finds a newer generation and is dropped. The audit keeps the state it left: from `unknown` or
 * `key_pending` an account may exist at the provider that this store does not use.
 */
export async function closeForPaste(tx: Tx, scope: SellerScope): Promise<void> {
  await lockRequests(tx, scope.storeId);
  const open = await openRequests(tx, scope.storeId).for("update"); // a claim that comes later finds `closed`
  for (const r of open) {
    await tx.update(REQ).set({ state: "closed", generation: sql`${REQ.generation} + 1`, updatedAt: now() }).where(and(eq(REQ.storeId, scope.storeId), eq(REQ.id, r.id)));
    await audit(tx, scope, "courier_account.request.close", r.id, `own_key; from=${r.state}`);
  }
}

// ── The worker ─────────────────────────────────────────────────────────────────────────────────────────────────
let port: MengantarAccountPort | null = null;
/** Test seam, and the place where the private adapter is installed. */
export function setMengantarAccountPort(p: MengantarAccountPort | null): void { port = p; }
let localFake: FakeMengantarAccounts | undefined;
/** The fake only where the other fakes of sellers' providers may run (`fakeCheckAllowed`: outside production, or the loopback harness); else nothing until an adapter is installed. */
export const mengantarAccountPort = async (): Promise<MengantarAccountPort | null> => port ?? ((await providerAccounts()).fakeCheckAllowed(null) ? (localFake ??= new FakeMengantarAccounts()) : null);

/** `retryAfterMs`: this round is not the last one. Without it the job is done, whatever the state says. */
export type RequestRound = { state: MengantarRequestState | "gone" | "superseded"; stopped?: string; retryAfterMs?: number };
type Claim = { id: number; storeId: number; storeName: string; userId: string; environment: "sandbox" | "production"; externalId: string; stepUpRef: string; name: string; email: string; phone: string; prior: MengantarRequestState; ownerIsCurrent: boolean; attempts: number; generation: number; accountId: string | null; accountRevision: number };

/** Why no call may leave now, or null. A port and a courier connection of different kinds never mix, so a made-up key never meets the real provider. */
async function stopReason(exec: Executor, environment: "sandbox" | "production", p: MengantarAccountPort | null): Promise<string | null> {
  const stopped = await requestsStopped(exec);
  if (stopped) return stopped;
  if (!p || (p.mode === "live" && !mengantarRotationRecorded())) return "paused";
  try {
    return (await sellerTransport(exec, environment)).mode === p.mode ? null : "paused";
  } catch (err) {
    if (err instanceof DomainError) return "paused";
    throw err;
  }
}

/** Takes the lease and writes `unknown` before anything is sent. A round that may not start changes nothing but the reason. */
async function claim(db: Db, requestId: number, p: MengantarAccountPort | null): Promise<Claim | RequestRound> {
  return db.transaction(async (tx) => {
    const [r] = await tx
      .select({ id: REQ.id, storeId: REQ.storeId, storeName: store.name, storeStatus: store.status, userId: CONSENT.userId, environment: REQ.environment, externalId: REQ.externalId, stepUpRef: REQ.stepUpRef, name: CONSENT.accountName, email: CONSENT.accountEmail, phone: CONSENT.accountPhone, prior: REQ.state, attempts: REQ.attempts, generation: REQ.generation, accountId: REQ.providerAccountId,
        leaseMs: sql<number | null>`ceil(extract(epoch from ${REQ.leaseUntil} - now()) * 1000)::float8`, waitMs: sql<number | null>`ceil(extract(epoch from ${REQ.nextTryAt} - now()) * 1000)::float8` })
      .from(REQ)
      .innerJoin(CONSENT, and(eq(CONSENT.storeId, REQ.storeId), eq(CONSENT.id, REQ.consentId)))
      .innerJoin(store, eq(store.id, REQ.storeId))
      .where(eq(REQ.id, requestId))
      .for("update", { of: REQ });
    if (!r) return { state: "gone" };
    if (FINAL.includes(r.prior) || r.prior === "restricted") return { state: r.prior };
    const wait = Math.max(r.leaseMs ?? 0, r.waitMs ?? 0);
    if (wait > 0) return { state: r.prior, retryAfterMs: wait };
    const stop = async (code: string): Promise<RequestRound> => {
      await tx.update(REQ).set({ resultCode: code, updatedAt: now() }).where(eq(REQ.id, r.id));
      return { state: r.prior, stopped: code };
    };
    const why = r.storeStatus !== "active" ? "store_inactive" : await stopReason(tx, r.environment, p);
    if (why) return stop(why);
    const end = async (state: "closed" | "restricted", code: string): Promise<RequestRound> => {
      await tx.update(REQ).set({ state, resultCode: code, generation: r.generation + 1, updatedAt: now() }).where(eq(REQ.id, r.id));
      await tellOwners(tx, r, state, code);
      return { state };
    };
    const [account] = await tx.select({ status: SHIP.status, revision: SHIP.revision }).from(SHIP).where(and(eq(SHIP.storeId, r.storeId), eq(SHIP.kind, "seller_owned")));
    if (account?.status === "active") return end("closed", "own_key");
    const owner = await requesterIsOwner(tx, r);
    // The money of the account goes to whoever holds that e-mail. An account that exists already waits for a person; after `unknown` the lookup decides.
    if (!owner && r.prior !== "unknown") return end(r.accountId ? "restricted" : "closed", "owner_changed");
    const [c] = await tx.update(REQ).set({ state: r.prior === "queued" ? "unknown" : r.prior, attempts: r.attempts + 1, generation: r.generation + 1, leaseUntil: inMs(LEASE_MS), nextTryAt: null, resultCode: null, updatedAt: now() }).where(eq(REQ.id, r.id)).returning({ attempts: REQ.attempts, generation: REQ.generation });
    return { ...r, ...c!, ownerIsCurrent: owner, accountRevision: account?.revision ?? 0 };
  });
}

/** Writes the end of a round, only while the claim is still the current one. */
async function settle(exec: Executor, c: Claim, set: Partial<Record<keyof typeof REQ.$inferInsert, unknown>>): Promise<boolean> {
  const rows = await exec.update(REQ).set({ leaseUntil: null, updatedAt: now(), ...set } as Partial<typeof REQ.$inferInsert>).where(and(eq(REQ.id, c.id), eq(REQ.generation, c.generation), inArray(REQ.state, OPEN))).returning({ id: REQ.id });
  return rows.length === 1;
}

/** The request ended or stopped without an account the store can use, while its owner was away. No identity, key or provider text in the mail. */
async function tellOwners(tx: Tx, r: { storeId: number; storeName: string }, state: MengantarRequestState, code: string | null): Promise<void> {
  const what = state === "email_taken" ? "Email masukmu sudah terdaftar di Mengantar. Masuk ke akun itu, lalu tempel kuncinya di Bukalaris."
    : state === "needs_input" ? "Ada data yang ditolak Mengantar. Periksa lagi datanya, lalu kirim permintaan baru."
    : state === "restricted" ? "Permintaan ini perlu dicek oleh tim Bukalaris. Hubungi kami, atau tempel kunci dari akun Mengantar milikmu sendiri."
    : state === "closed" && code === "owner_changed" ? "Pemilik toko atau email masuknya berubah, jadi permintaan ini dihentikan."
    : null;
  if (!what) return;
  const { notifyOwners } = await import("../ops/jobs/notify.ts");
  await notifyOwners(tx, r.storeId, `Akun Mengantar toko ${r.storeName} belum terhubung`, `${what}\n\nBuka halaman Pembayaran & kurir: ${surfaceOriginsFromEnv(process.env).appOrigin}/seller/payments?buka=mengantar#mengantar`);
}

/** What `result_code` can hold; any other code is only "it did not connect". */
const resultCode = (code: string) => (/^[a-z_]{1,40}$/.test(code) ? code : "not_connected");
/** What the row can hold of an answer. Anything else is an answer that says nothing. */
const usable = (r: { accountId?: string; field?: string }) => (r.accountId === undefined || /^\S{1,100}$/.test(r.accountId)) && (r.field === undefined || ["name", "email", "phone"].includes(r.field));
const isDuplicate = (err: unknown) => ((err as { cause?: { code?: string } })?.cause?.code ?? (err as { code?: string })?.code) === "23505";

const answer = async <T extends { outcome: string; accountId?: string; field?: string }>(call: () => Promise<T>): Promise<T | { outcome: "unknown" }> => {
  try {
    const r = await call();
    return usable(r) ? r : { outcome: "unknown" };
  } catch {
    return { outcome: "unknown" }; // the text of the error is never read: it may carry what the provider said
  }
};

/** The consent belongs to that owner and that address; the store has to be open for it. Asked again in the transaction that stores the key. */
export async function assertRequesterCurrent(tx: Tx, r: { storeId: number; userId: string; email: string }): Promise<void> {
  const [s] = await tx.select({ status: store.status }).from(store).where(eq(store.id, r.storeId));
  if (s?.status !== "active") throw new DomainError("store_inactive", "Toko ini sedang tidak aktif.");
  if (!(await requesterIsOwner(tx, r))) throw new DomainError("owner_changed", "Pemilik atau email pemilik toko sudah berubah.");
}
const requesterIsOwner = async (tx: Tx, r: { storeId: number; userId: string; email: string }) =>
  (await tx.select({ id: user.id }).from(user).innerJoin(membership, and(eq(membership.userId, user.id), eq(membership.storeId, r.storeId), eq(membership.role, "owner"))).where(and(eq(user.id, r.userId), eq(user.email, r.email), eq(user.emailVerified, true)))).length > 0;

/** One round of a request: look up, open, prove the account is ours, fetch its key, connect. Every provider call is outside a transaction. */
export async function runMengantarRequest(db: Db, requestId: number, p?: MengantarAccountPort | null): Promise<RequestRound> {
  try {
    return await round(db, requestId, p === undefined ? await mengantarAccountPort() : p);
  } catch (err) {
    throw new MengantarRequestFailed(err);
  }
}

async function round(db: Db, requestId: number, p: MengantarAccountPort | null): Promise<RequestRound> {
  const claimed = await claim(db, requestId, p);
  if (!("externalId" in claimed) || !p) return claimed as RequestRound;
  const c = claimed;
  const done = async (state: MengantarRequestState, set: Parameters<typeof settle>[2] = {}): Promise<RequestRound> =>
    db.transaction(async (tx) => {
      if (!(await settle(tx, c, { state, ...set }))) return { state: "superseded" };
      await tellOwners(tx, c, state, (set.resultCode as string | undefined) ?? null);
      return { state };
    });
  /** Writes which account this request has; the index decides when two requests are told the same one at the same time. */
  const keep = async (id: string, state: MengantarRequestState, set: Parameters<typeof settle>[2]): Promise<RequestRound> => {
    try {
      return await done(state, { providerAccountId: id, ...set });
    } catch (err) {
      if (isDuplicate(err)) return done("restricted", { resultCode: "account_conflict" });
      throw err;
    }
  };
  const again = async (state: MengantarRequestState, code: string, atLeastMs = 0): Promise<RequestRound> => {
    const ms = Math.max(backoffMs(c.attempts), atLeastMs);
    return (await settle(db, c, { state, resultCode: code, nextTryAt: inMs(ms) })) ? { state, retryAfterMs: ms } : { state: "superseded" };
  };
  // A clear refusal leaves an earlier unknown outcome unknown; only the first call can go back to `queued`.
  const known = (): MengantarRequestState => (c.accountId ? "key_pending" : c.prior);
  const refused = async (r: AccountRefusal): Promise<RequestRound> => {
    switch (r.outcome) {
      case "busy":
        return again(known(), "busy", Math.min(Math.max(Number.isFinite(r.retryAfterSec) ? r.retryAfterSec : 0, 1), 86_400) * 1000);
      case "restricted":
        return done("restricted", { resultCode: "restricted" });
      case "blocked": {
        // About Bukalaris, not about this store: its attempt does not count, and every other request stops at its next claim.
        // Only while the claim is current: an old answer does not stop everybody again after the stop was cleared.
        const ended = await db.transaction(async (tx): Promise<RequestRound> => {
          await tx.select({ p: providerLiveSetting.provider }).from(providerLiveSetting).where(eq(providerLiveSetting.provider, "mengantar")).for("update"); // the order of the operator's switch: the setting, then the requests
          if (!(await settle(tx, c, { state: known(), resultCode: "blocked", attempts: c.attempts - 1 }))) return { state: "superseded" };
          await tx.update(providerLiveSetting).set({ accountRequestsBlockedAt: sql`coalesce(${providerLiveSetting.accountRequestsBlockedAt}, now())` }).where(eq(providerLiveSetting.provider, "mengantar"));
          return { state: known(), stopped: "blocked" };
        });
        if (ended.stopped) console.log(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "shipping.account_request.blocked", storeId: c.storeId }));
        return ended;
      }
      default:
        return again(c.accountId ? "key_pending" : "unknown", "unknown");
    }
  };

  /** Another store has this account already, by a request or from the time before. */
  const taken = async (id: string) => {
    const [other] = await db.select({ id: REQ.id }).from(REQ).where(and(eq(REQ.environment, c.environment), eq(REQ.providerAccountId, id), ne(REQ.id, c.id))).limit(1);
    const [legacy] = await db.select({ id: SHIP.id }).from(SHIP).where(and(isNotNull(SHIP.mengantarSellerId), eq(SHIP.mengantarSellerId, id), ne(SHIP.storeId, c.storeId))).limit(1);
    return Boolean(other || legacy);
  };

  let proven = false;
  let accountId = c.accountId;
  if (c.prior === "unknown") {
    const found = await answer(() => p.find(c.externalId));
    if (found.outcome === "found") [accountId, proven] = [found.accountId, true];
    else if (found.outcome !== "none") return refused(found);
    if (!c.ownerIsCurrent && accountId && (await taken(accountId))) return done("restricted", { resultCode: "account_conflict" });
    if (!c.ownerIsCurrent) return accountId ? keep(accountId, "restricted", { resultCode: "owner_changed" }) : done("closed", { resultCode: "owner_changed", generation: c.generation + 1 });
  }
  if (!accountId) {
    const opened = await answer(() => p.open({ externalId: c.externalId, name: c.name, email: c.email, phone: c.phone }));
    if (opened.outcome === "email_taken") return done("email_taken", { resultCode: "email_taken" });
    if (opened.outcome === "needs_input") return done("needs_input", { resultCode: "needs_input", resultField: opened.field });
    if (opened.outcome === "opened") accountId = opened.accountId;
    else if (opened.outcome !== "key_pending") return refused(opened);
    c.prior = "unknown"; // an account may exist from here on, whatever the calls below answer
  }
  // The answer of `open` alone is not proof: the account must be the one that carries our own id.
  if (!proven) {
    const found = await answer(() => p.find(c.externalId));
    if (found.outcome === "none") return again(known(), "unknown");
    if (found.outcome !== "found") return refused(found);
    if (accountId && found.accountId !== accountId) return done("restricted", { resultCode: "account_mismatch" });
    accountId = found.accountId;
  }
  if (!c.accountId) {
    if (await taken(accountId!)) return done("restricted", { resultCode: "account_conflict" });
    const kept = await keep(accountId!, "key_pending", { leaseUntil: inMs(LEASE_MS) });
    if (kept.state !== "key_pending") return kept;
    c.accountId = accountId;
  }
  const key = await answer(() => p.currentKey(accountId!));
  if (key.outcome === "key_pending") return again("key_pending", "key_pending");
  if (key.outcome !== "key") return refused(key);
  try {
    await (await providerAccounts()).connectRequestedKey(db, c, key.apiKey, (tx) => settle(tx, c, { state: "connected", connectedAt: now(), resultCode: null, nextTryAt: null }));
    return { state: "connected" };
  } catch (err) {
    if (!(err instanceof DomainError)) throw err;
    if (err.code === "account_not_empty" || err.code === "owner_changed") return done("restricted", { resultCode: err.code });
    return again("key_pending", resultCode(err.code));
  }
}

/** An error nobody expected, without its text: that may name an account id or repeat what the provider said, and the job keeps the message. */
export class MengantarRequestFailed extends Error {
  constructor(err: unknown) {
    const code = err instanceof Error ? ((err.cause as { code?: unknown } | undefined)?.code ?? (err as { code?: unknown }).code) : undefined;
    super(`mengantar request failed: ${typeof code === "string" && /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : "unexpected"}`);
    this.name = "MengantarRequestFailed";
  }
}

/** The job's own next attempt is the retry; its message is only the state. */
export class MengantarRequestWaiting extends Error {
  readonly retryAfterMs: number;
  constructor(round: RequestRound) {
    super(`mengantar request waits: ${round.state}`);
    this.name = "MengantarRequestWaiting";
    this.retryAfterMs = round.retryAfterMs!;
  }
}
