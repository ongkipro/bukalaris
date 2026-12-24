import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // A test may load a module of the web app (by URL, outside this package's type check); "@/" is how those import each other.
  resolve: { alias: { "@": fileURLToPath(new URL("../../apps/web/src", import.meta.url)) } },
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/global-setup.ts"],
    // One shared test database, truncated per test: run files sequentially.
    fileParallelism: false,
    testTimeout: 20_000,
    unstubEnvs: true, // vi.stubEnv (e.g. the per-test Mengantar gate opener) never leaks into the next test
    // Dev/test placeholder (>= 32 bytes) of the AutoLaris callback HMAC (T-49); the missing-secret path is tested with an explicit empty value.
    // Dev/test placeholder of the buyer contact fingerprint ring (T-57); the missing-ring path is tested with an explicit empty value.
    env: {
      // T-161 (D-79): the paused AutoLaris suites keep covering the paused code; test/t161-gateway-off.test.ts unsets this per test.
      PAYMENT_GATEWAY: "autolaris",
      AUTOLARIS_CALLBACK_SECRET: "test-only-autolaris-callback-secret-0123456789abcdef",
      KEYRING_BUYER_FINGERPRINT: "t1:dGVzdC1vbmx5LWJ1eWVyLWZpbmdlcnByaW50LWtleSE=",
      KEYRING_SHIPPING_CREDENTIALS: "testship:dGVzdC1vbmx5LXNoaXBwaW5nLWtleS1zZXBhcmF0ZSE=",
      // T-104: the seller AutoLaris key ring, purpose-separated from the shipping ring (dev/test placeholder).
      KEYRING_PAYMENT_CREDENTIALS: "testpay:dGVzdC1vbmx5LXBheW1lbnQta2V5LXNlcGFyYXRlISE=",
      // T-133: the Meta/TikTok server-token ring, purpose-separated from the others (dev/test placeholder); legacy `v1` tokens open with INTEGRATION_TOKEN_KEY.
      KEYRING_INTEGRATION_TOKENS: "testint:dGVzdC1vbmx5LWludGVncmF0aW9uLXRva2VuLWtleSE=",
      // T-45 signed checkout resume links: dev/test placeholder; the missing-ring path is tested with an explicit empty environment.
      KEYRING_CHECKOUT_RESUME: "tr1:dGVzdC1vbmx5LWNoZWNrb3V0LXJlc3VtZS1rZXktMDE=",
      // T-131 (SEC-22): account-search fingerprints have their own key, no fallback to BETTER_AUTH_SECRET; dev/test placeholder.
      ACCOUNT_SEARCH_FINGERPRINT_KEY: "test-only-account-search-fingerprint-key-0123456789",
      // Buyer order-status links (T-36): required, no fallback to BETTER_AUTH_SECRET (SEC-22); dev/test placeholder.
      ORDER_LINK_SECRET: "test-only-order-link-secret-0123456789abcdef",
      // The Mengantar entry gate is CLOSED here like everywhere else (T-48 fix 5): a test that drives a stubbed client opens it for itself with vi.stubEnv.
    },
  },
});
