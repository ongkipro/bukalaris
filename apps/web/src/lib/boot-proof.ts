import "server-only";
import { findDatabaseIdentityError, verifyWebDatabaseIdentities } from "@bukalaris/db";

const BOOT_PROOF_TIMEOUT_MS = 5_000;

/**
 * Node-only boot database identity proof (SEC-25, T-76). Kept in a separate module imported
 * dynamically by instrumentation.ts so the Edge Runtime bundle never sees Node APIs (`process.exit`).
 */
export async function proveBootDatabaseIdentity(): Promise<void> {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (!process.env.DATABASE_URL && !process.env.PLATFORM_DATABASE_URL) return;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("db identity proof timeout")), BOOT_PROOF_TIMEOUT_MS);
      timer.unref();
    });
    await Promise.race([verifyWebDatabaseIdentities(), timeout]);
  } catch (err) {
    const idErr = findDatabaseIdentityError(err);
    if (idErr) {
      console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "db_identity_failed", envVar: idErr.envVar, error: idErr.message }));
      // Next.js standalone catches throws from register() and keeps listening; exit explicitly so a misconfigured role cannot serve.
      process.exit(1);
    }
    // Transient startup error (e.g. DB unreachable or still booting): leave identity unverified so
    // /api/ready stays 503 until the proof passes while /api/health continues to report liveness.
  } finally {
    if (timer) clearTimeout(timer);
  }
}
