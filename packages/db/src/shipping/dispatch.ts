import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { sanitizeError } from "../ops/jobs/jobs.ts";
import type { ShippingAccountView } from "./accounts.ts";
import { MengantarError } from "./mengantar/client.ts";

export const SHIPPING_DISPATCH_LEASE_MS = 60_000;
/**
 * A durable per-provider-account lease, not an open database transaction around remote I/O. Master bindings share ONE key. `quietAfter`: after
 * an error it accepts, the account stays closed for one more lease, because the provider may still be working on the request.
 */
export async function withShippingDispatch<T>(db: Db, account: ShippingAccountView, call: () => Promise<T>, quietAfter: (err: unknown) => boolean = () => false): Promise<T> {
  // One provider write at a time per account: the shared master, one Partner account, or (T-105) one store's own account (ADR-0013 decision 29).
  const key = account.kind === "platform_master" ? "platform_master" : `${account.kind === "seller_owned" ? "seller" : "partner"}:${account.id}`;
  const token = randomUUID();
  const won = await db.execute(sql`insert into public.shipping_dispatch_lease (key, token, expires_at) values (${key}, ${token}, now() + ${SHIPPING_DISPATCH_LEASE_MS} * interval '1 millisecond')
    on conflict (key) do update set token = excluded.token, expires_at = excluded.expires_at where public.shipping_dispatch_lease.expires_at <= now() returning key`);
  if (!won.length) throw new MengantarError("http", "Bukalaris Kirim: booking lain sedang berjalan", 409);
  let quietMs = 0;
  try { return await call(); }
  catch (err) { if (quietAfter(err)) quietMs = SHIPPING_DISPATCH_LEASE_MS; throw err; }
  finally {
    // The provider's answer outranks the lease: when this write fails, the answer still reaches the caller and the lease ends by its own time.
    await db.execute(sql`update public.shipping_dispatch_lease set expires_at = now() + ${quietMs} * interval '1 millisecond' where key = ${key} and token = ${token}`).catch((err: unknown) => {
      console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "shipping_dispatch_release_failed", error: sanitizeError(err) }));
    });
  }
}
