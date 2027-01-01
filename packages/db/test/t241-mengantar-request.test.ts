import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { FakeProviderCheck, openProviderKey, removeProviderKey, saveProviderKey, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { withStore } from "../src/platform/tenant.ts";
import { auditLog, job, mailOutbox, membership, store, user } from "../src/schema.ts";
import { resealShippingCredentials } from "../src/shipping/accounts.ts";
import { cancelMengantarRequest, MENGANTAR_CONSENT_TEXT, MENGANTAR_CONSENT_VERSION, MENGANTAR_REQUEST_JOB, MENGANTAR_REQUEST_PROOF, mengantarAccountPort, mengantarAccountRequest, reconnectMengantarAccount, requestMengantarAccount, runMengantarRequest, setMengantarAccountPort, wakeMengantarRequest, wakeOpenRequests } from "../src/shipping/account-request.ts";
import { sealShippingKey } from "../src/shipping/credentials.ts";
import "../src/shipping/jobs.ts"; // the worker's registrations
import { FakeMengantarAccounts, type MengantarAccountPort } from "../src/shipping/mengantar/account-port.ts";
import { storeMengantarConsent, storeMengantarRequest, storeShippingAccount } from "../src/shipping/schema-accounts.ts";
import { closeMengantarAccountRequests, mengantarAccountRequestsSetting, requestMengantarAccountRequestsOn, resumeMengantarAccountRequests, runApprovedMengantarAccountRequests } from "../src/shipping/live-setting.ts";
import { fakeSellerMengantar } from "../src/shipping/seller.ts";
import { admin, db, DEFAULT_OPERATOR_CAPABILITIES, makeOperator, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { sessionOf, withoutGuard } from "./t37-fixtures.ts";
import { accountsOf, provision } from "./t48-fixtures.ts";

// T-241 (ADR-0018): the request for a Mengantar account, against the in-memory fake. Each invariant was broken once on purpose (BUILD-LOG 2027-01-01).

const PASTED = "PASTED-OWN-KEY-0123456789abcdef";
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.cause?.code ?? e.code ?? String(e));

let port: FakeMengantarAccounts;
beforeEach(async () => {
  port = new FakeMengantarAccounts();
  setMengantarAccountPort(port);
  setProviderCheckTransport(new FakeProviderCheck());
  await setting(true);
});
afterEach(() => {
  setMengantarAccountPort(null);
  setProviderCheckTransport(null);
  fakeSellerMengantar.accounts.clear();
  vi.restoreAllMocks();
});
const setting = (open: boolean, blocked = false) =>
  admin.execute(sql`insert into provider_live_setting (provider, updated_by, account_requests_open, account_requests_blocked_at) values ('mengantar', 'test', ${open}, case when ${blocked} then now() end)
    on conflict (provider) do update set account_requests_open = excluded.account_requests_open, account_requests_blocked_at = excluded.account_requests_blocked_at`);

type S = Awaited<ReturnType<typeof makeStore>> & { me: SellerScope; email: string };
async function shop(slug: string): Promise<S> {
  const s = await makeStore(slug);
  const [u] = await admin.update(user).set({ emailVerified: true }).where(eq(user.id, s.ownerId)).returning({ email: user.email });
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  return { ...s, me, email: u!.email };
}
const input = (over: Record<string, unknown> = {}) => ({ environment: "sandbox", name: "Budi Pemilik", phone: "0812-3456-7890", consent: true, terms: true, textVersion: MENGANTAR_CONSENT_VERSION, ...over });
const proof = (me: SellerScope) => issueSellerStepUp(me, MENGANTAR_REQUEST_PROOF);
const ask = async (s: S, over: Record<string, unknown> = {}) => (await requestMengantarAccount(s.me, input(over), await proof(s.me))).id;
const paste = async (s: S, apiKey = PASTED) => saveProviderKey(s.me, { provider: "mengantar", environment: "sandbox", apiKey, proofId: await issueSellerStepUp(s.me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
const req = async (id: number) => (await admin.select().from(storeMengantarRequest).where(eq(storeMengantarRequest.id, id)))[0]!;
const requests = () => admin.select().from(storeMengantarRequest);
const own = (storeId: number) => and(eq(storeShippingAccount.storeId, storeId), eq(storeShippingAccount.kind, "seller_owned"));
const account = async (storeId: number) => (await admin.select().from(storeShippingAccount).where(own(storeId)))[0];
/** The wait of the last round is over. */
const due = (id: number) => admin.execute(sql`update store_mengantar_request set next_try_at = null, lease_until = null where id = ${id}`);
/** An account exists and its key is not here yet, reached as the worker does. */
const pending = async (id: number, accountId: string) => {
  await admin.execute(sql`update store_mengantar_request set state = 'unknown', attempts = attempts + 1, generation = generation + 1 where id = ${id}`);
  await admin.execute(sql`update store_mengantar_request set state = 'key_pending', provider_account_id = ${accountId} where id = ${id}`);
};
const count = (call: string) => port.calls.filter((c) => c.call === call).length;
/** Another port around the fake: something happens while a call is on its way. */
const during = (call: "open" | "find" | "currentKey", what: () => Promise<unknown>): MengantarAccountPort => ({
  mode: "fake",
  open: async (i) => { const r = await port.open(i); if (call === "open") await what(); return r; },
  find: async (i) => { const r = await port.find(i); if (call === "find") await what(); return r; },
  currentKey: async (i) => { const r = await port.currentKey(i); if (call === "currentKey") await what(); return r; },
});

describe("T-241 the request", () => {
  it("saves consent, request and job without a provider call; the worker opens the account of the verified e-mail and connects it as the store's own", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    expect(port.calls).toEqual([]);
    const r = await req(id);
    expect(r).toMatchObject({ storeId: s.storeId, state: "queued", attempts: 0, environment: "sandbox" });
    expect(r.externalId).toMatch(/^bukalaris:sandbox:[0-9a-f-]{36}$/);
    expect((await admin.select().from(storeMengantarConsent))[0]).toMatchObject({ storeId: s.storeId, userId: s.ownerId, textVersion: MENGANTAR_CONSENT_VERSION, accountName: "Budi Pemilik", accountEmail: s.email, accountPhone: "6281234567890" });

    expect((await runOnce(platform, { workerId: "T241" })).filter((j) => j.kind === MENGANTAR_REQUEST_JOB)).toMatchObject([{ status: "done" }]);
    expect(port.calls[0]).toEqual({ call: "open", arg: { externalId: r.externalId, name: "Budi Pemilik", email: s.email, phone: "6281234567890" } });
    expect(await req(id)).toMatchObject({ state: "connected", attempts: 1, leaseUntil: null });
    expect(await account(s.storeId)).toMatchObject({ kind: "seller_owned", connectedVia: "request", status: "active", stepUpRef: r.stepUpRef, environment: "sandbox", lastResult: "ready", revision: 1 });
    expect(await openProviderKey(s.me, "mengantar")).toBe(port.accounts.get(r.externalId)!.apiKey);
    expect((await admin.select({ action: auditLog.action, reason: auditLog.reason }).from(auditLog).where(sql`${auditLog.action} like 'courier_account.%' or ${auditLog.action} like 'provider.key.%'`).orderBy(auditLog.id))).toEqual([
      { action: "courier_account.request.create", reason: `environment=sandbox; consent=${MENGANTAR_CONSENT_VERSION}` },
      { action: "provider.key.connect", reason: expect.stringMatching(/^environment=sandbox; fingerprint=hmac:[0-9a-f]{16}; via=request$/) },
    ]);
    const mails = await admin.select({ to: mailOutbox.toEmail, text: mailOutbox.textBody }).from(mailOutbox).where(eq(mailOutbox.subject, "Akun Mengantar toko Toko toko-a sudah terhubung"));
    expect(mails).toEqual([{ to: s.email, text: expect.stringContaining(s.email) }]);
    expect(await mengantarAccountRequest(s.me)).toMatchObject({ connected: true, available: true, request: { state: "connected" } });
    expect(await code(ask(s))).toBe("already_connected");
  });

  it("partner_request_needs_owner_step_up: staff, a missing, wrong-subject, stale or used proof is refused before anything is saved, also by the database", async () => {
    const s = await shop("toko-a");
    expect(await code(requestMengantarAccount({ ...s.me, role: "staff" } as SellerScope, input(), await proof(s.me)))).toBe("forbidden");
    expect(await code(requestMengantarAccount(s.me, input(), ""))).toBe("reauth_required");
    expect(await code(requestMengantarAccount(s.me, input(), await issueSellerStepUp(s.me, { action: "integrations.provider_key", subjectId: "mengantar" })))).toBe("reauth_required");
    const stale = await proof(s.me);
    await withoutGuard("store_step_up_proof", "store_step_up_proof_guard", () => admin.execute(sql`update store_step_up_proof set created_at = now() - interval '1 hour', expires_at = now() - interval '1 minute' where id = ${stale}`));
    expect(await code(requestMengantarAccount(s.me, input(), stale))).toBe("reauth_required");
    // The proof of a request does not save a pasted key either.
    expect(await code(saveProviderKey(s.me, { provider: "mengantar", environment: "sandbox", apiKey: PASTED, proofId: await proof(s.me) }))).toBe("reauth_required");
    // The seller login without the service: a consent of this transaction, but a proof nobody consumed.
    const unused = await proof(s.me);
    const raw = (email: string, consume: boolean) => withStore(db, s.storeId, async (tx) => {
      if (consume) await tx.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${unused}`);
      const [c] = await tx.execute<{ id: string }>(sql`insert into store_mengantar_consent (store_id, user_id, text_version, account_name, account_email, account_phone) values (${s.storeId}, ${s.ownerId}, 1, 'Budi', ${email}, '6281234567890') returning id`);
      await tx.execute(sql`insert into store_mengantar_request (store_id, environment, consent_id, step_up_ref) values (${s.storeId}, 'sandbox', ${c!.id}::bigint, ${unused}::uuid)`);
    });
    expect(await code(raw(s.email, false))).toBe("42501");
    expect(await code(raw("orang-lain@test.local", true)), "another address than the verified one").toBe("42501");
    expect(await requests()).toEqual([]);
    expect(await admin.select().from(job).where(eq(job.kind, MENGANTAR_REQUEST_JOB))).toEqual([]);
    const id = await ask(s);
    await cancelMengantarRequest(s.me);
    expect(await code(requestMengantarAccount(s.me, input(), (await req(id)).stepUpRef)), "a used proof").toBe("reauth_required");
  });

  it("only the owner's verified e-mail is used, and never without the current consent, the terms and a usable phone", async () => {
    const s = await shop("toko-a");
    expect(await code(ask(s, { email: "orang-lain@test.local" }))).not.toBe("ok");
    expect(await code(ask(s, { consent: false }))).not.toBe("ok");
    expect(await code(ask(s, { textVersion: MENGANTAR_CONSENT_VERSION + 1 }))).not.toBe("ok");
    expect(await code(ask(s, { phone: "+65 9123 4567" }))).toBe("invalid_phone");
    await admin.update(user).set({ emailVerified: false }).where(eq(user.id, s.ownerId));
    expect(await code(ask(s))).toBe("email_unverified");
    const t = await makeStore("toko-b");
    expect(await code((async () => { const me = bindSession(t.owner, await sessionOf(t.ownerId)); return requestMengantarAccount(me, input(), await proof(me)); })())).toBe("terms_not_accepted");
    expect(await code(requestMengantarAccount({ ...s.me, billing: { ...s.me.billing, writable: false } } as SellerScope, input(), await proof(s.me)))).toBe("billing_read_only");
    expect(await requests()).toEqual([]);
  });

  it("double_submit_creates_one_registration: parallel clicks give one row, and two workers make one account with one active round", async () => {
    const s = await shop("toko-a");
    const proofs = [await proof(s.me), await proof(s.me), await proof(s.me)];
    const rows = await Promise.all(proofs.map((p) => requestMengantarAccount(s.me, input(), p)));
    expect(new Set(rows.map((r) => r.id)).size).toBe(1);
    expect(await requests()).toHaveLength(1);
    expect(await admin.select().from(job).where(eq(job.kind, MENGANTAR_REQUEST_JOB)), "a live job is not doubled").toHaveLength(1);
    const id = rows[0]!.id;
    let second: unknown;
    const first = await runMengantarRequest(platform, id, during("open", async () => { second = await runMengantarRequest(platform, id, port); }));
    expect(first).toEqual({ state: "connected" });
    expect(second).toMatchObject({ state: "unknown", retryAfterMs: expect.any(Number) });
    expect([count("open"), port.accounts.size]).toEqual([1, 1]);
  });

  it("cancel works only before the first call, and a cancelled request is not carried out", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    await cancelMengantarRequest(s.me);
    expect(await runMengantarRequest(platform, id, port)).toEqual({ state: "cancelled" });
    expect(port.calls).toEqual([]);
    const again = await ask(s);
    port.next.open.push({ outcome: "busy", retryAfterSec: 60 });
    await runMengantarRequest(platform, again, port);
    expect((await req(again)).state).toBe("queued");
    expect(await code(cancelMengantarRequest(s.me))).toBe("not_cancellable");
    expect(await code(withStore(db, s.storeId, (tx) => tx.execute(sql`update store_mengantar_request set state = 'cancelled', generation = generation + 1 where id = ${again}`)))).toBe("42501");
  });
});

describe("T-241 isolation and the database", () => {
  it("partner_key_is_bound_to_the_requesting_store: another store neither sees nor moves the request, and an account that is not ours is not connected", async () => {
    const a = await shop("toko-a"), b = await shop("toko-b");
    const id = await ask(a);
    expect((await mengantarAccountRequest(b.me)).request).toBeNull();
    expect(await withStore(db, b.storeId, (tx) => tx.select({ id: storeMengantarRequest.id }).from(storeMengantarRequest))).toEqual([]);
    expect(await code(cancelMengantarRequest(b.me))).toBe("not_cancellable");
    // The answer names another account than the lookup by our own id.
    port.next.open.push({ outcome: "opened", accountId: "acc-of-somebody" });
    port.next.find.push({ outcome: "found", accountId: "acc-other" });
    expect(await runMengantarRequest(platform, id, port)).toEqual({ state: "restricted" });
    expect(await req(id)).toMatchObject({ resultCode: "account_mismatch", providerAccountId: null });
    expect(count("currentKey")).toBe(0);
    // Both answers agree, but the account already belongs to another store.
    const c = await shop("toko-c");
    const first = await ask(b);
    await runMengantarRequest(platform, first, port);
    const taken = (await req(first)).providerAccountId!;
    const second = await ask(c);
    port.next.open.push({ outcome: "opened", accountId: taken });
    port.next.find.push({ outcome: "found", accountId: taken });
    expect(await runMengantarRequest(platform, second, port)).toEqual({ state: "restricted" });
    expect((await req(second)).resultCode).toBe("account_conflict");
    expect([await account(a.storeId), await account(c.storeId)]).toEqual([undefined, undefined]);
    expect(await code(admin.execute(sql`update store_mengantar_request set provider_account_id = ${taken} where id = ${second}`)), "the index refuses it too").toBe("23505");
    // A second click neither starts a restricted request again nor makes a new one.
    expect(await ask(c)).toBe(second);
  });

  it("the seller login reads neutral columns only and cannot write a state, an identity or the switch; staff see only whether it is connected", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    const asApp = (q: ReturnType<typeof sql>) => code(withStore(db, s.storeId, (tx) => tx.execute(q)));
    for (const column of ["external_id", "provider_account_id", "lease_until", "step_up_ref"]) expect(await asApp(sql`select ${sql.identifier(column)} from store_mengantar_request`), column).toBe("42501");
    for (const column of ["account_phone", "account_name"]) expect(await asApp(sql`select ${sql.identifier(column)} from store_mengantar_consent`), column).toBe("42501");
    const other = await shop("toko-b");
    await ask(other);
    expect(await withStore(db, s.storeId, (tx) => tx.execute(sql`select store_id, account_email from store_mengantar_consent`)), "the login e-mail of the own store only").toMatchObject([{ account_email: s.email }]);
    const second = await makeUser("owner-two");
    await platform.insert(membership).values({ storeId: s.storeId, userId: second, role: "owner" });
    expect((await mengantarAccountRequest(await seller(second, s.storeId))).request, "another owner does not see whose address it is").toMatchObject({ id, email: null });
    expect((await mengantarAccountRequest(s.me)).request).toMatchObject({ id, email: s.email });
    expect(await asApp(sql`update store_mengantar_request set state = 'key_pending', generation = generation + 1 where id = ${id}`)).toBe("42501");
    expect(await asApp(sql`update store_mengantar_request set state = 'unknown' where id = ${id}`)).toBe("42501");
    expect(await asApp(sql`update store_mengantar_request set provider_account_id = 'x' where id = ${id}`)).toBe("42501");
    expect(await asApp(sql`delete from store_mengantar_request where id = ${id}`)).toBe("42501");
    expect(await asApp(sql`update provider_live_setting set account_requests_open = true`)).toBe("42501");
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    expect(await mengantarAccountRequest(await seller(staffId, s.storeId))).toEqual({ connected: false });
  });

  it("worker_cannot_seal_without_consent: the database refuses a requested key without a request of this store and environment, for the worker and the seller", async () => {
    const a = await shop("toko-a"), b = await shop("toko-b");
    const id = await ask(a);
    const seal = async (exec: typeof platform, storeId: number, over: { via?: string; ref?: string; env?: string; finish?: number } = {}) => {
      await admin.execute(sql`insert into store_shipping_account (store_id, kind, status, external_user_id, environment) values (${storeId}, 'seller_owned', 'needs_key', ${`store:${storeId}`}, ${over.env ?? "sandbox"}) on conflict (store_id, kind) do nothing`);
      const row = (await account(storeId))!;
      const k = sealShippingKey("SMUGGLED-KEY-0123456789abcdef", storeId, row.id, "seller_owned");
      return code(withStore(exec, storeId, async (tx) => {
        if (over.finish) await tx.execute(sql`update store_mengantar_request set state = 'connected', connected_at = now() where id = ${over.finish}`);
        await tx.execute(sql`update store_shipping_account set sealed_key = ${k.sealedKey}, key_id = ${k.keyId}, sealed_at = now(), key_fingerprint = 'hmac:x', key_hint = 'x', status = 'active', connected_via = ${over.via ?? "request"}, step_up_ref = ${over.ref ?? null}::uuid where id = ${row.id}`);
      }));
    };
    const ref = (await req(id)).stepUpRef;
    expect(await seal(platform, a.storeId), "no reference").toBe("42501");
    expect(await seal(platform, a.storeId, { ref }), "a request that is not finished").toBe("42501");
    expect(await seal(db, a.storeId, { ref }), "the seller login").toBe("42501");
    await pending(id, "acc-1");
    expect(await seal(platform, a.storeId, { via: "own_key", ref, finish: id }), "a good request, but the worker calls it a pasted key").toBe("42501");
    expect(await seal(platform, b.storeId, { ref, finish: id }), "the request of another store").toBe("42501");
    await admin.execute(sql`update store_shipping_account set environment = 'production' where store_id = ${a.storeId} and kind = 'seller_owned'`);
    expect(await seal(platform, a.storeId, { ref, finish: id }), "another environment").toBe("42501");
    await admin.execute(sql`update store_shipping_account set environment = 'sandbox' where store_id = ${a.storeId} and kind = 'seller_owned'`);
    expect(await seal(platform, a.storeId, { ref: randomUUID(), finish: id }), "another proof").toBe("42501");
    expect((await account(a.storeId))!.sealedKey).toBeNull();
    // An own key stays an own key: not relabelled, not replaced, for no login.
    await paste(b);
    expect(await code(platform.update(storeShippingAccount).set({ connectedVia: "request" }).where(own(b.storeId)))).toBe("42501");
    const c = await shop("toko-c");
    const other = await ask(c);
    await pending(other, "acc-2");
    const k = sealShippingKey(PASTED, c.storeId, 1, "seller_owned");
    await admin.execute(sql`insert into store_shipping_account (store_id, kind, status, external_user_id, environment, sealed_key, key_id, sealed_at, key_fingerprint, key_hint) values (${c.storeId}, 'seller_owned', 'active', ${`store:${c.storeId}`}, 'sandbox', ${k.sealedKey}, ${k.keyId}, now(), 'hmac:y', 'y')`);
    expect(await seal(platform, c.storeId, { ref: (await req(other)).stepUpRef, finish: other }), "a valid request, but a pasted key is in place").toBe("42501");
    expect(await seal(platform, a.storeId, { ref, finish: id }), "the control: everything present").toBe("ok");
  });

  it("consent is append-only, the identity of a request never changes and a finished request stays finished, for every login", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    port.next.open.push(new Error("timeout"));
    await runMengantarRequest(platform, id, port);
    expect((await req(id)).state).toBe("unknown");
    for (const set of [sql`external_id = 'bukalaris:sandbox:' || gen_random_uuid()`, sql`consent_id = consent_id + 1`, sql`step_up_ref = gen_random_uuid()`, sql`environment = 'production'`, sql`state = 'cancelled', generation = generation + 1`, sql`generation = 0`]) expect(await code(admin.execute(sql`update store_mengantar_request set ${set} where id = ${id}`))).toBe("42501");
    expect(await code(admin.execute(sql`update store_mengantar_consent set account_email = 'x@test.local'`))).toBe("42501");
    expect(await code(admin.execute(sql`delete from store_mengantar_request`))).toBe("42501");
    await due(id);
    await runMengantarRequest(platform, id, port);
    expect(await code(admin.execute(sql`update store_mengantar_request set state = 'queued' where id = ${id}`))).toBe("42501");
  });

  it("only the owner-side demo reset removes a request and its consent, and only of a demo store", async () => {
    const demo = await shop("demo-t241"), real = await shop("toko-a");
    await ask(demo);
    await ask(real);
    await admin.execute(sql`select reset_demo_shipping(array[${demo.storeId}, ${real.storeId}]::bigint[])`);
    expect((await requests()).map((r) => r.storeId)).toEqual([real.storeId]);
    expect((await admin.select().from(storeMengantarConsent)).map((r) => r.storeId)).toEqual([real.storeId]);
  });

  it("the re-seal keeps the requested key and its origin; a removed key is not sealed again by the old request; a pasted key is an own key", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    await runMengantarRequest(platform, id, port);
    const key = await openProviderKey(s.me, "mengantar");
    const old = process.env.KEYRING_SHIPPING_CREDENTIALS!;
    vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", `t241:${Buffer.alloc(32, 7).toString("base64")},${old}`);
    expect(await resealShippingCredentials(platform)).toEqual({ changed: 1, failed: 0 });
    expect(await account(s.storeId)).toMatchObject({ keyId: "t241", connectedVia: "request" });
    expect(await openProviderKey(s.me, "mengantar")).toBe(key);
    const row = (await account(s.storeId))!;
    await removeProviderKey(s.me, { provider: "mengantar", proofId: await issueSellerStepUp(s.me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
    expect(await code(platform.update(storeShippingAccount).set({ sealedKey: row.sealedKey, keyId: row.keyId, sealedAt: row.sealedAt, keyFingerprint: row.keyFingerprint, keyHint: row.keyHint, status: "active", stepUpRef: row.stepUpRef, connectedVia: "request" }).where(own(s.storeId)))).toBe("42501");
    await paste(s);
    expect(await account(s.storeId)).toMatchObject({ connectedVia: "own_key", status: "active" });
  });
});

describe("T-241 the worker", () => {
  it("unknown_registration_reuses_identity: a lost answer after the account was made is looked up first and ends in the same account", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    const { externalId } = await req(id);
    port.loseAnswer = true;
    expect(await runMengantarRequest(platform, id, port)).toMatchObject({ state: "unknown", retryAfterMs: expect.any(Number) });
    expect(port.accounts.size).toBe(1);
    await due(id);
    expect(await runMengantarRequest(platform, id, port)).toEqual({ state: "connected" });
    expect(port.calls.map((c) => c.call)).toEqual(["open", "find", "currentKey"]);
    expect([port.accounts.size, (await req(id)).externalId]).toEqual([1, externalId]);
  });

  it("an unknown outcome that made nothing is asked again with the same identity, and a refusal in between keeps it unknown", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    port.next.open.push(new Error("timeout"), { outcome: "busy", retryAfterSec: 1 });
    await runMengantarRequest(platform, id, port);
    await due(id);
    await runMengantarRequest(platform, id, port);
    expect(await req(id), "busy says nothing about the first call").toMatchObject({ state: "unknown", resultCode: "busy" });
    await admin.update(user).set({ name: "Nama Baru" }).where(eq(user.id, s.ownerId));
    await due(id);
    expect(await runMengantarRequest(platform, id, port)).toEqual({ state: "connected" });
    const sent = port.calls.filter((c) => c.call === "open").map((c) => c.arg);
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((a) => JSON.stringify(a))).size).toBe(1);
  });

  it("a worker that dies after the call leaves the request unknown, not queued", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    let seen: unknown;
    await runMengantarRequest(platform, id, during("open", async () => { seen = (await req(id)).state; }));
    expect(seen).toBe("unknown");
  });

  it("a pasted key never waits: it closes the request while the outcome is unknown, and later while its key is pending", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    port.next.open.push(new Error("timeout"));
    await runMengantarRequest(platform, id, port);
    await paste(s);
    expect((await req(id)).state).toBe("closed");
    expect(await openProviderKey(s.me, "mengantar")).toBe(PASTED);
    const calls = port.calls.length;
    expect(await runMengantarRequest(platform, id, port)).toEqual({ state: "closed" });
    expect(port.calls.length, "nothing is asked for a closed request").toBe(calls);
  });
  it("a pasted key closes a request whose key is pending", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    port.next.currentKey.push({ outcome: "key_pending" });
    expect(await runMengantarRequest(platform, id, port)).toMatchObject({ state: "key_pending" });
    await paste(s);
    expect((await req(id)).state).toBe("closed");
    expect(await openProviderKey(s.me, "mengantar")).toBe(PASTED);
    expect(await runMengantarRequest(platform, id, port)).toEqual({ state: "closed" });
  });

  it("a key pasted while the request call is on its way wins, and the answer is dropped", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    expect(await runMengantarRequest(platform, id, during("open", () => paste(s)))).toEqual({ state: "superseded" });
    expect((await req(id)).state).toBe("closed");
    expect(await openProviderKey(s.me, "mengantar")).toBe(PASTED);
    expect(await account(s.storeId)).toMatchObject({ connectedVia: "own_key", revision: 1 });
  });

  it("late_result_cannot_replace_pasted_key: a key that arrives after a pasted one is dropped", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    port.next.currentKey.push({ outcome: "key_pending" });
    await runMengantarRequest(platform, id, port);
    await due(id);
    expect(await runMengantarRequest(platform, id, during("currentKey", () => paste(s)))).toEqual({ state: "superseded" });
    expect(await openProviderKey(s.me, "mengantar")).toBe(PASTED);
    expect(await account(s.storeId)).toMatchObject({ connectedVia: "own_key", revision: 1 });
  });

  it("an answer of an older round is dropped, and an account row that changed since the claim is not filled", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    // The lease ran out during the call and another worker finished a round of its own.
    const old = await runMengantarRequest(platform, id, during("currentKey", async () => {
      await due(id);
      port.next.currentKey.push({ outcome: "key_pending" });
      await runMengantarRequest(platform, id, port);
    }));
    expect(old).toEqual({ state: "superseded" });
    expect(await account(s.storeId)).toBeUndefined();
    await due(id);
    const round = await runMengantarRequest(platform, id, during("currentKey", () => admin.execute(sql`insert into store_shipping_account (store_id, kind, status, external_user_id, environment, revision) values (${s.storeId}, 'seller_owned', 'needs_key', ${`store:${s.storeId}`}, 'sandbox', 2)`)));
    expect(round).toMatchObject({ state: "key_pending" });
    expect(await account(s.storeId)).toMatchObject({ status: "needs_key", sealedKey: null });
    expect((await req(id)).connectedAt, "the request was rolled back with it").toBeNull();
  });

  it("partner_calls_stay_closed: the switch, the stop, a suspended store, production without an adapter and a closed gate each keep every call back", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    const quiet = async (why: string, p: MengantarAccountPort | null = port) => {
      expect(await runMengantarRequest(platform, id, p)).toEqual({ state: "queued", stopped: why });
      expect(await req(id)).toMatchObject({ attempts: 0, resultCode: why });
      expect(port.calls).toEqual([]);
    };
    await setting(false);
    await quiet("paused");
    expect(await code(ask(await shop("toko-b"))), "and nobody can ask").toBe("requests_off");
    await setting(true, true);
    await quiet("blocked");
    await setting(true);
    await platform.update(store).set({ status: "suspended" }).where(eq(store.id, s.storeId));
    await quiet("store_inactive");
    await platform.update(store).set({ status: "active" }).where(eq(store.id, s.storeId));
    const live = Object.assign(Object.create(port) as MengantarAccountPort, { mode: "live" as const, open: port.open.bind(port), find: port.find.bind(port) });
    await quiet("paused", live); // the entry gate
    vi.stubEnv("MENGANTAR_PARTNER_SECRET_ROTATED_AT", "2026-01-01T00:00:00Z");
    vi.stubEnv("MENGANTAR_PARTNER_OLD_SECRET_REVOKED", "1");
    await quiet("paused", live); // the gate is open: a real port beside a courier connection that is not
    vi.stubEnv("MENGANTAR_SANDBOX_ORIGIN", "https://api.example.test");
    await quiet("paused"); // the fake beside a real courier connection
    vi.stubEnv("MENGANTAR_SANDBOX_ORIGIN", undefined);
    vi.stubEnv("NODE_ENV", "production");
    await quiet("paused");
    setMengantarAccountPort(null);
    expect(await mengantarAccountPort()).toBeNull();
    vi.stubEnv("PROVIDER_CHECK_FAKE", "1");
    vi.stubEnv("PLATFORM_ORIGIN", "https://bukalaris.example.test");
    expect(await mengantarAccountPort(), "the flag alone, on a public host").toBeNull();
    await expect(new FakeMengantarAccounts().find("x")).rejects.toThrow("fake_account_port_in_production");
    vi.stubEnv("PLATFORM_ORIGIN", "http://localhost:3000");
    expect(await mengantarAccountPort(), "the loopback harness").toBeInstanceOf(FakeMengantarAccounts);
    vi.stubEnv("PLATFORM_ORIGIN", undefined);
    vi.stubEnv("NODE_ENV", "test");
    // The owner's next click starts the stopped request again: the same row, one new job.
    setMengantarAccountPort(port);
    await admin.update(job).set({ status: "done" }).where(eq(job.kind, MENGANTAR_REQUEST_JOB));
    expect(await ask(s)).toBe(id);
    expect((await runOnce(platform, { workerId: "T241" })).filter((j) => j.kind === MENGANTAR_REQUEST_JOB)).toMatchObject([{ status: "done" }]);
    expect((await req(id)).state).toBe("connected");
  });

  it("the entry gate alone keeps a live port back", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    vi.stubEnv("MENGANTAR_SANDBOX_ORIGIN", "https://api.example.test"); // the courier connection is live as well, so only the gate is left
    let calls = 0;
    const live: MengantarAccountPort = { mode: "live", open: async () => { calls++; return { outcome: "blocked" }; }, find: async () => { calls++; return { outcome: "none" }; }, currentKey: async () => { calls++; return { outcome: "unknown" }; } };
    expect(await runMengantarRequest(platform, id, live)).toEqual({ state: "queued", stopped: "paused" });
    expect(calls).toBe(0);
  });

  it("a refusal of Bukalaris itself stops every open request and costs the store no attempt", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const a = await shop("toko-a"), b = await shop("toko-b");
    const first = await ask(a), second = await ask(b);
    port.next.open.push({ outcome: "blocked" });
    expect(await runMengantarRequest(platform, first, port)).toEqual({ state: "queued", stopped: "blocked" });
    expect(await req(first)).toMatchObject({ attempts: 0, resultCode: "blocked", leaseUntil: null });
    expect(await runMengantarRequest(platform, second, port)).toEqual({ state: "queued", stopped: "blocked" });
    expect(port.calls).toHaveLength(1);
    expect((await mengantarAccountRequest(b.me)).available).toBe(false);
    await paste(a); // the paste path does not depend on it
    expect((await req(first)).state).toBe("closed");
  });

  it("a wait the provider asks for is kept, also when the owner clicks again, and the job's own next attempt is the retry", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    port.next.open.push({ outcome: "busy", retryAfterSec: 600 });
    const [ran] = (await runOnce(platform, { workerId: "T241" })).filter((j) => j.kind === MENGANTAR_REQUEST_JOB);
    expect(ran).toMatchObject({ status: "pending", error: "MengantarRequestWaiting: mengantar request waits: queued" });
    const jobs = await admin.select({ wait: sql<number>`extract(epoch from ${job.nextAttemptAt} - now())::float8` }).from(job).where(eq(job.kind, MENGANTAR_REQUEST_JOB));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.wait).toBeGreaterThan(550);
    await ask(s);
    expect(await runMengantarRequest(platform, id, port)).toMatchObject({ state: "queued", retryAfterMs: expect.any(Number) });
    expect(count("open")).toBe(1);
  });

  it("a taken e-mail and a refused field end the request without a guess; the next one has a new consent and a new id", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    port.accounts.set("elsewhere", { accountId: "acc-x", email: s.email, apiKey: "x" });
    expect(await runMengantarRequest(platform, id, port)).toEqual({ state: "email_taken" });
    port.accounts.clear();
    const next = await ask(s);
    port.next.open.push({ outcome: "needs_input", field: "phone" });
    expect(await runMengantarRequest(platform, next, port)).toEqual({ state: "needs_input" });
    expect((await mengantarAccountRequest(s.me)).request).toMatchObject({ state: "needs_input", resultField: "phone" });
    expect((await req(next)).externalId).not.toBe((await req(id)).externalId);
    expect(count("open")).toBe(2);
  });

  it("an owner who is no longer the owner gets no account, and an account that already holds orders is not connected", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    await admin.execute(sql`update membership set role = 'staff' where user_id = ${s.ownerId}`);
    expect(await runMengantarRequest(platform, id, port)).toEqual({ state: "closed" });
    expect(port.calls).toEqual([]);
    const t = await shop("toko-b");
    const used = await ask(t);
    const { externalId } = await req(used);
    await port.open({ externalId, name: "Budi", email: t.email, phone: "6281234567890" });
    port.accounts.get(externalId)!.apiKey = "USED-ACCOUNT-KEY-0123456789abcdef";
    expect(await runMengantarRequest(platform, used, port)).toEqual({ state: "restricted" });
    expect(await account(t.storeId)).toBeUndefined();
  });

  it("partner_key_stays_sealed: no row, log line, job error, audit, mail or result carries the key or the provider's words", async () => {
    const s = await shop("toko-a");
    const out: string[] = [];
    for (const level of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => { out.push(a.map(String).join(" ")); });
    const id = await ask(s);
    const { externalId } = await req(id);
    const CANARY = "CANARY-REQUESTED-KEY-7f3a9c1e5b2d4f60";
    port.next.open.push(new Error(`provider said ${CANARY} about ${s.email} 6281234567890`));
    port.next.find.push(new Error(`provider said ${CANARY}`));
    port.next.currentKey.push(new Error(`GET /${CANARY} failed`));
    const results: unknown[] = [];
    for (let i = 0; i < 4; i++) {
      const [open] = port.accounts.values();
      if (open) open.apiKey = CANARY;
      results.push(await runOnce(platform, { workerId: "T241" }));
      if (i < 3) await due(id);
      await admin.update(job).set({ nextAttemptAt: new Date(0) }).where(and(eq(job.kind, MENGANTAR_REQUEST_JOB), eq(job.status, "pending")));
    }
    expect((await req(id)).state).toBe("connected");
    expect(await openProviderKey(s.me, "mengantar")).toBe(CANARY);
    results.push(await mengantarAccountRequest(s.me));
    const rows = async (table: string) => (await admin.execute(sql`select row_to_json(t)::text as j from ${sql.identifier(table)} t`)).map((r) => (r as { j: string }).j).join("\n");
    const places: Record<string, string> = { results: JSON.stringify(results), logs: out.join("\n") };
    for (const t of ["store_mengantar_request", "store_mengantar_consent", "store_shipping_account", "audit_log", "mail_outbox", "system_log", "job"]) places[t] = await rows(t);
    for (const where of ["logs", "job", "audit_log", "system_log"]) for (const personal of [s.email, "81234567890", "812-3456-7890", "Budi Pemilik"]) expect({ where, personal, leaked: places[where]!.includes(personal) }).toEqual({ where, personal, leaked: false });
    for (const [where, text] of Object.entries(places)) for (const form of [CANARY, Buffer.from(CANARY).toString("base64"), Buffer.from(CANARY).toString("hex")]) expect({ where, leaked: text.includes(form) }).toEqual({ where, leaked: false });
    expect(places.mail_outbox + places.audit_log + places.results, "our own id is for the provider only").not.toContain(externalId);
  });

  it("no_store_is_registered_without_request: a new store and the worker's schedules reach the port never", async () => {
    await shop("toko-a");
    await runOnce(platform, { workerId: "T241", batch: 50 });
    expect(port.calls).toEqual([]);
    expect(await requests()).toEqual([]);
  });
});

// The findings of the independent review (2027-01-01).
describe("T-241 what the review found", () => {
  const SUBJECT = { action: "integrations.provider_key", subjectId: "mengantar" } as const;
  const lost = async (s: S) => { const id = await ask(s); port.next.open.push(new Error("timeout")); await runMengantarRequest(platform, id, port); expect((await req(id)).state).toBe("unknown"); await due(id); return id; };
  const demote = (s: S) => admin.execute(sql`update membership set role = 'staff' where user_id = ${s.ownerId}`);

  it("the worker login re-seals a stored key and does nothing else with it: no other key, no other environment, no removal", async () => {
    const s = await shop("toko-a"), t = await shop("toko-b");
    await paste(s);
    await runMengantarRequest(platform, await ask(t), port);
    for (const x of [s, t]) {
      const row = (await account(x.storeId))!;
      const other = sealShippingKey("ANOTHER-KEY-0123456789abcdef", x.storeId, row.id, "seller_owned");
      const set = (v: Partial<typeof storeShippingAccount.$inferInsert>) => code(platform.update(storeShippingAccount).set(v).where(own(x.storeId)));
      expect(await set({ sealedKey: other.sealedKey }), "another text under the same ring key").toBe("42501");
      expect(await set({ sealedKey: other.sealedKey, keyId: "t241", keyHint: "zzzz" }), "another hint").toBe("42501");
      expect(await set({ environment: "production" })).toBe("42501");
      expect(await set({ keyId: "t241" }), "the ring key id alone").toBe("42501");
      expect(await set({ keyFingerprint: "hmac:x" }), "the fingerprint alone").toBe("42501");
      for (const ref of [null, randomUUID()]) expect(await set({ stepUpRef: ref }), "its proof").toBe("42501");
      expect(await set({ sealedKey: other.sealedKey, keyId: "t241", stepUpRef: randomUUID() }), "its proof, beside a re-seal").toBe("42501");
      expect(await set({ sealedKey: other.sealedKey, keyId: "t241", connectedVia: row.connectedVia === "request" ? "own_key" : "request" }), "how it arrived").toBe("42501");
      expect(await set({ sealedKey: null, keyId: null, sealedAt: null, keyFingerprint: null, keyHint: null, status: "needs_key" })).toBe("42501");
      // What the guard leaves to the constraints of the table: a removal that keeps the hint, and a key without its ring key id.
      expect(await set({ sealedKey: null, keyId: null, sealedAt: null, keyFingerprint: null, status: "needs_key" }), "a removal that keeps the hint").toBe("23514");
      expect(await set({ sealedKey: other.sealedKey, keyId: null }), "a key without its ring key id").toBe("23514");
      expect((await account(x.storeId))!.sealedKey).toBe(row.sealedKey);
    }
  });

  it("one step-up is one request, also inside one transaction", async () => {
    const s = await shop("toko-a");
    const p = await issueSellerStepUp(s.me, MENGANTAR_REQUEST_PROOF);
    const add = async (tx: Parameters<Parameters<typeof withStore>[2]>[0], environment: string) => {
      const [c] = await tx.execute<{ id: string }>(sql`insert into store_mengantar_consent (store_id, user_id, text_version, account_name, account_email, account_phone) values (${s.storeId}, ${s.ownerId}, 1, 'Budi', ${s.email}, '6281234567890') returning id`);
      await tx.execute(sql`insert into store_mengantar_request (store_id, environment, consent_id, step_up_ref) values (${s.storeId}, ${environment}, ${c!.id}::bigint, ${p}::uuid)`);
    };
    const run = (envs: string[]) => code(withStore(db, s.storeId, async (tx) => {
      await tx.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${p}::uuid`);
      for (const e of envs) await add(tx, e);
    }));
    expect(await run(["sandbox", "production"])).toBe("23505");
    expect(await requests()).toHaveLength(0);
    expect(await run(["sandbox"]), "the control").toBe("ok");
  });

  it("the seller login closes a request only together with the step-up of a pasted key", async () => {
    const s = await shop("toko-a");
    const id = await lost(s);
    const close = (proofId?: string) => code(withStore(db, s.storeId, async (tx) => {
      if (proofId) await tx.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${proofId}::uuid`);
      await tx.execute(sql`update store_mengantar_request set state = 'closed', generation = generation + 1 where id = ${id}`);
    }));
    expect(await close()).toBe("42501");
    expect(await close(await issueSellerStepUp(s.me, MENGANTAR_REQUEST_PROOF)), "the proof of a request").toBe("42501");
    expect((await req(id)).state).toBe("unknown");
    expect(await close(await issueSellerStepUp(s.me, SUBJECT)), "the control").toBe("ok");
  });

  it("the version before, which does not know how a key arrived, can still replace a requested key by a pasted one", async () => {
    const s = await shop("toko-a");
    await runMengantarRequest(platform, await ask(s), port);
    const row = (await account(s.storeId))!;
    const k = sealShippingKey(PASTED, s.storeId, row.id, "seller_owned");
    const old = (proofId: string | null) => code(withStore(db, s.storeId, async (tx) => {
      if (proofId) await tx.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${proofId}::uuid`);
      await tx.execute(sql`update store_shipping_account set sealed_key = ${k.sealedKey}, key_id = ${k.keyId}, sealed_at = now(), key_fingerprint = 'hmac:p', key_hint = 'p', step_up_ref = ${proofId ?? row.stepUpRef}::uuid where id = ${row.id}`);
    }));
    expect(await old(null), "never without the step-up").toBe("42501");
    expect(await old(await issueSellerStepUp(s.me, SUBJECT))).toBe("ok");
    expect(await account(s.storeId)).toMatchObject({ connectedVia: "own_key", keyHint: "p" });
  });

  it("an owner who left after a lost answer gets no account: none is opened, and one that exists waits for a person", async () => {
    const a = await shop("toko-a"), b = await shop("toko-b"), c = await shop("toko-c");
    const none = await lost(a);
    const before = count("open");
    await demote(a);
    expect(await runMengantarRequest(platform, none, port)).toEqual({ state: "closed" });
    expect(await req(none)).toMatchObject({ state: "closed", resultCode: "owner_changed" });
    expect(count("open"), "nothing was opened").toBe(before);

    const made = await ask(b);
    port.loseAnswer = true;
    await runMengantarRequest(platform, made, port);
    await due(made);
    await demote(b);
    expect(await runMengantarRequest(platform, made, port)).toEqual({ state: "restricted" });
    expect(await account(b.storeId)).toBeUndefined();

    expect((await req(made)).providerAccountId, "the account stays on record, so no other store can take it").toBe([...port.accounts.values()].find((x) => x.email === b.email)!.accountId);

    // Leaves while the key is on its way.
    const late = await ask(c);
    expect(await runMengantarRequest(platform, late, during("currentKey", () => demote(c)))).toEqual({ state: "restricted" });
    expect(await req(late)).toMatchObject({ resultCode: "owner_changed", connectedAt: null, leaseUntil: null });
    expect((await account(c.storeId))?.sealedKey ?? null).toBeNull();
  });

  it("an account that another store has from before is never taken, whether the owner is still there or not", async () => {
    const old = await shop("toko-lama");
    await provision(old.storeId);
    const taken = (await accountsOf(old.storeId)).find((x) => x.mengantarSellerId)!.mengantarSellerId!;
    for (const slug of ["masih", "pergi"]) {
      const s = await shop(slug), id = await lost(s);
      if (slug === "pergi") await demote(s);
      port.next.find.push({ outcome: "found", accountId: taken });
      expect(await runMengantarRequest(platform, id, port), slug).toEqual({ state: "restricted" });
      expect(await req(id), slug).toMatchObject({ resultCode: "account_conflict", providerAccountId: null });
    }
    expect(count("currentKey")).toBe(0);
  });

  it("a request that waits for a person holds its own environment only", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    port.next.open.push({ outcome: "restricted" });
    await runMengantarRequest(platform, id, port);
    expect((await req(id)).state).toBe("restricted");
    const other = async (environment: string) => code(withStore(db, s.storeId, async (tx) => {
      const ref = await proof(s.me);
      await tx.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${ref}::uuid`);
      const [c] = await tx.execute<{ id: string }>(sql`insert into store_mengantar_consent (store_id, user_id, text_version, account_name, account_email, account_phone) values (${s.storeId}, ${s.ownerId}, 1, 'Budi', ${s.email}, '6281234567890') returning id`);
      await tx.execute(sql`insert into store_mengantar_request (store_id, environment, consent_id, step_up_ref) values (${s.storeId}, ${environment}, ${c!.id}::bigint, ${ref}::uuid)`);
    }));
    expect(await other("sandbox"), "a second open one of the same environment").toBe("23505");
    expect(await code(ask(s, { environment: "production" })), "not stopped by the one that waits").toBe("ok");
    expect(await other("production")).toBe("23505");
    expect(await ask(s)).toBe(id);
  });

  it("an old answer about Bukalaris itself does not stop everybody again", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const s = await shop("toko-a");
    const id = await ask(s);
    port.next.open.push({ outcome: "blocked" });
    const slow: MengantarAccountPort = { ...during("find", async () => {}), open: async (i) => { const r = await port.open(i); await paste(s); return r; } };
    expect(await runMengantarRequest(platform, id, slow)).toEqual({ state: "superseded" });
    expect((await mengantarAccountRequest(s.me)).available).toBe(true);
  });

  it("an unusable account id says nothing, and an unexpected error reaches the job without its text", async () => {
    const s = await shop("toko-a");
    const id = await lost(s);
    for (const accountId of ["", "x".repeat(101)]) {
      port.next.find.push({ outcome: "found", accountId });
      const before = count("open");
      expect(await runMengantarRequest(platform, id, port)).toMatchObject({ state: "unknown" });
      expect(count("open")).toBe(before);
      await due(id);
    }
    port.next.find.push({ outcome: "found", accountId: "secret-account\u0000" }); // the database refuses the text and quotes it
    const err = await runMengantarRequest(platform, id, port).then(() => null, (e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err!.message).toMatch(/^mengantar request failed: [A-Za-z0-9_]+$/);
    expect(err!.cause).toBeUndefined();
  });

  it("an owner whose login e-mail changed or is no longer verified gets no account and no key, at every stage", async () => {
    for (const [slug, change] of [["ganti", { email: "baru@test.local" }], ["cabut", { emailVerified: false }]] as const) {
      const move = (s: S) => admin.update(user).set(change.hasOwnProperty("email") ? { email: `baru-${s.storeId}@test.local` } : change).where(eq(user.id, s.ownerId));
      const queued = await shop(`${slug}-a`), unknown = await shop(`${slug}-b`), late = await shop(`${slug}-c`);
      const q = await ask(queued);
      await move(queued);
      const before = port.calls.length;
      expect(await runMengantarRequest(platform, q, port)).toEqual({ state: "closed" });
      expect(port.calls.length).toBe(before);
      const u = await lost(unknown);
      await move(unknown);
      const opens = count("open");
      expect(await runMengantarRequest(platform, u, port)).toEqual({ state: "closed" });
      expect(count("open")).toBe(opens);
      const l = await ask(late);
      expect(await runMengantarRequest(platform, l, during("currentKey", () => move(late)))).toEqual({ state: "restricted" });
      for (const s of [queued, unknown, late]) expect((await account(s.storeId))?.sealedKey ?? null).toBeNull();
    }
  });

  it("the database asks for the owner, the verified address and a consent and proof of this transaction, from every login", async () => {
    const s = await shop("toko-a");
    const consent = (tx: Pick<typeof admin, "execute">) => tx.execute<{ id: string }>(sql`insert into store_mengantar_consent (store_id, user_id, text_version, account_name, account_email, account_phone) values (${s.storeId}, ${s.ownerId}, 1, 'Budi', ${s.email}, '6281234567890') returning id`);
    const consume = (tx: Pick<typeof admin, "execute">, ref: string) => tx.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${ref}::uuid`);
    const insert = (tx: Pick<typeof admin, "execute">, id: string, ref: string) => tx.execute(sql`insert into store_mengantar_request (store_id, environment, consent_id, step_up_ref) values (${s.storeId}, 'sandbox', ${id}::bigint, ${ref}::uuid)`);
    const whole = (ref: string) => code(admin.transaction(async (tx) => { await consume(tx, ref); await insert(tx, (await consent(tx))[0]!.id, ref); }));
    const before = await proof(s.me); // refused attempts roll back, so it stays unused
    expect(await whole(await issueSellerStepUp(s.me, SUBJECT)), "the proof of a pasted key").toBe("42501");
    await admin.update(user).set({ emailVerified: false }).where(eq(user.id, s.ownerId));
    expect(await whole(before), "not verified").toBe("42501");
    await admin.update(user).set({ emailVerified: true }).where(eq(user.id, s.ownerId));
    await demote(s);
    expect(await whole(before), "not the owner").toBe("42501");
    await admin.execute(sql`update membership set role = 'owner' where user_id = ${s.ownerId}`);
    const [old] = await consent(admin);
    const late = await proof(s.me);
    expect(await code(admin.transaction(async (tx) => { await consume(tx, late); await insert(tx, old!.id, late); })), "a consent of before").toBe("42501");
    const spent = await proof(s.me);
    await consume(admin, spent);
    expect(await code(admin.transaction(async (tx) => insert(tx, (await consent(tx))[0]!.id, spent))), "a proof of before").toBe("42501");
    // Asked of the grants: an insert would also be refused by the trigger, with the same code.
    for (const table of ["store_mengantar_request", "store_mengantar_consent"]) expect((await platform.execute(sql`select has_any_column_privilege(${`public.${table}`}, 'INSERT') as may`))[0], `the worker login has no insert on ${table}`).toEqual({ may: false });
    expect(await requests()).toEqual([]);
    expect(await whole(before), "the control").toBe("ok");
    for (const column of ["account_name", "account_phone"]) expect(await code(admin.execute(sql`update store_mengantar_consent set ${sql.identifier(column)} = '6281234567899'`))).toBe("42501");
    expect(await code(admin.execute(sql`delete from store_mengantar_consent where id = ${old!.id}`))).toBe("42501");
  });

  it("a request moves only forward: over unknown before an outcome, never back to cancellable, never out of an account", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    const set = (v: ReturnType<typeof sql>) => code(platform.execute(sql`update store_mengantar_request set ${v} where id = ${id}`));
    for (const state of ["key_pending", "restricted", "email_taken", "needs_input"]) expect(await set(sql`state = ${state}, provider_account_id = 'acc-1'`), state).toBe("42501");
    expect(await set(sql`state = 'unknown'`), "without counting the attempt").toBe("42501");
    expect(await set(sql`state = 'unknown', attempts = attempts + 3`)).toBe("ok");
    expect(await set(sql`provider_account_id = 'acc-1'`), "an account, and still unknown").toBe("42501");
    expect(await set(sql`state = 'queued', provider_account_id = 'acc-1'`), "an account, and back to the start").toBe("42501");
    expect(await set(sql`attempts = 0`), "more than the one a refusal of Bukalaris gives back").toBe("42501");
    expect(await set(sql`state = 'key_pending', provider_account_id = 'acc 1'`), "not an id").toBe("23514");
    expect(await set(sql`state = 'key_pending', provider_account_id = 'acc-1'`)).toBe("ok");
    expect(await set(sql`state = 'restricted'`)).toBe("ok");
    for (const state of ["queued", "unknown", "key_pending", "email_taken", "needs_input", "cancelled"]) expect(await set(sql`state = ${state}, generation = generation + 1`), state).toBe("42501");
    await paste(s); // a pasted key ends also this one
    expect((await req(id)).state).toBe("closed");
  });

  it("two workers that start at the same moment make one round and one account", async () => {
    for (const slug of ["toko-a", "toko-b", "toko-c"]) {
      const s = await shop(slug);
      const id = await ask(s);
      const before = count("open");
      const states = (await Promise.all([1, 2, 3].map(() => runMengantarRequest(platform, id, port)))).map((r) => r.state);
      expect(states).toContain("connected");
      expect(count("open") - before).toBe(1);
    }
  });

  it("an opened account that the lookup by our own id does not show is not used", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    port.next.open.push({ outcome: "opened", accountId: "acc-1" });
    port.next.find.push({ outcome: "none" });
    expect(await runMengantarRequest(platform, id, port)).toMatchObject({ state: "unknown" });
    expect(await req(id)).toMatchObject({ providerAccountId: null });
    expect(count("currentKey")).toBe(0);
  });

  it("two stores that are told the same account at the same time: one keeps it, the other waits for a person", async () => {
    const a = await shop("toko-a"), b = await shop("toko-b");
    const first = await ask(a), second = await ask(b);
    for (let i = 0; i < 2; i++) port.next.open.push({ outcome: "opened", accountId: "acc-same" });
    // Both pass the look before the write: the rows are held until both writes wait for them, so the index has to decide.
    let here = 0, go!: () => void, held!: () => void;
    const both = new Promise<void>((r) => (go = r)), locked = new Promise<void>((r) => (held = r));
    const same: MengantarAccountPort = { ...during("open", async () => {}), find: async () => { if (++here === 2) go(); await locked; return { outcome: "found", accountId: "acc-same" }; }, currentKey: async () => ({ outcome: "key_pending" }) };
    const rounds = Promise.all([first, second].map((id) => runMengantarRequest(platform, id, same)));
    await both;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`select 1 from store_mengantar_request for update`);
      held();
      await vi.waitFor(async () => expect(await admin.execute(sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query ilike 'update "store_mengantar_request"%'`)).toHaveLength(2), { timeout: 4000, interval: 20 });
    });
    const out = await rounds;
    expect(out.map((r) => r.state).sort()).toEqual(["key_pending", "restricted"]);
    expect((await requests()).filter((r) => r.providerAccountId === "acc-same")).toHaveLength(1);
    expect((await requests()).find((r) => r.state === "restricted")).toMatchObject({ resultCode: "account_conflict", leaseUntil: null });
  });

  it("the switch, the stop and a suspended store also hold back a request that is under way", async () => {
    const a = await shop("toko-a"), b = await shop("toko-b");
    const unknown = await lost(a), waiting = await ask(b);
    port.next.currentKey.push({ outcome: "key_pending" });
    await runMengantarRequest(platform, waiting, port);
    await due(waiting);
    const calls = port.calls.length;
    const held = async (why: string) => { for (const [id, state] of [[unknown, "unknown"], [waiting, "key_pending"]] as const) expect(await runMengantarRequest(platform, id, port)).toEqual({ state, stopped: why }); };
    await setting(false);
    await held("paused");
    await setting(true, true);
    await held("blocked");
    await setting(true);
    await platform.update(store).set({ status: "suspended" });
    await held("store_inactive");
    await platform.update(store).set({ status: "active" });
    vi.stubEnv("NODE_ENV", "production");
    await held("paused");
    vi.stubEnv("NODE_ENV", "test");
    expect(port.calls.length).toBe(calls);
    // Suspended while the key is on its way: not connected, and tried again later.
    expect(await runMengantarRequest(platform, waiting, during("currentKey", () => platform.update(store).set({ status: "suspended" }).where(eq(store.id, b.storeId)).then(() => {})))).toMatchObject({ state: "key_pending", retryAfterMs: expect.any(Number) });
    expect((await account(b.storeId))?.sealedKey ?? null).toBeNull();
  });

  it("a key that arrives for a suspended store or a former owner is not used for any call; a change during the check still stores nothing", async () => {
    for (const [slug, move, state] of [["henti", (s: S) => admin.update(store).set({ status: "suspended" }).where(eq(store.id, s.storeId)), "key_pending"], ["pindah", demote, "restricted"]] as const) {
      const before = await shop(`${slug}-a`), while_ = await shop(`${slug}-b`);
      const check = new FakeProviderCheck();
      setProviderCheckTransport(check);
      const a = await ask(before);
      expect(await runMengantarRequest(platform, a, during("currentKey", () => move(before)))).toMatchObject({ state });
      expect(check.calls, "the key was not used").toEqual([]);
      const b = await ask(while_);
      const plain = check.check.bind(check);
      check.check = async (i) => { const r = await plain(i); await move(while_); return r; };
      expect(await runMengantarRequest(platform, b, port)).toMatchObject({ state });
      expect(check.calls).toHaveLength(1);
      for (const s of [before, while_]) expect((await account(s.storeId))?.sealedKey ?? null).toBeNull();
    }
  });

  it("a requested key is replaced and removed like any other, also by the version before", async () => {
    const s = await shop("toko-a"), t = await shop("toko-b");
    for (const x of [s, t]) await runMengantarRequest(platform, await ask(x), port);
    await paste(s);
    expect(await account(s.storeId)).toMatchObject({ connectedVia: "own_key", status: "active", revision: 2 });
    const ref = await issueSellerStepUp(t.me, SUBJECT);
    expect(await code(withStore(db, t.storeId, async (tx) => {
      await tx.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${ref}::uuid`);
      await tx.execute(sql`update store_shipping_account set sealed_key = null, key_id = null, sealed_at = null, key_fingerprint = null, key_hint = null, status = 'needs_key', last_checked_at = null, last_result = null, step_up_ref = ${ref}::uuid where kind = 'seller_owned'`);
    }))).toBe("ok");
    expect(await account(t.storeId), "the version before leaves the column as it was").toMatchObject({ connectedVia: "request", status: "needs_key" });
    // That version pastes: it does not name the column either.
    const row = (await account(t.storeId))!, k = sealShippingKey(PASTED, t.storeId, row.id, "seller_owned"), again = await issueSellerStepUp(t.me, SUBJECT);
    expect(await code(withStore(db, t.storeId, async (tx) => {
      await tx.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${again}::uuid`);
      await tx.execute(sql`update store_shipping_account set sealed_key = ${k.sealedKey}, key_id = ${k.keyId}, sealed_at = now(), key_fingerprint = 'hmac:p', key_hint = 'p', status = 'active', step_up_ref = ${again}::uuid where id = ${row.id}`);
    }))).toBe("ok");
    expect(await account(t.storeId)).toMatchObject({ connectedVia: "own_key", status: "active" });
  });
});

describe("T-241 part 2: the screens", () => {
  const KEY_PROOF = { action: "integrations.provider_key", subjectId: "mengantar" } as const;
  const again = async (s: S, over: Record<string, unknown> = {}) => reconnectMengantarAccount(s.me, { environment: "sandbox", requestProofId: await proof(s.me), keyProofId: await issueSellerStepUp(s.me, KEY_PROOF), ...over });
  const connected = async (slug: string) => {
    const s = await shop(slug);
    const id = await ask(s);
    await runMengantarRequest(platform, id, port);
    expect((await req(id)).state).toBe("connected");
    return { s, id };
  };
  const mails = async (subject: string) => (await admin.select({ to: mailOutbox.toEmail, subject: mailOutbox.subject, text: mailOutbox.textBody }).from(mailOutbox)).filter((m) => m.subject.includes(subject));
  const jobs = (id: number) => admin.select({ status: job.status }).from(job).where(and(eq(job.kind, MENGANTAR_REQUEST_JOB), sql`${job.payload}->>'requestId' = ${String(id)}`));

  it("consent_text_is_pinned_to_its_version: both agreements are asked for, and other words need another version", async () => {
    expect({ version: MENGANTAR_CONSENT_VERSION, sha: createHash("sha256").update(JSON.stringify(MENGANTAR_CONSENT_TEXT)).digest("hex").slice(0, 16) }).toEqual({ version: 1, sha: "03f18e3300d45531" });
    const s = await shop("toko-a");
    expect(await code(ask(s, { terms: false }))).not.toBe("ok");
    expect(await code(ask(s, { consent: false }))).not.toBe("ok");
    expect(await requests()).toEqual([]);
  });

  it("the current key is fetched again with the same account: the old key goes first, and no second account is asked for", async () => {
    const { s, id } = await connected("toko-a");
    const before = await req(id);
    expect(await mengantarAccountRequest(s.me)).toMatchObject({ connected: true, viaRequest: true, reconnect: ["sandbox"], request: { email: s.email } });
    const acc = port.accounts.get(before.externalId)!;
    acc.apiKey = "NEW-KEY-MADE-AT-THE-PROVIDER-0123456789";
    port.calls.length = 0;
    await again(s);
    expect(await account(s.storeId)).toMatchObject({ status: "needs_key", sealedKey: null });
    expect(await req(id)).toMatchObject({ state: "key_pending", generation: before.generation + 1, connectedAt: null, externalId: before.externalId, consentId: before.consentId });
    expect(await mengantarAccountRequest(s.me)).toMatchObject({ connected: false, reconnect: [] });
    expect(await code(again(s)), "twice").toBe("request_open");
    expect((await runOnce(platform, { workerId: "T241" })).filter((j) => j.kind === MENGANTAR_REQUEST_JOB && j.status === "done").length).toBeGreaterThan(0);
    expect(port.calls.map((c) => c.call)).toEqual(["find", "currentKey"]);
    expect(await openProviderKey(s.me, "mengantar")).toBe(acc.apiKey);
    expect(await account(s.storeId)).toMatchObject({ connectedVia: "request", status: "active", stepUpRef: (await req(id)).stepUpRef });
    expect((await admin.select({ a: auditLog.action }).from(auditLog).where(sql`${auditLog.action} like 'courier_account.%' or ${auditLog.action} like 'provider.key.%'`).orderBy(auditLog.id)).map((r) => r.a)).toEqual(["courier_account.request.create", "provider.key.connect", "provider.key.remove", "courier_account.request.reconnect", "provider.key.connect"]);
  });

  it("reconnect_needs_the_same_owner_and_address, two step-ups and an open switch; whatever is refused leaves the stored key in place", async () => {
    const { s, id } = await connected("toko-a");
    const key = await openProviderKey(s.me, "mengantar");
    const same = async (why: string) => { expect((await req(id)).state, why).toBe("connected"); expect(await openProviderKey(s.me, "mengantar"), why).toBe(key); };
    expect(await code(again({ ...s, me: { ...s.me, role: "staff" } as SellerScope }, { requestProofId: await proof(s.me), keyProofId: "" }))).not.toBe("ok");
    expect(await code(again(s, { keyProofId: "" }))).toBe("reauth_required");
    await same("without the step-up of the key");
    expect(await code(again(s, { requestProofId: "" }))).toBe("reauth_required");
    await same("without the step-up of the request");
    await setting(false);
    expect(await code(again(s))).toBe("requests_off");
    await setting(true, true);
    expect(await code(again(s))).toBe("requests_off");
    await same("closed");
    await setting(true);
    expect(await code(again(s, { environment: "production" }))).toBe("no_account");
    vi.stubEnv("MENGANTAR_SANDBOX_ORIGIN", undefined);
    vi.stubEnv("NODE_ENV", "production");
    expect(await code(again(s))).toBe("provider_unavailable");
    vi.stubEnv("NODE_ENV", "test");
    await same("no courier connection");
    const second = await makeUser("owner-two");
    await platform.insert(membership).values({ storeId: s.storeId, userId: second, role: "owner" });
    const other = bindSession(await seller(second, s.storeId), await sessionOf(second));
    expect((await mengantarAccountRequest(other)).reconnect).toEqual([]);
    expect(await code(again({ ...s, me: other }))).toBe("no_account");
    await admin.update(user).set({ email: "baru@test.local" }).where(eq(user.id, s.ownerId));
    expect(await code(again(s))).toBe("no_account");
    await admin.update(user).set({ email: s.email, emailVerified: false }).where(eq(user.id, s.ownerId));
    expect(await code(again(s))).toBe("no_account");
    await same("another person or address");
  });

  it("a pasted key is never given up for a requested one, and a removed requested key comes back only through its own account", async () => {
    const { s, id } = await connected("toko-a");
    await paste(s);
    expect((await mengantarAccountRequest(s.me))).toMatchObject({ viaRequest: false, reconnect: [] });
    expect(await code(again(s))).toBe("own_key");
    expect(await openProviderKey(s.me, "mengantar")).toBe(PASTED);
    await removeProviderKey(s.me, { provider: "mengantar", proofId: await issueSellerStepUp(s.me, KEY_PROOF) });
    expect(await code(ask(s)), "a second account for the same address").toBe("reconnect_instead");
    expect(await mengantarAccountRequest(s.me)).toMatchObject({ connected: false, reconnect: ["sandbox"] });
    await again(s, { keyProofId: "" }); // nothing stored, nothing to give up
    await runMengantarRequest(platform, id, port);
    expect(await account(s.storeId)).toMatchObject({ connectedVia: "request", status: "active" });
  });

  it("reconnect_rule_holds_in_the_database: no login opens a connected request again without the owner's step-up, with a stored key, or with anything else changed", async () => {
    const { s, id } = await connected("toko-a");
    const raw = (o: { consume?: string; clear?: boolean; ref?: string; extra?: string; db?: typeof db } = {}) => async () => withStore(o.db ?? db, s.storeId, async (tx) => {
      const [k, r] = [await issueInside(), o.ref ?? (await proof(s.me))];
      if (o.clear !== false) {
        await tx.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${k}`);
        await tx.execute(sql`update store_shipping_account set sealed_key = null, key_id = null, sealed_at = null, key_fingerprint = null, key_hint = null, status = 'needs_key', last_checked_at = null, last_result = null, step_up_ref = ${k}::uuid where kind = 'seller_owned'`);
      }
      if (o.consume !== "no") await tx.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${r}`);
      await tx.execute(sql`update store_mengantar_request set state = 'key_pending', generation = generation + ${o.extra === "generation" ? 2 : 1}, step_up_ref = ${r}::uuid where id = ${id}`);
      throw new Error("would_work");
    });
    const issueInside = () => issueSellerStepUp(s.me, KEY_PROOF);
    const result = (f: () => Promise<unknown>) => f().then(() => "ok", (e: Error & { cause?: { code?: string } }) => e.cause?.code ?? e.message);
    expect(await result(raw()), "the allowed way").toBe("would_work");
    expect(await result(raw({ consume: "no" }))).toBe("42501");
    expect(await result(raw({ clear: false })), "a key is still stored").toBe("42501");
    expect(await result(raw({ extra: "generation" }))).toBe("42501");
    expect(await result(raw({ ref: await issueSellerStepUp(s.me, KEY_PROOF) })), "the step-up of the key is not the one of the request").toBe("42501");
    for (const state of ["queued", "unknown", "restricted", "closed"]) expect(await code(admin.execute(sql`update store_mengantar_request set state = ${state}, generation = generation + 1 where id = ${id}`)), state).toBe("42501");
    expect(await code(platform.execute(sql`update store_mengantar_request set state = 'key_pending', generation = generation + 1 where id = ${id}`)), "the worker by itself").toBe("42501");
    expect((await req(id)).state).toBe("connected");
  });

  it("an owner who is gone by the time the key arrives gets nothing back", async () => {
    const { s, id } = await connected("toko-a");
    await again(s);
    await admin.update(user).set({ email: "baru@test.local" }).where(eq(user.id, s.ownerId));
    expect(await runMengantarRequest(platform, id, port)).toEqual({ state: "restricted" });
    expect(await account(s.storeId)).toMatchObject({ status: "needs_key", sealedKey: null });
    expect(await mails("belum terhubung")).toMatchObject([{ to: "baru@test.local" }]);
  });

  it("the owner is told when a request ends without an account, once, without an id or a key", async () => {
    for (const [slug, answer, words] of [["toko-a", { outcome: "email_taken" }, "sudah terdaftar di Mengantar"], ["toko-b", { outcome: "needs_input", field: "phone" }, "ditolak Mengantar"], ["toko-c", { outcome: "restricted" }, "perlu dicek"]] as const) {
      const s = await shop(slug);
      const id = await ask(s);
      port.next.open.push(answer);
      await runMengantarRequest(platform, id, port);
      await runMengantarRequest(platform, id, port);
      const mine = (await mails("belum terhubung")).filter((m) => m.to === s.email);
      expect(mine).toMatchObject([{ text: expect.stringContaining(words) }]);
      expect(mine[0]!.text).not.toContain((await req(id)).externalId);
    }
    const s = await shop("toko-d");
    await ask(s);
    await paste(s); // the owner did this, so there is nothing to tell
    expect((await mails("belum terhubung")).filter((m) => m.to === s.email)).toEqual([]);
  });

  it("'Cek lagi' starts a request that has no job left, adds none beside a live one and keeps the wait", async () => {
    const s = await shop("toko-a");
    const id = await ask(s);
    await wakeMengantarRequest(s.me);
    expect(await jobs(id)).toEqual([{ status: "pending" }]);
    await admin.update(job).set({ status: "done" }).where(eq(job.kind, MENGANTAR_REQUEST_JOB));
    expect(await code(wakeMengantarRequest({ ...s.me, role: "staff" } as SellerScope))).toBe("forbidden");
    await wakeMengantarRequest(s.me);
    expect((await jobs(id)).map((j) => j.status).sort()).toEqual(["done", "pending"]);
    await setting(false);
    expect(await code(wakeMengantarRequest(s.me))).toBe("requests_off");
  });

  it("no_wake_up_is_lost: a round that is stopping does not count as work, and a claim beside the switch waits for it", async () => {
    const running = () => admin.update(job).set({ status: "running", lockedBy: "T241", lockedUntil: new Date(Date.now() + 60_000) }).where(eq(job.kind, MENGANTAR_REQUEST_JOB));
    const { s, id } = await connected("toko-a");
    await running(); // the round that connected it has not ended yet
    await again(s);
    expect((await jobs(id)).map((j) => j.status).sort(), "connecting again").toEqual(["pending", "running"]);
    await running();
    await wakeMengantarRequest(s.me);
    expect((await jobs(id)).map((j) => j.status).sort(), "Cek lagi").toEqual(["pending", "running", "running"]);

    await setting(false);
    await running();
    let round: Promise<unknown> = Promise.resolve();
    await platform.transaction(async (tx) => {
      await tx.execute(sql`update provider_live_setting set account_requests_open = true where provider = 'mengantar'`);
      await wakeOpenRequests(tx);
      round = runMengantarRequest(platform, id, port); // the last running job looks at the switch now
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(await round).toEqual({ state: "connected" });
    expect((await jobs(id)).filter((j) => j.status === "pending")).toHaveLength(1);
  });

  it("one_account_per_address: a request that was closed after its account was opened is connected again, never doubled", async () => {
    const { s, id } = await connected("toko-a");
    const removeKey = async () => removeProviderKey(s.me, { provider: "mengantar", proofId: await issueSellerStepUp(s.me, KEY_PROOF) });
    await again(s);
    await paste(s);
    expect(await req(id)).toMatchObject({ state: "closed", hasAccount: true });
    await removeKey();
    expect(await code(ask(s))).toBe("reconnect_instead");
    const phone = (await admin.select().from(storeMengantarConsent))[0]!.accountPhone;
    const second = async () => withStore(db, s.storeId, async (tx) => {
      const p = await proof(s.me);
      await tx.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${p}`);
      const [c] = await tx.execute<{ id: string }>(sql`insert into store_mengantar_consent (store_id, user_id, text_version, account_name, account_email, account_phone) values (${s.storeId}, ${s.ownerId}, 1, 'Budi Pemilik', ${s.email}, ${phone}) returning id`);
      await tx.execute(sql`insert into store_mengantar_request (store_id, environment, consent_id, step_up_ref) values (${s.storeId}, 'sandbox', ${c!.id}::bigint, ${p}::uuid)`);
    });
    expect(await code(second()), "the database, for the seller login").toBe("42501");
    expect((await mengantarAccountRequest(s.me)).reconnect).toEqual(["sandbox"]);
    await again(s, { keyProofId: "" });
    expect(await runMengantarRequest(platform, id, port)).toEqual({ state: "connected" });
    expect([(await requests()).length, count("open"), (await account(s.storeId))!.connectedVia]).toEqual([1, 1, "request"]);

    // The same after the owner's address changed for a while, and nothing for a request that never had an account.
    await again(s);
    await admin.update(user).set({ email: "baru@test.local" }).where(eq(user.id, s.ownerId));
    expect(await runMengantarRequest(platform, id, port)).toEqual({ state: "restricted" });
    await paste(s);
    await removeKey();
    await admin.update(user).set({ email: s.email }).where(eq(user.id, s.ownerId));
    expect(await code(ask(s))).toBe("reconnect_instead");
    const t = await shop("toko-b");
    await ask(t);
    await paste(t);
    await removeProviderKey(t.me, { provider: "mengantar", proofId: await issueSellerStepUp(t.me, KEY_PROOF) });
    expect((await mengantarAccountRequest(t.me)).reconnect).toEqual([]);
    expect(await code(again(t, { keyProofId: "" }))).toBe("no_account");
    expect(await code(ask(t))).toBe("ok");
  });

  it("a round that ends while the owner's screen is read never shows as ended without an account", async () => {
    const { s, id } = await connected("toko-a");
    await again(s);
    let view: ReturnType<typeof mengantarAccountRequest> | undefined;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(sql`lock table store_mengantar_request in access exclusive mode`);
      view = mengantarAccountRequest(s.me);
      await new Promise((r) => setTimeout(r, 300)); // it waits at the request now
      await tx.execute(sql`update store_mengantar_request set state = 'connected', connected_at = now() where id = ${id}`);
      await tx.execute(sql`update store_shipping_account set sealed_key = 'x', key_id = 'x', sealed_at = now(), key_fingerprint = repeat('0', 64), key_hint = '0000', status = 'active' where store_id = ${s.storeId} and kind = 'seller_owned'`);
    });
    expect(await view).toMatchObject({ connected: true, request: { state: "connected" } });
  });

  it("a key pasted at the same moment is seen by the database before a request is opened again", async () => {
    const { s, id } = await connected("toko-a");
    const sealed = (await account(s.storeId))!;
    await removeProviderKey(s.me, { provider: "mengantar", proofId: await issueSellerStepUp(s.me, KEY_PROOF) });
    const p = await proof(s.me);
    let reopened: Promise<string> = Promise.resolve("");
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.update(storeShippingAccount).set({ sealedKey: sealed.sealedKey, keyId: sealed.keyId, sealedAt: sealed.sealedAt, keyFingerprint: sealed.keyFingerprint, keyHint: sealed.keyHint, status: "active" }).where(own(s.storeId));
      reopened = code(withStore(db, s.storeId, async (q) => {
        await q.execute(sql`update store_step_up_proof set consumed_at = now() where id = ${p}`);
        await q.execute(sql`update store_mengantar_request set state = 'key_pending', generation = generation + 1, step_up_ref = ${p}::uuid where id = ${id}`);
      }));
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(await reopened).toBe("42501");
    expect((await req(id)).state).toBe("connected");
  });

  it("account_requests_need_two_operators: one cannot open it alone, a later change voids the approval, closing is immediate and opening takes up what waited", async () => {
    await setting(false);
    const op = await makeOperator([...DEFAULT_OPERATOR_CAPABILITIES, "providers.manage"]);
    const second = await makeOperator([...DEFAULT_OPERATOR_CAPABILITIES, "providers.manage"]);
    const plain = await makeOperator(DEFAULT_OPERATOR_CAPABILITIES.filter((c) => c !== "providers.manage"));
    const why = "Uji coba dimulai";
    const now = async () => mengantarAccountRequestsSetting(op);
    const { revision } = await now();
    expect(await code(requestMengantarAccountRequestsOn(plain, { revision, reason: why }))).not.toBe("ok");
    const { approvalId } = await requestMengantarAccountRequestsOn(op, { revision, reason: why });
    expect(await code(runApprovedMengantarAccountRequests(op, approvalId)), "not approved yet").not.toBe("ok");
    expect(await code(decideApproval(op, approvalId, "approve"))).toBe("self_approval");
    await decideApproval(second, approvalId, "approve");
    expect(await code(runApprovedMengantarAccountRequests(second, approvalId)), "only who asked").not.toBe("ok");
    await closeMengantarAccountRequests(op, { revision, reason: "Ditahan dulu" });
    expect(await code(runApprovedMengantarAccountRequests(op, approvalId)), "the row changed since").toBe("conflict");
    expect((await now()).open).toBe(false);

    await setting(true);
    const s = await shop("toko-a");
    const id = await ask(s);
    await setting(false);
    await runOnce(platform, { workerId: "T241" });
    expect((await jobs(id)).map((j) => j.status)).toEqual(["done"]);
    expect(await now()).toMatchObject({ open: false, waitingTotal: 1, waiting: [{ id, storeId: s.storeId, state: "queued", resultCode: "paused" }] });
    const fresh = await requestMengantarAccountRequestsOn(op, { revision: revision + 1, reason: why });
    await decideApproval(second, fresh.approvalId, "approve");
    await runApprovedMengantarAccountRequests(op, fresh.approvalId);
    expect(await now()).toMatchObject({ open: true, revision: revision + 2 });
    expect(await code(runApprovedMengantarAccountRequests(op, fresh.approvalId)), "used once").not.toBe("ok");
    expect((await jobs(id)).map((j) => j.status).sort()).toEqual(["done", "pending"]);

    // Mengantar refuses Bukalaris itself: resuming clears the stop and opens nothing by itself.
    await setting(false, true);
    await admin.update(job).set({ status: "done" }).where(eq(job.kind, MENGANTAR_REQUEST_JOB));
    await resumeMengantarAccountRequests(op, { revision: revision + 2, reason: "Sudah beres dengan Mengantar" });
    expect(await now()).toMatchObject({ open: false, blockedAt: null });
    expect((await jobs(id)).every((j) => j.status === "done"), "nothing to start while the switch is closed").toBe(true);
    expect((await platform.select({ a: auditLog.action }).from(auditLog).where(sql`${auditLog.action} like 'provider.account_requests.%'`).orderBy(auditLog.id)).map((r) => r.a)).toEqual(["provider.account_requests.off", "provider.account_requests.on", "provider.account_requests.resume"]);
    expect(JSON.stringify(await now())).not.toContain(s.email);
  });
});
