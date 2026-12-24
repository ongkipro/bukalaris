import { accessSync, constants } from "node:fs";
import { isAbsolute } from "node:path";
import { paymentGateway } from "../payments/gateway.ts";
import { clientIpHeader } from "./client-ip.ts";
import { customDomainMode, domainProvider } from "./domain-provider.ts";
import { hostRootsFromEnv, hstsPolicyFromEnv } from "./host.ts";
import { builtInMailTransport, configuredMailTransport, loopbackHarness, requireMailConfiguration } from "./mail-transport.ts";
import type { SecretRole } from "./boot-secrets.ts";
import { providerOrigin } from "../payments/provider-accounts.ts";
import { supportContact } from "./support.ts";

// T-160 (D-78): the settings a deployment can get wrong without any error of its own: links to localhost in e-mails, a surface on the
// wrong host, per-IP limits that count the proxy, an upload folder the process cannot write. Checked with the secrets (boot-secrets.ts)
// when a production process starts, and by hand with `node src/check-config.ts`. Problems name variables, never values.

/** One label of the platform root per surface; `""` is the root itself. The buyer portal and the update log are not live yet, so theirs are checked only when set. */
const ORIGINS = { PLATFORM_ORIGIN: "", OWNER_ORIGIN: "owner", APP_ORIGIN: "app", CHECKOUT_ORIGIN: "checkout", AFFILIATE_ORIGIN: "affiliate", BUYER_ORIGIN: "buyer", LOGS_ORIGIN: "logs" } as const;
const OPTIONAL_ORIGINS: readonly string[] = ["BUYER_ORIGIN", "LOGS_ORIGIN"];
const DATABASES: Record<SecretRole, readonly string[]> = { web: ["DATABASE_URL", "PLATFORM_DATABASE_URL"], worker: ["PLATFORM_DATABASE_URL"] };
const DOMAIN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function productionConfigProblems(role: SecretRole, env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.NODE_ENV !== "production" || loopbackHarness(env)) return [];
  const problems: string[] = [];
  const attempt = (check: () => unknown) => {
    try {
      check();
    } catch (err) {
      problems.push((err as Error).message);
    }
  };
  for (const name of DATABASES[role]) if (!env[name]) problems.push(`${name} is not set`);
  attempt(() => paymentGateway(env));

  const roots = hostRootsFromEnv(env);
  if (!env.STORE_ROOT_DOMAIN) problems.push("STORE_ROOT_DOMAIN is not set");
  else if (!DOMAIN.test(roots.store) || roots.store.endsWith(".localhost")) problems.push("STORE_ROOT_DOMAIN is not a public domain name");
  if (env.PLATFORM_ROOT_DOMAIN && (!DOMAIN.test(roots.platform) || roots.platform.endsWith(".localhost"))) problems.push("PLATFORM_ROOT_DOMAIN is not a public domain name");
  // A root under the other one would shadow a platform host or a store.
  if (roots.platform.endsWith(`.${roots.store}`) || roots.store.endsWith(`.${roots.platform}`)) problems.push("PLATFORM_ROOT_DOMAIN and STORE_ROOT_DOMAIN must not be under one another");
  for (const [name, label] of Object.entries(ORIGINS)) {
    if (!env[name]) {
      if (!OPTIONAL_ORIGINS.includes(name)) problems.push(`${name} is not set`);
    } else if (env[name] !== `https://${label && `${label}.`}${roots.platform}`) problems.push(`${name} must be https://${label && `${label}.`}<platform root>, without a path or a trailing slash`);
  }

  // T-15: only the worker asks the provider, so only it needs the zone and the token; a half set worker does not start.
  attempt(() => (role === "worker" ? domainProvider(env) : customDomainMode(env)));
  if (env.CUSTOM_DOMAIN_CNAME_TARGET && !DOMAIN.test(env.CUSTOM_DOMAIN_CNAME_TARGET)) problems.push("CUSTOM_DOMAIN_CNAME_TARGET is not a domain name");

  attempt(() => {
    const mail = requireMailConfiguration(env);
    if (role === "worker") builtInMailTransport(mail, env) ?? configuredMailTransport(mail); // only the worker sends, so only it needs the provider's key
  });
  // Unset is a decision (the provider stays off); a value that is not a plain https origin would fail only at a seller's first use.
  for (const provider of ["mengantar", "autolaris"] as const)
    for (const environment of ["sandbox", "production"] as const)
      attempt(() => {
        try {
          providerOrigin(provider, environment, env);
        } catch {
          throw new Error(`${provider.toUpperCase()}_${environment.toUpperCase()}_ORIGIN must be an https origin without a path`);
        }
      });
  if (role === "web") {
    attempt(() => hstsPolicyFromEnv(env)); // T-94
    attempt(() => supportContact(env));
    // The seller's recovery link of an abandoned checkout is signed with it; its format is checked with the secrets.
    if (!env.KEYRING_CHECKOUT_RESUME) problems.push("KEYRING_CHECKOUT_RESUME is not set");
    if (!env.CLIENT_IP_HEADER) problems.push("CLIENT_IP_HEADER is not set");
    attempt(() => clientIpHeader(env));
    for (const name of ["MEDIA_DIR", "PRIVATE_MEDIA_DIR"]) {
      const dir = env[name];
      if (!dir || !isAbsolute(dir)) problems.push(`${name} must be an absolute path`);
      else
        try {
          accessSync(/*turbopackIgnore: true*/ dir, constants.W_OK);
        } catch {
          problems.push(`${name} is not a folder this process can write to`);
        }
    }
  }
  return problems;
}

/** What a production process starts without, but a seller would miss. Reported, never refused. */
export function productionConfigNotes(role: SecretRole, env: NodeJS.ProcessEnv = process.env): string[] {
  if (role !== "web" || env.NODE_ENV !== "production" || loopbackHarness(env)) return [];
  return env.SUPPORT_WHATSAPP || env.SUPPORT_EMAIL ? [] : ["SUPPORT_WHATSAPP and SUPPORT_EMAIL are not set: sellers see no way to contact the platform"];
}

/** Throws one error naming every problem; does nothing outside production and in the loopback harness. */
export function assertProductionConfig(role: SecretRole): void {
  const problems = productionConfigProblems(role);
  if (problems.length) throw new Error(`CONFIG: ${problems.join("; ")}`);
  for (const note of productionConfigNotes(role)) console.warn(`CONFIG: ${note}`);
}
