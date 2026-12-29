import "server-only";
import { type Area, searchDestinationAreas, type StorefrontScope } from "@bukalaris/db";

const TTL_MS = 10 * 60_000;
const MAX_KEYWORDS = 500;
// lazy: per process, and a store that changes its courier account keeps the answers of the old one for ten minutes; move it to a table with the account in the key when either counts.
const known = new Map<string, { until: number; areas: Area[] }>();

/**
 * Destination areas for a keyword. Every step of the address (typing, kecamatan, kelurahan, a refused order) loads the page with the same keyword, so the
 * courier account is asked once and the answer kept for this store. A refusal is never kept: the next try asks again. It lives here and not in the
 * service, which also records the province of every area it finds and counts each search against its limits.
 */
export async function findAreas(scope: StorefrontScope, q: string, ctx: { clientIp?: string | undefined }): Promise<Area[]> {
  const key = `${scope.storeId}:${q.replace(/[,\s]+/g, " ").trim().toLowerCase()}`;
  const hit = known.get(key);
  if (hit && hit.until > Date.now()) return hit.areas;
  const areas = await searchDestinationAreas(q, undefined, scope, ctx);
  if (known.size >= MAX_KEYWORDS) known.clear();
  known.set(key, { until: Date.now() + TTL_MS, areas });
  return areas;
}
