import { headers } from "next/headers";

/** In production only with DEV_OUTBOX=1 AND a loopback request host (the links carry tokens; wave 2 review). */
export async function outboxOpen(): Promise<boolean> {
  if (process.env.NODE_ENV !== "production") return true;
  let host = "";
  try { host = new URL(`http://${(await headers()).get("host") ?? ""}`).hostname; } catch { /* unparsable host: refused below */ }
  return process.env.DEV_OUTBOX === "1" && (host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" || host === "[::1]");
}
