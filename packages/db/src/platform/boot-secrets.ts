import { buyerFingerprintKeyring } from "../buyer/fingerprint.ts";
import { paymentGateway, type PaymentGateway } from "../payments/gateway.ts";
import { resumeKeyring } from "../seller/commerce/abandoned.ts";
import { credentialKeyring } from "../shipping/credentials.ts";
import { tokenKey } from "../storefront/signals.ts";
import { fingerprintKey, taxKeyring } from "../tax/seal.ts";
import { loopbackHarness } from "./mail-transport.ts";

// SEC-22 (T-131, D-61): the secrets listed here are checked once when a production process starts. A missing, short, malformed,
// reused or placeholder secret makes the worker exit before it claims a job, and the web server answer every request, its health
// check included, with 500 (Next keeps the failed `register()`), instead of one feature failing at its first use.
// The error names variables and fixed check codes, never a value.

export type SecretRole = "web" | "worker";

/** Secrets used as text (auth secrets, HMAC keys): at least 32 characters. */
const TEXT = ["BETTER_AUTH_SECRET", "AUTH_SECRET_OWNER", "AUTH_SECRET_SELLER", "AUTH_SECRET_AFFILIATE", "AUTH_SECRET_BUYER", "ORDER_LINK_SECRET", "AUTOLARIS_CALLBACK_SECRET", "ACCOUNT_SEARCH_FINGERPRINT_KEY"];
/** Key rings `<id>:<base64 of 32 bytes>[,...]`; `IDENTITY_FINGERPRINT_KEY` is a single such entry. */
const RINGS = ["KEYRING_BUYER_FINGERPRINT", "KEYRING_SHIPPING_CREDENTIALS", "KEYRING_PAYMENT_CREDENTIALS", "KEYRING_CHECKOUT_RESUME", "KEYRING_TAX_IDENTITY", "IDENTITY_FINGERPRINT_KEY", "KEYRING_INTEGRATION_TOKENS"];
/** A 32-byte key in hex or base64. */
const KEYS = ["INTEGRATION_TOKEN_KEY"];

/** What each process cannot serve its core paths without. Gateway secrets join only when `PAYMENT_GATEWAY=autolaris` (D-79); every other secret is checked only when set. */
export const REQUIRED_SECRETS: Record<SecretRole, readonly string[]> = {
  web: ["BETTER_AUTH_SECRET", "ORDER_LINK_SECRET", "ACCOUNT_SEARCH_FINGERPRINT_KEY", "KEYRING_BUYER_FINGERPRINT", "KEYRING_SHIPPING_CREDENTIALS", "KEYRING_INTEGRATION_TOKENS"],
  worker: ["ORDER_LINK_SECRET", "KEYRING_SHIPPING_CREDENTIALS", "KEYRING_INTEGRATION_TOKENS"],
};
/** Required in addition to `REQUIRED_SECRETS` only when `PAYMENT_GATEWAY=autolaris` (T-161, D-79). */
export const GATEWAY_SECRETS: readonly string[] = ["AUTOLARIS_CALLBACK_SECRET", "KEYRING_PAYMENT_CREDENTIALS"];
export function requiredSecrets(role: SecretRole, env: NodeJS.ProcessEnv = process.env): readonly string[] {
  return paymentGateway(env) === "autolaris" ? [...REQUIRED_SECRETS[role], ...GATEWAY_SECRETS] : REQUIRED_SECRETS[role];
}

/** Words the committed development, test and CI values carry. Outside the loopback harness such a value never serves. */
const PLACEHOLDER = /placeholder|not-a-(?:real-)?secret|change-?me|example|(?:dev|test|e2e|ci|verify)-only/i;
/** Variables that may hold the same key on purpose: a ring that carries the single key it replaces (T-133, D-63, DEPLOY-COOLIFY). */
const PURPOSE: Record<string, string> = { KEYRING_INTEGRATION_TOKENS: "INTEGRATION_TOKEN_KEY" };
const purposeOf = (name: string) => PURPOSE[name] ?? name;
/** The fixed codes the validators throw. Anything else is reported as `invalid`, so no message text can reach the error. */
const CODES = new Set([
  "no_token_key", "bad_token_key", "buyer_key_unavailable", "buyer_key_purpose_reused", "shipping_key_unavailable", "shipping_key_purpose_reused",
  "payment_key_unavailable", "payment_key_purpose_reused", "resume_key_unavailable", "tax_key_unavailable", "tax_key_purpose_reused",
  "integration_key_unavailable", "integration_key_purpose_reused",
]);
/** A validator's code (`bad_token_key`, `tax_key_unavailable`) when it is a known one, else `invalid`; never its message text. */
export function validatorCode(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code ?? (err as Error | null)?.message;
  return typeof code === "string" && CODES.has(code) ? code : "invalid";
}

/** The validators the features themselves use: format, ring ids, and their own purpose-reuse rules. */
const VALIDATE: Record<string, (env: NodeJS.ProcessEnv) => unknown> = {
  INTEGRATION_TOKEN_KEY: (env) => tokenKey(env.INTEGRATION_TOKEN_KEY),
  KEYRING_BUYER_FINGERPRINT: () => buyerFingerprintKeyring(),
  KEYRING_SHIPPING_CREDENTIALS: (env) => credentialKeyring("shipping_credentials", env),
  KEYRING_PAYMENT_CREDENTIALS: (env) => credentialKeyring("payment_credentials", env),
  KEYRING_INTEGRATION_TOKENS: (env) => credentialKeyring("integration_tokens", env),
  KEYRING_CHECKOUT_RESUME: (env) => resumeKeyring(env),
  KEYRING_TAX_IDENTITY: () => taxKeyring(),
  IDENTITY_FINGERPRINT_KEY: () => fingerprintKey(),
};

/** The keys a value can stand for, as hex: its text, and the 32 bytes it decodes to as hex or base64 (as `tokenKey` reads it); surrounding whitespace ignored. */
function keysOf(raw: string): string[] {
  const value = raw.trim();
  const out = [Buffer.from(value, "utf8").toString("hex")];
  const decoded = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64");
  if (decoded.length === 32) out.push(decoded.toString("hex"));
  return out;
}
/** The secret material of a variable: ring entries without their ids, every other value whole. */
const materialOf = (name: string, value: string): string[] =>
  RINGS.includes(name) ? value.split(",").map((entry) => entry.slice(entry.indexOf(":") + 1)) : [value];

/** Throws one error naming every problem when `NODE_ENV` is production; does nothing otherwise. Reads `process.env`. */
export function assertProductionSecrets(role: SecretRole): void {
  const env = process.env;
  if (env.NODE_ENV !== "production") return;
  const problems: string[] = [];
  let gateway: PaymentGateway = "none";
  try {
    gateway = paymentGateway(env);
  } catch (err) {
    problems.push((err as Error).message);
  }
  const required = gateway === "autolaris" ? [...REQUIRED_SECRETS[role], ...GATEWAY_SECRETS] : REQUIRED_SECRETS[role];
  for (const name of required) if (!env[name]) problems.push(`${name} is not set`);
  for (const name of TEXT) if (env[name] && env[name].length < 32) problems.push(`${name} is shorter than 32 characters`);
  for (const [name, validate] of Object.entries(VALIDATE)) {
    if (!env[name]) continue;
    try {
      validate(env);
    } catch (err) {
      problems.push(`${name} is not usable (${validatorCode(err)})`);
    }
  }
  // One secret, one purpose: no two variables may hold the same key, whichever encoding each is written in.
  const owner = new Map<string, string>();
  const reused = new Set<string>();
  const loopback = loopbackHarness(env);
  for (const name of [...TEXT, ...RINGS, ...KEYS]) {
    const value = env[name];
    if (!value) continue;
    for (const material of materialOf(name, value)) {
      const keys = keysOf(material);
      for (const key of keys) {
        const first = owner.get(key);
        if (first && purposeOf(first) !== purposeOf(name)) reused.add(`${first} and ${name} hold the same secret`);
        else owner.set(key, name);
      }
      if (!loopback && keys.some((key) => PLACEHOLDER.test(Buffer.from(key, "hex").toString("latin1")))) problems.push(`${name} is a placeholder value`);
    }
  }
  problems.push(...reused);
  if (problems.length) throw new Error(`SEC-22: ${[...new Set(problems)].join("; ")}`);
}
