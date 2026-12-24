import type { Instrumentation } from "next";

/**
 * Process boot guards:
 * - SEC-22 (T-131, D-61): a production server whose secrets are missing, short, malformed, reused or placeholders refuses to serve.
 * - T-160 (D-78): so does one whose public hosts, mail, client-IP header or upload folders are missing or wrong.
 * - D-53: a server without a notice key base (`BETTER_AUTH_SECRET`, at least 32 characters) refuses to serve.
 * - SEC-25 (T-76): prove once at boot that DATABASE_URL (bukalaris_app, NOBYPASSRLS) and
 *   PLATFORM_DATABASE_URL (bukalaris_platform, non-superuser) connect as their expected roles.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertProductionConfig, assertProductionSecrets, paymentGateway } = await import("@bukalaris/db");
  paymentGateway();
  assertProductionSecrets("web");
  assertProductionConfig("web");
  // D-53: every ?error= notice is sealed and opened with a key derived from BETTER_AUTH_SECRET; without one (missing or short) every
  // such page would be a 500, so refuse to serve at boot instead. Dynamic import: node:crypto stays out of the edge bundle.
  const { noticeKey } = await import("./lib/notice-token.mts");
  noticeKey(process.env);
  const { proveBootDatabaseIdentity } = await import("./lib/boot-proof");
  await proveBootDatabaseIdentity();
}

/**
 * Server error boundary (OBS-5): every uncaught error in rendering, route
 * handlers, server actions or the proxy becomes one sanitized event on stdout
 * and in the Log System sink (see reportRequestError in lib/log.ts). The
 * reporter needs Node (stdout, Postgres), so the edge compile of this file
 * stays empty.
 */
export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportRequestError } = await import("./lib/log");
  await reportRequestError(...args);
};
