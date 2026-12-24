import { HOST_STORE_HEADER } from "@/lib/host-header";
import { clientIp } from "@/lib/storefront";
import { db, DomainError, enforceLimits, isBot, recordTraffic, storefrontScope, trafficDevice } from "@bukalaris/db";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";

// HTTP-40, the store's own visit counters (T-180, D-96): the browser reports one step of its visit, the server adds one to a daily total. Nothing about the
// visitor is stored: the address only feeds the shared limit and the browser string only gives the device class. Traffic that is not counted (a robot, another
// site, an unknown store, over the limit) gets the same quiet 204 as traffic that is; only a malformed body is a 400.

const MAX_BODY = 512;
const LIMIT = { limit: 600, windowSec: 600 };
const slug = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const quiet = () => new NextResponse(null, { status: 204 });
const bad = () => NextResponse.json({ error: "bad_request" }, { status: 400 });

export async function POST(req: NextRequest) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return bad();
  const text = await req.text();
  if (text.length > MAX_BODY) return bad();
  let body: Record<string, unknown> | null;
  try {
    body = JSON.parse(text);
  } catch {
    return bad();
  }
  if (!body || typeof body.store !== "string" || !slug.test(body.store)) return bad();
  const { store, ...step } = body;
  const userAgent = req.headers.get("user-agent");
  const site = req.headers.get("sec-fetch-site");
  const host = req.headers.get(HOST_STORE_HEADER);
  if (isBot(userAgent) || (site && site !== "same-origin") || (host && host !== store)) return quiet();
  try {
    const ip = await clientIp();
    await enforceLimits(db(), ip ? [{ key: `visit:ip:${ip}`, rule: LIMIT }] : [], "open");
    const scope = await storefrontScope(db(), store);
    if (scope) await recordTraffic(scope, { ...step, device: trafficDevice(userAgent!) });
  } catch (err) {
    if (err instanceof ZodError) return bad();
    if (!(err instanceof DomainError)) throw err;
  }
  return quiet();
}
