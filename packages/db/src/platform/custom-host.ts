import { sql } from "drizzle-orm";
import { db, type Executor } from "../client.ts";
import { customHostCandidate } from "./domain-name.ts";
import { storeLinks } from "./host.ts";

// T-15 (DOM-2 "Host binding resolver"): what the proxy asks the database about a host outside both roots. Two definer functions answer with a slug or a
// host and nothing else (migration section T-15), on the app pool. This module is all of the package that the proxy loads besides `host.ts`.

/**
 * How long an answer is reused, found or not. A change made in this process shows at once (`forgetCustomHosts`); one made elsewhere (the worker, another
 * web process, a suspended store) shows within this time.
 * lazy: a short life instead of a shared routing version; add the version if the lookups ever weigh on the database.
 */
export const HOST_CACHE_MS = 5_000;
/** An attacker can send any Host header: beyond this many the oldest answers go, so memory stays bounded. */
export const HOST_CACHE_MAX = 2_000;

type Cache = Map<string, { until: number; value: Promise<string | null> }>;
const STATE = Symbol.for("bukalaris.custom-host.cache");
// One cache for the proxy and the pages, which Next bundles apart (as the pools in client.ts).
const cache: Cache = ((globalThis as Record<symbol, Cache | undefined>)[STATE] ??= new Map());

export const forgetCustomHosts = (): void => cache.clear();

function cached(key: string, load: () => Promise<string | null>): Promise<string | null> {
  const known = cache.get(key);
  if (known && known.until > Date.now()) return known.value;
  cache.delete(key);
  if (cache.size >= HOST_CACHE_MAX) cache.delete(cache.keys().next().value!);
  const entry = { until: Date.now() + HOST_CACHE_MS, value: load() };
  cache.set(key, entry);
  // A failed lookup is not an answer: it is never remembered as "no such host".
  entry.value.catch(() => { if (cache.get(key) === entry) cache.delete(key); });
  return entry.value;
}

const one = async (exec: Executor, query: ReturnType<typeof sql>): Promise<string | null> => {
  const [row] = (await exec.execute(query)) as unknown as Record<string, unknown>[];
  const value = row && Object.values(row)[0];
  return typeof value === "string" ? value : null;
};
/** The served primary host of an active store, or null. Works on the app pool and on the worker's. */
export const primaryHost = (exec: Executor, slug: string) => one(exec, sql`select resolve_primary_host(${slug})`);

/** The slug of the active store this host serves, or null. Throws when the database cannot answer. */
export async function customHostStore(host: string | null, pool: () => Executor = db): Promise<string | null> {
  const name = customHostCandidate(host);
  return name && cached(`host:${name}`, () => one(pool(), sql`select resolve_store_by_host(${name})`));
}
/** `primaryHost` for the proxy, remembered like the host itself. */
export const cachedPrimaryHost = (slug: string, pool: () => Executor = db) => cached(`slug:${slug}`, () => primaryHost(pool(), slug));

/** The links of a store at its primary address: the one way to make a store link outside `host.ts` (T-103). */
export async function primaryStoreLinks(exec: Executor, slug: string, env: NodeJS.ProcessEnv = process.env) {
  const host = await primaryHost(exec, slug);
  return storeLinks(slug, { env, primaryDomain: () => host });
}
