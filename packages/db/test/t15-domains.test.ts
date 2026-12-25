import { Resolver } from "node:dns/promises";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { schedulerTick } from "../src/ops/jobs/scheduler.ts";
import { cachedPrimaryHost, customHostStore, forgetCustomHosts, HOST_CACHE_MAX, HOST_CACHE_MS, primaryHost, primaryStoreLinks } from "../src/platform/custom-host.ts";
import { customHostCandidate, isApexHost, parseCustomHost, recordName } from "../src/platform/domain-name.ts";
import { CloudflareDomainProvider, DomainProviderError, domainProvider, FakeDomainProvider } from "../src/platform/domain-provider.ts";
import { addDomain, checkDomain, consoleDomains, DOMAIN_CLAIM_DAYS, removeDomain, RL_DOMAIN, sellerDomains, setPrimaryDomain, STORE_DOMAIN_LIMIT, sweepDomains, syncDomain } from "../src/platform/domains.ts";
import "../src/platform/domain-jobs.ts";
import { DomainError, inStore, type SellerScope } from "../src/platform/scoped.ts";
import { auditLog, job, mailOutbox, media, membership, store, storeDomain } from "../src/schema.ts";
import { buyerStatusLink } from "../src/seller/commerce/buyer-contact.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { feedItems } from "../src/storefront/feeds.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, makeOperator, makeStore, makeUser, platform, seller } from "./helpers.ts";

// T-15: seller domains. Seller services run as bukalaris_app, the worker's half as bukalaris_platform, the provider is a fake per test.

const ROOTS = { platform: "platform.test", store: "stores.test" };
const code = async (p: Promise<unknown> | (() => unknown)) => {
  try {
    await (typeof p === "function" ? p() : p);
    return "ok";
  } catch (err) {
    return err instanceof DomainError ? err.code : ((err as { cause?: { code?: string } }).cause?.code ?? String(err));
  }
};
const row = async (id: number) => (await platform.select().from(storeDomain).where(eq(storeDomain.id, id)))[0]!;
const one = async (s: SellerScope, id: number) => (await sellerDomains(s)).domains.find((d) => d.id === id);
const actions = async (storeId: number) => (await platform.select({ a: auditLog.action }).from(auditLog).where(eq(auditLog.storeId, storeId)).orderBy(auditLog.id)).map((r) => r.a).filter((a) => a.startsWith("domain."));

const hostStore = (host: string) => customHostStore(host, () => db);
const primaryOf = (slug: string) => cachedPrimaryHost(slug, () => db);

let fake: FakeDomainProvider;
beforeEach(() => {
  fake = new FakeDomainProvider();
  forgetCustomHosts();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A domain that is served: claimed by the seller, connected at the provider, seen by the worker. */
async function served(s: SellerScope, host: string) {
  const { id } = await addDomain(s, host);
  fake.say(host, { hostnameState: "active", certificateState: "active", reason: null });
  await syncDomain(platform, fake, id);
  forgetCustomHosts();
  expect((await row(id)).status).toBe("active");
  return id;
}

describe("which host may be claimed (DOM-2)", () => {
  it("takes a subdomain as people paste it", () => {
    for (const typed of ["www.toko.com", " https://WWW.toko.com/ ", "http://www.toko.com", "www.toko.com."]) expect(parseCustomHost(typed, ROOTS)).toBe("www.toko.com");
    expect(parseCustomHost("shop.toko-ku.co.id", ROOTS)).toBe("shop.toko-ku.co.id");
  });

  it.each([
    ["domain_apex", ["toko.com", "toko.co.id", "toko.my.id", "toko.co.uk", "toko.id"]],
    ["domain_invalid", ["", "toko", "www.toko.com:8080", "www.toko.com/jual", "*.toko.com", "a@www.toko.com", "1.2.3.4", "[::1]", "www..toko.com", "-www.toko.com", "www_a.toko.com", "www.toko.com?x=1", "www.toko.localhost", "www.toko.local", "a b.toko.com", "www.toko.c0m"]],
    ["domain_reserved", ["platform.test", "www.platform.test", "app.platform.test", "a.stores.test", "x.y.stores.test", "bukalaris.toko.com", "www.buka-laris.com", "app.bukalaris-login.com"]],
    ["domain_letters", ["www.xn--tko-1na.com", "xn--a.toko.com", "www.tökö.com", "www.toko.сom"]],
    ["domain_long", [`${"a".repeat(60)}.toko.com`]],
  ])("refuses %s", async (expected, hosts) => {
    for (const host of hosts) expect([host, await code(() => parseCustomHost(host, ROOTS))]).toEqual([host, expected]);
  });

  it("names the www address in the apex refusal", () => {
    expect(() => parseCustomHost("toko.co.id", ROOTS)).toThrow(/www\.toko\.co\.id/);
    expect(isApexHost("www.toko.co.id")).toBe(false);
    expect(["www.toko.com", "shop.jakarta.toko.co.id"].map(recordName)).toEqual(["www", "shop.jakarta"]);
  });

  it("a request host is looked up only when it could be a seller's domain", () => {
    expect(customHostCandidate("WWW.Toko.com:443", ROOTS)).toBe("www.toko.com");
    for (const host of [null, "", "127.0.0.1:3000", "localhost", "a.stores.test", "x.y.platform.test", "platform.test", "a'b.toko.com"]) expect([host, customHostCandidate(host, ROOTS)]).toEqual([host, null]);
  });
});

describe("ownership and isolation", () => {
  it("only the owner of a store sees or changes its domains", async () => {
    const a = await makeStore("dom-a");
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: a.storeId, userId: staffId, role: "staff" });
    const staff = await seller(staffId, a.storeId);
    const { id } = await addDomain(a.owner, "www.toko-a.com");
    for (const attempt of [sellerDomains(staff), addDomain(staff, "www.lain.com"), checkDomain(staff, id, 0), setPrimaryDomain(staff, null), removeDomain(staff, id)]) expect(await code(attempt)).toBe("forbidden");
  });

  it("another store cannot read, check, choose or remove a domain, and the same host is refused while it is claimed", async () => {
    const [a, b] = [await makeStore("dom-a"), await makeStore("dom-b")];
    const id = await served(a.owner, "www.toko-a.com");
    expect((await sellerDomains(b.owner)).domains).toEqual([]);
    expect(await code(checkDomain(b.owner, id, 0))).toBe("not_found");
    expect(await code(setPrimaryDomain(b.owner, id))).toBe("domain_not_active");
    expect(await code(removeDomain(b.owner, id))).toBe("not_found");
    expect(await code(addDomain(b.owner, "www.toko-a.com"))).toBe("domain_taken");
    expect(await code(addDomain(a.owner, "www.toko-a.com"))).toBe("domain_exists");
    expect((await row(id)).status).toBe("active");
  });

  it("the web app's role cannot declare a domain served, move it to another store or write what the provider said", async () => {
    const [a, b] = [await makeStore("dom-a"), await makeStore("dom-b")];
    const { id } = await addDomain(a.owner, "www.toko-a.com");
    const as = (s: SellerScope, q: ReturnType<typeof sql>) => code(inStore(s, ({ exec }) => exec.execute(q)));
    for (const set of [sql`status = 'active'`, sql`store_id = ${b.storeId}`, sql`host = 'www.lain.com'`, sql`provider_ref = 'x'`, sql`hostname_state = 'active'`, sql`proof_token = null`]) expect(await as(a.owner, sql`update store_domain set ${set} where id = ${id}`)).toBe("42501");
    expect(await as(a.owner, sql`insert into store_domain (store_id, host, created_by) values (${b.storeId}, 'www.lain.com', 'x')`)).toBe("42501");
    expect(await as(a.owner, sql`delete from store_domain where id = ${id}`)).toBe("42501");
    // A primary domain must be served, whoever writes it.
    expect(await as(a.owner, sql`update store_domain set is_primary = true where id = ${id}`)).toBe("23514");
  });

  it("the database refuses a served claim without both active states, a changed host and a claim that returns from removal", async () => {
    const a = await makeStore("dom-a");
    const { id } = await addDomain(a.owner, "www.toko-a.com");
    const worker = (set: ReturnType<typeof sql>) => code(platform.execute(sql`update store_domain set ${set} where id = ${id}`));
    const activate = (h: string, c: string) => worker(sql`status = 'active', activated_at = now(), provider_ref = 'x', hostname_state = ${h}, certificate_state = ${c}`);
    expect(await activate("active", "pending_validation")).toBe("23514");
    expect(await activate("pending", "active")).toBe("23514");
    expect(await worker(sql`host = 'www.lain.com'`)).toBe("23514");
    expect(await worker(sql`status = 'removed', removed_at = now()`)).toBe("23514"); // nobody asked for it
    await removeDomain(a.owner, id);
    expect(await activate("active", "active")).toBe("23514");
    expect(await worker(sql`removal_requested_at = null`)).toBe("23514");
    await syncDomain(platform, fake, id);
    expect((await row(id)).status).toBe("removed");
    expect(await worker(sql`status = 'pending', removed_at = null, removal_requested_at = null`)).toBe("23514");
  });

  it("a store has a small number of domains and of new claims a day", async () => {
    const a = await makeStore("dom-a");
    for (let i = 0; i < STORE_DOMAIN_LIMIT; i++) await addDomain(a.owner, `d${i}.toko-a.com`);
    expect(await code(addDomain(a.owner, "lebih.toko-a.com"))).toBe("domain_limit");
    for (let i = STORE_DOMAIN_LIMIT + 1; i < RL_DOMAIN.add.limit; i++) await code(addDomain(a.owner, "lebih.toko-a.com"));
    expect(await code(addDomain(a.owner, "lebih.toko-a.com"))).toBe("rate_limited");
  });
});

describe("the worker's half: activation, loss, removal", () => {
  it("creates the host once, waits, and serves it only when the host and its certificate are both active", async () => {
    const a = await makeStore("dom-a");
    const { id, host } = await addDomain(a.owner, "www.toko-a.com");
    await syncDomain(platform, fake, id);
    expect(await one(a.owner, id)).toMatchObject({ state: "waiting", reason: "dns", proof: null });
    fake.say(host, { hostnameState: "active", certificateState: "pending_validation", reason: null });
    await syncDomain(platform, fake, id);
    expect(await one(a.owner, id)).toMatchObject({ state: "waiting", reason: "certificate" });
    fake.say(host, { hostnameState: "pending", certificateState: "active", reason: "dns" });
    await syncDomain(platform, fake, id);
    expect(await one(a.owner, id)).toMatchObject({ state: "waiting" });
    expect(await hostStore(host)).toBeNull();
    fake.say(host, { hostnameState: "active", certificateState: "active", reason: null });
    await syncDomain(platform, fake, id);
    expect(await one(a.owner, id)).toMatchObject({ state: "active", primary: false, reason: null });
    expect(await hostStore(host)).toBe("dom-a");
    expect(fake.calls.filter((c) => c.startsWith("create"))).toEqual([`create ${host}`]);
    expect(await actions(a.storeId)).toEqual([`domain.add:${host}`, `domain.active:${host}`]);
  });

  it("a create whose answer was lost is found, not repeated", async () => {
    const a = await makeStore("dom-a");
    const { id, host } = await addDomain(a.owner, "www.toko-a.com");
    const known = fake.say(host, {});
    await syncDomain(platform, fake, id);
    expect((await row(id)).providerRef).toBe(known.ref);
    expect(fake.calls).toEqual([`find ${host}`]);
  });

  it("a renewal keeps the domain; a lost one stops being served and primary, and the links go back to the store's address", async () => {
    const a = await makeStore("dom-a");
    const id = await served(a.owner, "www.toko-a.com");
    await setPrimaryDomain(a.owner, id);
    expect((await primaryStoreLinks(db, "dom-a", { NODE_ENV: "test", STORE_ROOT_DOMAIN: "stores.test" })).storefront).toBe("https://www.toko-a.com");
    fake.say("www.toko-a.com", { certificateState: "pending_validation" });
    await syncDomain(platform, fake, id);
    expect(await one(a.owner, id)).toMatchObject({ state: "active", primary: true });
    for (const state of [{ hostnameState: "moved", certificateState: "active" }, { hostnameState: "active", certificateState: "expired" }]) {
      fake.say("www.toko-a.com", state);
      await syncDomain(platform, fake, id);
      expect(await one(a.owner, id)).toMatchObject({ state: "lost", primary: false });
      expect(await hostStore("www.toko-a.com")).toBeNull();
      expect((await primaryStoreLinks(db, "dom-a", { NODE_ENV: "test", STORE_ROOT_DOMAIN: "stores.test" })).storefront).toBe("https://dom-a.stores.test");
      fake.say("www.toko-a.com", { hostnameState: "active", certificateState: "active" });
      await syncDomain(platform, fake, id);
      expect(await one(a.owner, id)).toMatchObject({ state: "active", primary: false });
      await setPrimaryDomain(a.owner, id);
    }
    expect((await actions(a.storeId)).filter((x) => x.startsWith("domain.lost"))).toHaveLength(2);
  });

  it("an unreachable provider changes nothing; a refused host says so", async () => {
    const a = await makeStore("dom-a");
    const id = await served(a.owner, "www.toko-a.com");
    const before = await row(id);
    fake.failure = new DomainProviderError("unavailable", "network");
    await expect(syncDomain(platform, fake, id)).rejects.toThrow("unavailable");
    expect(await row(id)).toEqual({ ...before, syncUntil: expect.any(Date) }); // the lease is over, the attempt is marked
    const waiting = await addDomain(a.owner, "shop.toko-a.com");
    fake.failure = new DomainProviderError("rejected", "http_409:1406");
    await syncDomain(platform, fake, waiting.id);
    expect(await one(a.owner, waiting.id)).toMatchObject({ state: "waiting", reason: "rejected" });
  });

  it("a served domain the provider no longer has and will not take back stops being served", async () => {
    const a = await makeStore("dom-a");
    const id = await served(a.owner, "www.toko-a.com");
    await setPrimaryDomain(a.owner, id);
    fake.hosts.clear();
    vi.spyOn(fake, "create").mockRejectedValue(new DomainProviderError("rejected", "http_400:unrecognised"));
    await syncDomain(platform, fake, id);
    expect(await one(a.owner, id)).toMatchObject({ state: "lost", primary: false, reason: "rejected" });
    expect(await hostStore("www.toko-a.com")).toBeNull();
  });

  it("a served domain the provider says it does not have stops being served also when making it again fails, and comes back later", async () => {
    const a = await makeStore("dom-a");
    const id = await served(a.owner, "www.toko-a.com");
    fake.hosts.clear();
    const failing = vi.spyOn(fake, "create").mockRejectedValue(new DomainProviderError("unavailable", "network"));
    await syncDomain(platform, fake, id);
    expect(await one(a.owner, id)).toMatchObject({ state: "lost" });
    failing.mockRestore();
    await syncDomain(platform, fake, id);
    fake.say("www.toko-a.com", { hostnameState: "active", certificateState: "active", reason: null });
    await syncDomain(platform, fake, id);
    expect(await one(a.owner, id)).toMatchObject({ state: "active" });
  });

  it("one host the provider cannot answer for goes to the back and does not stop the checks of the others", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const [a, b] = [await makeStore("dom-a"), await makeStore("dom-b")];
    const stuck = await served(a.owner, "www.toko-a.com");
    const victim = await served(b.owner, "www.toko-b.com");
    await platform.execute(sql`update store_domain set checked_at = now() - case when id = ${stuck} then interval '70 minutes' else interval '61 minutes' end`);
    fake.say("www.toko-b.com", { hostnameState: "moved" });
    const get = fake.get.bind(fake);
    vi.spyOn(fake, "get").mockImplementation(async (ref) => {
      if (ref.endsWith("www.toko-a.com")) throw new DomainProviderError("unavailable", "unreadable");
      return get(ref);
    });
    await sweepDomains(platform, fake); // stops at the first failure: the provider may be away
    await sweepDomains(platform, fake);
    expect(await one(b.owner, victim)).toMatchObject({ state: "lost" });
    expect(await one(a.owner, stuck)).toMatchObject({ state: "active" });
  });

  it("removal stops serving at once and frees the host only after the provider let it go", async () => {
    const [a, b] = [await makeStore("dom-a"), await makeStore("dom-b")];
    const id = await served(a.owner, "www.toko-a.com");
    await setPrimaryDomain(a.owner, id);
    expect(await hostStore("www.toko-a.com")).toBe("dom-a");
    await removeDomain(a.owner, id);
    expect(await hostStore("www.toko-a.com")).toBeNull();
    expect(await primaryHost(db, "dom-a")).toBeNull();
    expect(await one(a.owner, id)).toMatchObject({ state: "removing", primary: false });
    expect(await code(removeDomain(a.owner, id))).toBe("not_found");
    fake.failure = new DomainProviderError("unavailable", "http_500:unrecognised");
    await expect(syncDomain(platform, fake, id)).rejects.toThrow("unavailable");
    expect(await code(addDomain(b.owner, "www.toko-a.com"))).toBe("domain_taken");
    fake.failure = null;
    await syncDomain(platform, fake, id);
    await syncDomain(platform, fake, id); // repeated: nothing left to do
    expect(fake.hosts.size).toBe(0);
    expect((await sellerDomains(a.owner)).domains).toEqual([]);
  });

  it("a removal asked for while the provider answers wins over the activation", async () => {
    const a = await makeStore("dom-a");
    const { id, host } = await addDomain(a.owner, "www.toko-a.com");
    fake.say(host, { hostnameState: "active", certificateState: "active" });
    vi.spyOn(fake, "find").mockImplementation(async () => {
      await removeDomain(a.owner, id);
      return fake.hosts.get(host)!;
    });
    await syncDomain(platform, fake, id);
    expect(await row(id)).toMatchObject({ status: "pending", syncUntil: null });
    expect((await row(id)).removalRequestedAt).not.toBeNull();
  });

  it("a worker that stalled past its lease neither removes the host its new owner connected nor writes over the finished claim", async () => {
    const [a, b] = [await makeStore("dom-a"), await makeStore("dom-b")];
    const id = await served(a.owner, "www.toko-a.com");
    await removeDomain(a.owner, id);
    vi.spyOn(fake, "find").mockImplementationOnce(async () => {
      await admin.update(storeDomain).set({ syncUntil: sql`now() - interval '1 second'` }).where(eq(storeDomain.id, id));
      await syncDomain(platform, fake, id); // the second worker finishes the removal
      const claim = await addDomain(b.owner, "www.toko-a.com");
      await syncDomain(platform, fake, claim.id);
      return fake.hosts.get("www.toko-a.com")!;
    });
    await expect(syncDomain(platform, fake, id)).rejects.toThrow("lease");
    expect(fake.hosts.has("www.toko-a.com")).toBe(true);
    expect(await row(id)).toMatchObject({ status: "removed", syncUntil: null });
  });

  it("two workers never hold the same conversation", async () => {
    const a = await makeStore("dom-a");
    const { id } = await addDomain(a.owner, "www.toko-a.com");
    const results = await Promise.allSettled([syncDomain(platform, fake, id), syncDomain(platform, fake, id)]);
    expect(fake.calls.filter((c) => c.startsWith("create"))).toHaveLength(1);
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
  });

  it("a host another store was served on needs a fresh record of its new owner", async () => {
    const [a, b] = [await makeStore("dom-a"), await makeStore("dom-b")];
    const id = await served(a.owner, "www.toko-a.com");
    await removeDomain(a.owner, id);
    await syncDomain(platform, fake, id);
    // The old CNAME still points here, so the provider connects it at once: that proves nothing about store B.
    const again = await addDomain(b.owner, "www.toko-a.com");
    fake.say("www.toko-a.com", { hostnameState: "active", certificateState: "active", reason: null });
    await syncDomain(platform, fake, again.id);
    const seen = (await one(b.owner, again.id))!;
    expect(seen).toMatchObject({ state: "waiting", reason: "proof", record: "www", proof: { record: "_bukalaris.www" } });
    expect(await hostStore("www.toko-a.com")).toBeNull();
    fake.txt.set("www.toko-a.com", ["bukalaris-lain"]);
    await syncDomain(platform, fake, again.id);
    expect((await one(b.owner, again.id))!.state).toBe("waiting");
    fake.txt.set("www.toko-a.com", ["v=spf1 -all", seen.proof!.value]);
    await syncDomain(platform, fake, again.id);
    expect(await one(b.owner, again.id)).toMatchObject({ state: "active", proof: null });
    // The same store coming back to its own host needs no extra record.
    const own = await makeStore("dom-c");
    const first = await served(own.owner, "www.toko-c.com");
    await removeDomain(own.owner, first);
    await syncDomain(platform, fake, first);
    expect((await one(own.owner, (await addDomain(own.owner, "www.toko-c.com")).id))!.proof).toBeNull();
  });

  it("a proof record that cannot be read blocks its own claim, never the checks of other stores", async () => {
    const [a, b] = [await makeStore("dom-a"), await makeStore("dom-b")];
    const first = await served(a.owner, "www.toko-a.com");
    await removeDomain(a.owner, first);
    await syncDomain(platform, fake, first);
    const { id } = await addDomain(b.owner, "www.toko-a.com");
    fake.say("www.toko-a.com", { hostnameState: "active", certificateState: "active", reason: null });
    const victim = await served(a.owner, "shop.toko-a.com");
    await platform.execute(sql`update store_domain set checked_at = now() - interval '61 minutes' where id = ${victim}`);
    fake.say("shop.toko-a.com", { hostnameState: "moved" });
    // The claimant runs the name server that answers this question.
    vi.spyOn(Resolver.prototype, "resolveTxt").mockRejectedValue(Object.assign(new Error("queryTxt"), { code: "ESERVFAIL" }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.proofs = (host) => CloudflareDomainProvider.prototype.proofs(host);
    await sweepDomains(platform, fake);
    expect(await one(b.owner, id)).toMatchObject({ state: "waiting", reason: "proof" });
    expect(await one(a.owner, victim)).toMatchObject({ state: "lost" });
  });

  it("a removal also takes away the provider record made while the removal was asked for", async () => {
    const a = await makeStore("dom-a");
    const id = await served(a.owner, "www.toko-a.com");
    fake.hosts.clear(); // the provider lost its record: the next look makes a new one, with a new reference
    const create = fake.create.bind(fake);
    vi.spyOn(fake, "create").mockImplementation(async (host) => {
      await removeDomain(a.owner, id);
      return create(host);
    });
    await syncDomain(platform, fake, id);
    await syncDomain(platform, fake, id);
    expect((await row(id)).status).toBe("removed");
    expect([...fake.hosts.keys()]).toEqual([]);
  });

  it("a platform host written past the service never reaches the provider", async () => {
    vi.stubEnv("PLATFORM_ROOT_DOMAIN", ROOTS.platform);
    vi.stubEnv("STORE_ROOT_DOMAIN", ROOTS.store);
    try {
      const a = await makeStore("dom-a");
      for (const host of ["owner.platform.test", "cname.stores.test"]) {
        const [made] = (await inStore(a.owner, ({ exec }) => exec.execute(sql`insert into store_domain (store_id, host, created_by) values (${a.storeId}, ${host}, 'x') returning id`))) as unknown as { id: string }[];
        await syncDomain(platform, fake, Number(made!.id));
        expect(await one(a.owner, Number(made!.id))).toMatchObject({ state: "waiting", reason: "rejected" });
      }
      expect(fake.calls).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("two stores that add one host at the same moment: one gets it", async () => {
    const [a, b] = [await makeStore("dom-a"), await makeStore("dom-b")];
    for (let i = 0; i < 5; i++) expect((await Promise.all([a, b].map((s) => code(addDomain(s.owner, `r${i}.toko-a.com`))))).sort()).toEqual(["domain_taken", "ok"]);
  });

  it("a claim that waits too long gives the host back to whoever owns it", async () => {
    const [a, b] = [await makeStore("dom-a"), await makeStore("dom-b")];
    const { id } = await addDomain(a.owner, "www.toko-b.com");
    const kept = await served(a.owner, "www.toko-a.com");
    await platform.execute(sql`update store_domain set pending_since = now() - make_interval(days => ${DOMAIN_CLAIM_DAYS}, mins => 1)`);
    await sweepDomains(platform, fake);
    expect((await row(id)).status).toBe("removed");
    expect((await row(kept)).status).toBe("active");
    expect(await code(addDomain(b.owner, "www.toko-b.com"))).toBe("ok");
    expect(await actions(a.storeId)).toContain("domain.expire:www.toko-b.com");
  });

  it("the sweep looks at the oldest first, leaves fresh ones alone and stops while the provider is away", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const a = await makeStore("dom-a");
    const id = await served(a.owner, "www.toko-a.com");
    const waiting = await addDomain(a.owner, "shop.toko-a.com");
    fake.calls.length = 0;
    expect(await sweepDomains(platform, fake)).toBe(1); // only the claim nobody looked at yet
    expect(await sweepDomains(platform, fake)).toBe(0);
    await platform.execute(sql`update store_domain set checked_at = now() - interval '61 minutes' where id = ${id}`);
    await platform.execute(sql`update store_domain set checked_at = now() - interval '6 minutes' where id = ${waiting.id}`);
    fake.calls.length = 0;
    fake.failure = new DomainProviderError("unavailable", "network");
    await sweepDomains(platform, fake);
    expect(fake.calls).toHaveLength(1);
    fake.failure = null;
    expect(await sweepDomains(platform, fake)).toBe(2);
  });
});

describe("the queue, the seller's check and the schedule", () => {
  const local = domainProvider() as FakeDomainProvider;

  it("adding and checking run through the worker, and the seller gets the answer", async () => {
    const a = await makeStore("dom-a");
    const { id } = await addDomain(a.owner, "www.lewat-antrean.com");
    expect((await runOnce(platform, { workerId: "w" })).filter((o) => o.kind === "domain.sync")).toMatchObject([{ status: "done" }]);
    expect((await one(a.owner, id))!.state).toBe("waiting");
    const check = checkDomain(a.owner, id);
    while (!(await platform.select().from(job).where(eq(job.status, "pending"))).some((j) => j.kind === "domain.sync")) await new Promise((r) => setTimeout(r, 20));
    await runOnce(platform, { workerId: "w" });
    expect(await check).toBe(true);
    expect((await one(a.owner, id))!.state).toBe("active");
    await removeDomain(a.owner, id);
    await runOnce(platform, { workerId: "w" });
    expect((await sellerDomains(a.owner)).domains).toEqual([]);
    expect(local.hosts.has("www.lewat-antrean.com")).toBe(false);
    expect(await checkDomain((await makeStore("dom-b")).owner, id, 0).catch((e: DomainError) => e.code)).toBe("not_found");
  });

  it("a check is limited per store and does not wait for a worker that is away", async () => {
    const a = await makeStore("dom-a");
    const { id } = await addDomain(a.owner, "www.toko-a.com");
    for (let i = 0; i < RL_DOMAIN.check.limit; i++) expect(await checkDomain(a.owner, id, 0)).toBe(false);
    expect(await code(checkDomain(a.owner, id, 0))).toBe("rate_limited");
  });

  it("the minute schedule queues the sweep", async () => {
    const { enqueued } = await schedulerTick(platform, { now: new Date(), tickIntervalMs: 30_000 });
    expect(enqueued.map((e) => e.kind)).toContain("domain.sweep");
    expect((await runOnce(platform, { workerId: "w", batch: 100 })).find((o) => o.kind === "domain.sweep")).toMatchObject({ status: "done" });
  });
});

describe("primary choice", () => {
  it("is one served domain of the store or none, and changes in one step", async () => {
    const a = await makeStore("dom-a");
    const [x, y] = [await served(a.owner, "www.toko-a.com"), await served(a.owner, "shop.toko-a.com")];
    const waiting = await addDomain(a.owner, "nanti.toko-a.com");
    await setPrimaryDomain(a.owner, x);
    await setPrimaryDomain(a.owner, y);
    expect((await sellerDomains(a.owner)).domains.filter((d) => d.primary).map((d) => d.host)).toEqual(["shop.toko-a.com"]);
    expect(await code(setPrimaryDomain(a.owner, waiting.id))).toBe("domain_not_active");
    expect(await primaryHost(db, "dom-a")).toBe("shop.toko-a.com"); // a refused choice changes nothing
    await setPrimaryDomain(a.owner, null);
    expect(await primaryHost(db, "dom-a")).toBeNull();
    expect(await code(platform.execute(sql`update store_domain set is_primary = true where id in (${x}, ${y})`))).toBe("23505");
  });
});

it("every link of a store follows its primary domain: feed, buyer mail, the seller's link to the buyer", async () => {
  const a = await makeStore("dom-a");
  await platform.insert(media).values({ storeId: a.storeId, productId: a.productId, position: 0, alt: "", mime: "image/jpeg", width: 800, height: 800, bytes: 1000 });
  await setPrimaryDomain(a.owner, await served(a.owner, "www.toko-a.com"));
  const [i] = (await feedItems(a.sf)).items;
  expect([i!.link, i!.imageLink].map((u) => new URL(u).origin)).toEqual(["https://www.toko-a.com", "https://www.toko-a.com"]);
  const cartId = await setCartLine(a.sf, undefined, { variantId: a.variantId, quantity: 1 }, "add");
  const { orderId } = await placeOrder(db, cartId, buyer({ buyerEmail: "budi@example.com" }));
  expect((await buyerStatusLink(a.owner, orderId))!.url).toMatch(/^https:\/\/www\.toko-a\.com\/o\//);
  await runOnce(platform, { workerId: "w", batch: 100 });
  expect((await platform.select().from(mailOutbox)).find((m) => m.toEmail === "budi@example.com")!.textBody).toContain("https://www.toko-a.com/o/");
});

describe("the resolver and its cache", () => {
  it("answers for a served host of an active store and for nothing else", async () => {
    const a = await makeStore("dom-a");
    const id = await served(a.owner, "www.toko-a.com");
    await setPrimaryDomain(a.owner, id);
    expect([await hostStore("WWW.toko-a.com:443"), await primaryHost(db, "dom-a")]).toEqual(["dom-a", "www.toko-a.com"]);
    expect(await hostStore("lain.toko-a.com")).toBeNull();
    await platform.update(store).set({ status: "suspended" }).where(eq(store.id, a.storeId));
    forgetCustomHosts();
    expect([await hostStore("www.toko-a.com"), await primaryHost(db, "dom-a")]).toEqual([null, null]);
  });

  it("the resolver functions are closed to everyone but their callers", async () => {
    await expect(platform.execute(sql`select resolve_store_by_host('www.toko-a.com')`)).rejects.toMatchObject({ cause: { code: "42501" } });
    const [r] = await admin.execute<{ n: number }>(sql`select count(*)::int as n from pg_proc p, aclexplode(p.proacl) a where p.proname in ('resolve_store_by_host', 'resolve_primary_host') and a.grantee = 0`);
    expect(r!.n).toBe(0);
  });

  it("remembers an answer for a short time, forgets it on a change here, and never remembers a failure", async () => {
    const a = await makeStore("dom-a");
    expect(await hostStore("www.toko-a.com")).toBeNull();
    const id = await served(a.owner, "www.toko-a.com");
    expect(await hostStore("www.toko-a.com")).toBe("dom-a");
    expect(await primaryOf("dom-a")).toBeNull();
    // Changed elsewhere: shows after the lifetime.
    await platform.execute(sql`update store_domain set is_primary = true where id = ${id}`);
    expect(await primaryOf("dom-a")).toBeNull();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + HOST_CACHE_MS + 1);
    expect(await primaryOf("dom-a")).toBe("www.toko-a.com");
    clock.mockRestore();
    await admin.execute(sql`revoke execute on function resolve_store_by_host(text) from bukalaris_app`);
    try {
      forgetCustomHosts();
      await expect(hostStore("www.toko-a.com")).rejects.toThrow();
    } finally {
      await admin.execute(sql`grant execute on function resolve_store_by_host(text) to bukalaris_app`);
    }
    expect(await hostStore("www.toko-a.com")).toBe("dom-a");
  });

  it("stays bounded under made-up hosts", async () => {
    const state = (globalThis as unknown as Record<symbol, Map<string, unknown>>)[Symbol.for("bukalaris.custom-host.cache")]!;
    for (let i = 0; i < HOST_CACHE_MAX; i++) state.set(`host:x${i}.toko.com`, { until: Date.now() + 60_000, value: Promise.resolve(null) });
    await hostStore("www.satu-lagi.com");
    expect(state.size).toBe(HOST_CACHE_MAX);
    expect(state.has("host:x0.toko.com")).toBe(false);
  });
});

it("SA-19 lists every live claim with its state for tenants.manage only", async () => {
  const [a, b] = [await makeStore("dom-a"), await makeStore("dom-b")];
  await served(a.owner, "www.toko-a.com");
  await addDomain(b.owner, "www.toko-b.com");
  const op = await makeOperator(["tenants.manage"]);
  expect(await consoleDomains(op)).toMatchObject({ on: true, total: 2, rows: [{ host: "www.toko-b.com", state: "waiting", storeId: b.storeId }, { host: "www.toko-a.com", state: "active", hostnameState: "active" }] });
  expect((await consoleDomains(op, { q: "toko-a" })).rows.map((r) => r.host)).toEqual(["www.toko-a.com"]);
  expect(JSON.stringify(await consoleDomains(op))).not.toContain("fake-");
  expect(await code(consoleDomains(await makeOperator(["tenants.read"])))).toBe("forbidden");
});
