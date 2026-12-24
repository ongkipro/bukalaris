import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { queryFingerprint } from "../src/ops/accounts-governance.ts";
import { assertProductionSecrets, GATEWAY_SECRETS, REQUIRED_SECRETS, requiredSecrets, type SecretRole, validatorCode } from "../src/platform/boot-secrets.ts";

/** Pinned here, not read from the code, so dropping a required secret from the guard fails this test. */
const REQUIRED = {
  web: ["BETTER_AUTH_SECRET", "ORDER_LINK_SECRET", "ACCOUNT_SEARCH_FINGERPRINT_KEY", "KEYRING_BUYER_FINGERPRINT", "KEYRING_SHIPPING_CREDENTIALS", "KEYRING_INTEGRATION_TOKENS"],
  worker: ["ORDER_LINK_SECRET", "KEYRING_SHIPPING_CREDENTIALS", "KEYRING_INTEGRATION_TOKENS"],
};
const GATEWAY = ["AUTOLARIS_CALLBACK_SECRET", "KEYRING_PAYMENT_CREDENTIALS"];

// T-131 (SEC-22, D-61): the production boot guard of the web server and the worker.
const SECRETS = [
  "BETTER_AUTH_SECRET", "AUTH_SECRET_OWNER", "AUTH_SECRET_SELLER", "AUTH_SECRET_AFFILIATE", "AUTH_SECRET_BUYER", "ORDER_LINK_SECRET",
  "AUTOLARIS_CALLBACK_SECRET", "ACCOUNT_SEARCH_FINGERPRINT_KEY", "KEYRING_BUYER_FINGERPRINT", "KEYRING_SHIPPING_CREDENTIALS",
  "KEYRING_PAYMENT_CREDENTIALS", "KEYRING_CHECKOUT_RESUME", "KEYRING_TAX_IDENTITY", "IDENTITY_FINGERPRINT_KEY", "KEYRING_INTEGRATION_TOKENS",
  "INTEGRATION_TOKEN_KEY",
];
const ORIGINS = ["PLATFORM_ORIGIN", "OWNER_ORIGIN", "APP_ORIGIN", "CHECKOUT_ORIGIN", "AFFILIATE_ORIGIN", "BUYER_ORIGIN", "LOGS_ORIGIN"];
const text = () => randomBytes(36).toString("base64url");
const keyBytes = () => randomBytes(32);
const ring = (key = keyBytes(), id = "k1") => `${id}:${key.toString("base64")}`;
const complete = (): Record<string, string> => ({
  BETTER_AUTH_SECRET: text(), ORDER_LINK_SECRET: text(), AUTOLARIS_CALLBACK_SECRET: text(), ACCOUNT_SEARCH_FINGERPRINT_KEY: text(),
  KEYRING_BUYER_FINGERPRINT: ring(), KEYRING_SHIPPING_CREDENTIALS: ring(), KEYRING_PAYMENT_CREDENTIALS: ring(), KEYRING_INTEGRATION_TOKENS: ring(),
});
const CONTEXT = ["NODE_ENV", "BETTER_AUTH_URL", "PLATFORM_ROOT_DOMAIN", "STORE_ROOT_DOMAIN", "PAYMENT_GATEWAY", ...ORIGINS];
/** Production behind a public origin with default roots, the given secrets and nothing else; `env` overrides that context. */
function stub(vars: Record<string, string>, env: Record<string, string | undefined> = {}) {
  const context: Record<string, string | undefined> = { NODE_ENV: "production", BETTER_AUTH_URL: "https://app.bukalaris.test", ...env };
  for (const name of CONTEXT) vi.stubEnv(name, context[name]);
  for (const name of SECRETS) vi.stubEnv(name, vars[name]);
}
const problems = (role: SecretRole) => {
  try {
    assertProductionSecrets(role);
    return "";
  } catch (err) {
    return (err as Error).message;
  }
};
afterEach(() => vi.unstubAllEnvs());

describe("SEC-22 production boot guard (T-131)", () => {
  it("checks nothing outside production", () => {
    stub({}, { NODE_ENV: "development" });
    expect(problems("web")).toBe("");
  });

  it("passes a complete set of distinct secrets, for the web server and the worker", () => {
    stub(complete());
    expect(problems("web")).toBe("");
    expect(problems("worker")).toBe("");
  });

  it("names every required secret that is missing, and only those of the process", () => {
    expect(REQUIRED_SECRETS).toEqual(REQUIRED);
    expect(GATEWAY_SECRETS).toEqual(GATEWAY);
    expect(requiredSecrets("web", {})).toEqual(REQUIRED.web);
    expect(requiredSecrets("worker", {})).toEqual(REQUIRED.worker);
    expect(requiredSecrets("web", { PAYMENT_GATEWAY: "autolaris" })).toEqual([...REQUIRED.web, ...GATEWAY]);
    expect(requiredSecrets("worker", { PAYMENT_GATEWAY: "autolaris" })).toEqual([...REQUIRED.worker, ...GATEWAY]);
    for (const role of ["web", "worker"] as const) {
      for (const name of REQUIRED[role]) {
        stub({ ...complete(), [name]: "" });
        expect(problems(role), `${role} without ${name}`).toContain(`${name} is not set`);
      }
      // Without a payment gateway, gateway secrets are not required (T-161, D-79).
      stub({ ...complete(), AUTOLARIS_CALLBACK_SECRET: "", KEYRING_PAYMENT_CREDENTIALS: "" });
      expect(problems(role), `${role} without gateway secrets when PAYMENT_GATEWAY is absent`).toBe("");
      // When PAYMENT_GATEWAY=autolaris, both gateway secrets are required.
      for (const name of GATEWAY) {
        stub({ ...complete(), [name]: "" }, { PAYMENT_GATEWAY: "autolaris" });
        expect(problems(role), `${role} with autolaris without ${name}`).toContain(`${name} is not set`);
      }
    }
    stub({ ...complete(), ACCOUNT_SEARCH_FINGERPRINT_KEY: "", BETTER_AUTH_SECRET: "", KEYRING_BUYER_FINGERPRINT: "" });
    expect(problems("worker"), "the worker serves no sign-in, no account search and no checkout").toBe("");
  });

  it("refuses a text secret shorter than 32 characters", () => {
    stub({ ...complete(), ORDER_LINK_SECRET: "x".repeat(31) });
    expect(problems("web")).toContain("ORDER_LINK_SECRET is shorter than 32 characters");
  });

  it("refuses one secret used for two purposes, whichever encoding each is written in", () => {
    const set = complete();
    stub({ ...set, ORDER_LINK_SECRET: set.BETTER_AUTH_SECRET! });
    expect(problems("web")).toContain("BETTER_AUTH_SECRET and ORDER_LINK_SECRET hold the same secret");
    stub({ ...set, ORDER_LINK_SECRET: `${set.BETTER_AUTH_SECRET!}\n` });
    expect(problems("web"), "a text secret and the same text with a newline").toContain("BETTER_AUTH_SECRET and ORDER_LINK_SECRET hold the same secret");
    // The shipping ring's key, written as hex in a text secret that no feature check compares with the rings.
    const key = keyBytes();
    stub({ ...complete(), KEYRING_SHIPPING_CREDENTIALS: ring(key), ACCOUNT_SEARCH_FINGERPRINT_KEY: key.toString("hex") });
    expect(problems("web")).toContain("ACCOUNT_SEARCH_FINGERPRINT_KEY and KEYRING_SHIPPING_CREDENTIALS hold the same secret");
    // An optional per-surface auth secret equal to the base auth secret.
    const again = complete();
    stub({ ...again, AUTH_SECRET_SELLER: again.BETTER_AUTH_SECRET! });
    expect(problems("web")).toContain("BETTER_AUTH_SECRET and AUTH_SECRET_SELLER hold the same secret");
    // Upper-case hex, base64url and a trailing newline spell the same 32 bytes.
    const paid = keyBytes();
    for (const [how, spelled] of [["upper-case hex", paid.toString("hex").toUpperCase()], ["base64url", paid.toString("base64url")], ["hex and a newline", `${paid.toString("hex")}\n`]]) {
      stub({ ...complete(), KEYRING_PAYMENT_CREDENTIALS: ring(paid), ACCOUNT_SEARCH_FINGERPRINT_KEY: spelled! });
      expect(problems("web"), how).toContain("ACCOUNT_SEARCH_FINGERPRINT_KEY and KEYRING_PAYMENT_CREDENTIALS hold the same secret");
    }
    // The documented migration is one purpose: the integration ring may repeat the single key it replaces (T-133, D-63).
    const token = keyBytes();
    for (const spelled of [token.toString("hex"), token.toString("base64")]) {
      stub({ ...complete(), INTEGRATION_TOKEN_KEY: spelled, KEYRING_INTEGRATION_TOKENS: ring(token) });
      expect(problems("web"), spelled).toBe("");
      // That exception is the integration ring's own: another ring that repeats the legacy key is refused.
      stub({ ...complete(), INTEGRATION_TOKEN_KEY: spelled, KEYRING_PAYMENT_CREDENTIALS: ring(token) });
      expect(problems("web"), spelled).toContain("KEYRING_PAYMENT_CREDENTIALS and INTEGRATION_TOKEN_KEY hold the same secret");
    }
  });

  it("checks every set secret with the validator its feature uses, and reports the validator's fixed code", () => {
    stub({ ...complete(), KEYRING_CHECKOUT_RESUME: "r1:not-32-bytes" });
    expect(problems("web")).toContain("KEYRING_CHECKOUT_RESUME is not usable (resume_key_unavailable)");
    stub({ ...complete(), INTEGRATION_TOKEN_KEY: "too-short" });
    expect(problems("worker"), "the legacy key is optional but checked when set").toContain("INTEGRATION_TOKEN_KEY is not usable (bad_token_key)");
    stub({ ...complete(), KEYRING_INTEGRATION_TOKENS: "i1:not-32-bytes" });
    expect(problems("worker")).toContain("KEYRING_INTEGRATION_TOKENS is not usable (integration_key_unavailable)");
    stub({ ...complete(), KEYRING_TAX_IDENTITY: ring() }); // the tax ring needs its own fingerprint key too
    expect(problems("web")).toContain("KEYRING_TAX_IDENTITY is not usable (tax_key_unavailable)");
  });

  it("refuses a placeholder outside the loopback harness and accepts it inside", () => {
    const words = { ...complete(), AUTOLARIS_CALLBACK_SECRET: "e2e-only-autolaris-callback-secret-0123456789abcdef" };
    const refused = "AUTOLARIS_CALLBACK_SECRET is a placeholder value";
    stub(words);
    expect(problems("web"), "a public origin").toContain(refused);
    stub(words, { BETTER_AUTH_URL: "http://localhost:3000" });
    expect(problems("web"), "the harness: an explicit loopback origin, default roots").toBe("");
    stub(words, { PLATFORM_ORIGIN: "http://localhost:3000", BETTER_AUTH_URL: undefined, PLATFORM_ROOT_DOMAIN: "platform.localhost", STORE_ROOT_DOMAIN: "store.localhost" });
    expect(problems("web"), "the harness: an explicit platform origin, two loopback roots").toBe("");
    stub(words, { BETTER_AUTH_URL: undefined });
    expect(problems("web"), "no origin set: the localhost default is not the harness").toContain(refused);
    stub(words, { BETTER_AUTH_URL: "http://localhost:3000", STORE_ROOT_DOMAIN: "bukalaris.com" });
    expect(problems("web"), "loopback origins but a public store root").toContain(refused);
    stub(words, { BETTER_AUTH_URL: "http://localhost:3000", PLATFORM_ROOT_DOMAIN: "bukalaris.com" });
    expect(problems("web"), "loopback origins but a public platform root").toContain(refused);
    // The marker words of the Docker smoke test.
    stub({ ...complete(), ORDER_LINK_SECRET: "verify-only-1234-order-link-0123456789" });
    expect(problems("web")).toContain("ORDER_LINK_SECRET is a placeholder value");
    stub({ ...complete(), BETTER_AUTH_SECRET: "x-not-a-real-secret-0123456789-0123456789" });
    expect(problems("web")).toContain("BETTER_AUTH_SECRET is a placeholder value");
    // A ring entry whose 32 bytes are readable placeholder text.
    stub({ ...complete(), KEYRING_BUYER_FINGERPRINT: ring(Buffer.from("e2e-only-buyer-fingerprint-key!!")) });
    expect(problems("worker")).toContain("KEYRING_BUYER_FINGERPRINT is a placeholder value");
  });

  it("names variables and fixed check codes, never a value", () => {
    const set: Record<string, string> = {
      ...complete(),
      ORDER_LINK_SECRET: "short-but-secret",
      AUTOLARIS_CALLBACK_SECRET: "placeholder-0123456789-0123456789-0123",
      KEYRING_CHECKOUT_RESUME: `r1:${Buffer.from("secret-but-not-32-bytes").toString("base64")}`,
      INTEGRATION_TOKEN_KEY: "an-integration-key-that-is-not-32-bytes",
    };
    stub({ ...set, AUTH_SECRET_BUYER: set.BETTER_AUTH_SECRET! });
    const message = problems("web");
    expect(message).toMatch(/^SEC-22: /);
    // Every problem is one fixed sentence about variable names, so no value can appear in any spelling.
    expect(message.slice("SEC-22: ".length).split("; ").sort()).toEqual([
      "AUTOLARIS_CALLBACK_SECRET is a placeholder value",
      "BETTER_AUTH_SECRET and AUTH_SECRET_BUYER hold the same secret",
      "INTEGRATION_TOKEN_KEY is not usable (bad_token_key)",
      "KEYRING_CHECKOUT_RESUME is not usable (resume_key_unavailable)",
      "ORDER_LINK_SECRET is shorter than 32 characters",
    ]);
  });

  it("reports only the validators' known codes, never other text", () => {
    expect(validatorCode(new Error("tax_key_unavailable"))).toBe("tax_key_unavailable");
    expect(validatorCode(Object.assign(new Error("INTEGRATION_TOKEN_KEY harus 32 byte (base64 atau hex)."), { code: "bad_token_key" }))).toBe("bad_token_key");
    expect(validatorCode(new Error("ab".repeat(32))), "a code-shaped message that is not a known code").toBe("invalid");
    expect(validatorCode(new Error("Kunci penandatangan tautan pemulihan tidak valid."))).toBe("invalid");
    expect(validatorCode("tax_key_unavailable"), "not an error").toBe("invalid");
  });

  it("the account-search fingerprint has its own key and no fallback to BETTER_AUTH_SECRET", () => {
    expect(queryFingerprint("email:a@b.test", { BETTER_AUTH_SECRET: text() })).toBeNull();
    expect(queryFingerprint("email:a@b.test", { ACCOUNT_SEARCH_FINGERPRINT_KEY: text() })).toMatch(/^[0-9a-f]{16}$/);
  });

  it("the worker exits non-zero before claiming a job when a required secret is missing, and names it", () => {
    const worker = fileURLToPath(new URL("../src/worker.ts", import.meta.url));
    const set = complete();
    delete set.KEYRING_SHIPPING_CREDENTIALS;
    const r = spawnSync(process.execPath, [worker, "--once"], {
      encoding: "utf8",
      timeout: 30_000,
      env: { PATH: process.env.PATH, NODE_ENV: "production", MAIL_MODE: "local", BETTER_AUTH_URL: "http://localhost:3000", PLATFORM_DATABASE_URL: process.env.PLATFORM_DATABASE_URL, ...set },
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/SEC-22: KEYRING_SHIPPING_CREDENTIALS is not set/);
    expect(r.stdout).not.toContain('"event":"started"');
  });
});
