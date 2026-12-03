import type { Instrumentation } from "next";

/**
 * Process boot guards:
 * - SEC-22: a production server without its own order-link secret refuses to serve.
 * - SEC-25 (T-76): prove once at boot that DATABASE_URL (bukalaris_app, NOBYPASSRLS) and
 *   PLATFORM_DATABASE_URL (bukalaris_platform, non-superuser) connect as their expected roles.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NODE_ENV === "production" && !process.env.ORDER_LINK_SECRET) {
    throw new Error("ORDER_LINK_SECRET is not set");
  }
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
