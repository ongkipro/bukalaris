import { z } from "zod";
import { CloudflareMailTransport } from "./mail-cloudflare.ts";
import { hostRootsFromEnv, surfaceOriginsFromEnv } from "./host.ts";

const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/** The provider implementation owns SMTP/HTTP details; no credentials or raw provider responses cross this boundary. */
export type MailDeliveryResult = { status: "accepted" | "bounced" | "failed"; messageId: string };
export type MailEnvelope = { idempotencyKey: string; from: string; to: string; subject: string; text: string; html?: string };
export interface MailTransport {
  readonly provider: string;
  /** Must honour signal. A send whose outcome is not known must throw, never be repeated blindly or reported failed. */
  send(envelope: MailEnvelope, options: { signal: AbortSignal }): Promise<MailDeliveryResult>;
}

type Environment = Record<string, string | undefined>;
export type MailConfiguration = { mode: "local" } | { mode: "provider"; provider: string; from: string; timeoutMs: number };
const providerName = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
export const MAIL_TRANSPORT_TIMEOUT_MS_DEFAULT = 30_000;

/**
 * The explicit local production-build harness: `PLATFORM_ORIGIN` or `BETTER_AUTH_URL` is set, every surface origin is a loopback host and
 * both host roots are loopback (`*.localhost` is loopback by RFC 6761). Unset origins and roots default to localhost, so defaults alone never
 * qualify, and neither does a server that routes a public root (T-131 review).
 */
export function loopbackHarness(env: Environment = process.env): boolean {
  if (!env.PLATFORM_ORIGIN && !env.BETTER_AUTH_URL) return false;
  const loopback = (host: string) => LOOPBACK_HOSTS.includes(host) || host.endsWith(".localhost");
  const roots = hostRootsFromEnv(env as NodeJS.ProcessEnv);
  return loopback(roots.platform) && loopback(roots.store) && Object.values(surfaceOriginsFromEnv(env as NodeJS.ProcessEnv)).every((origin) => {
    try { return loopback(new URL(origin).hostname); } catch { return false; }
  });
}

export function requireMailConfiguration(env: Environment = process.env): MailConfiguration {
  const mode = env.MAIL_MODE ?? (env.NODE_ENV === "production" ? "provider" : "local");
  if (mode === "local") {
    // Explicit local production-build harness only. DEV_OUTBOX alone must never change delivery mode.
    if (env.NODE_ENV === "production") {
      // Every surface origin must be loopback: since T-70 BETTER_AUTH_URL is only a fallback and the real origins are the *_ORIGIN variables.
      if (env.MAIL_MODE !== "local" || !loopbackHarness(env)) throw new Error("local mail is forbidden outside the explicit loopback harness");
    }
    return { mode };
  }
  if (mode !== "provider") throw new Error("MAIL_MODE must be local or provider");
  const provider = providerName.safeParse(env.MAIL_PROVIDER);
  const from = z.email().safeParse(env.MAIL_FROM);
  const timeoutMs = Number(env.MAIL_TRANSPORT_TIMEOUT_MS ?? MAIL_TRANSPORT_TIMEOUT_MS_DEFAULT);
  if (!provider.success || !from.success) throw new Error("MAIL_PROVIDER and MAIL_FROM are required for provider delivery (Q-16)");
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAIL_TRANSPORT_TIMEOUT_MS_DEFAULT) throw new Error("MAIL_TRANSPORT_TIMEOUT_MS must be 1..30000 (below the job lease)");
  return { mode, provider: provider.data, from: from.data, timeoutMs };
}

export function requireLocalMailMode(env: Environment = process.env): void {
  if (requireMailConfiguration(env).mode !== "local") throw new Error("dev outbox is unavailable in provider mode");
}

let installed: MailTransport | null = null;
/** Test seam, and the hook for another provider. No provider is selected implicitly (Q-16): `MAIL_PROVIDER` names it. */
export function setMailTransport(transport: MailTransport | null): void { installed = transport; }
/** Throws when the built-in transport `MAIL_PROVIDER` names cannot be made from `env`; installs nothing. */
export function builtInMailTransport(config: MailConfiguration, env: Environment = process.env): MailTransport | null {
  return config.mode === "provider" && config.provider === "cloudflare" ? new CloudflareMailTransport(env.CLOUDFLARE_EMAIL_ACCOUNT_ID ?? "", env.CLOUDFLARE_EMAIL_API_TOKEN ?? "") : null;
}
export function configuredMailTransport(config: MailConfiguration): MailTransport | null {
  if (config.mode === "local") return null;
  installed ??= builtInMailTransport(config);
  if (!installed || installed.provider !== config.provider) throw new Error("configured mail provider has no installed transport (Q-16); refusing to start");
  return installed;
}

/** Deterministic fake at the provider boundary; never installed automatically, including in production. */
export class FakeMailTransport implements MailTransport {
  readonly provider = "fake";
  readonly sent: MailEnvelope[] = [];
  private readonly result: MailDeliveryResult["status"];
  constructor(result: MailDeliveryResult["status"] = "accepted") { this.result = result; }
  async send(envelope: MailEnvelope, { signal }: { signal: AbortSignal }): Promise<MailDeliveryResult> {
    signal.throwIfAborted();
    this.sent.push({ ...envelope });
    return { status: this.result, messageId: `fake-${envelope.idempotencyKey}` };
  }
}
