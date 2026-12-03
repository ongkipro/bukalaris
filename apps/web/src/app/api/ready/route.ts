import { db, findDatabaseIdentityError, isWebDatabaseIdentityVerified, verifyWebDatabaseIdentities } from "@bukalaris/db";

export const dynamic = "force-dynamic";
const TIMEOUT_MS = 2000;

/**
 * Readiness (SEC-25, T-76): stays 503 until both web pools have passed the runtime role identity
 * proof AND a bounded round trip succeeds. No error details leave the HTTP response.
 */
export async function GET() {
  const headers = { "cache-control": "no-store" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
      timer.unref();
    });
    await Promise.race([
      (async () => {
        await verifyWebDatabaseIdentities();
        await db().execute("select 1");
      })(),
      timeout,
    ]);
    if (!isWebDatabaseIdentityVerified()) return Response.json({ ok: false }, { status: 503, headers });
    return Response.json({ ok: true }, { headers });
  } catch (err) {
    const idErr = findDatabaseIdentityError(err);
    if (idErr) {
      console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "db_identity_failed", envVar: idErr.envVar, error: idErr.message }));
    }
    return Response.json({ ok: false }, { status: 503, headers });
  } finally {
    if (timer) clearTimeout(timer);
  }
}
