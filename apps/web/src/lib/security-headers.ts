// Response security headers (SEC-9, SEC-14). No imports: shared by proxy.ts (edge bundle) and next.config.ts.

/**
 * Third-party origins the CSP allows. Empty on purpose: images are same-origin
 * (`/s/<store>/media/<id>`) and no external script exists yet. The pixel track (PR-20:
 * Meta/TikTok/Google) adds its origins HERE and nowhere else. Their `<Script>` tags must
 * also carry the request nonce (`(await headers()).get("x-nonce")`); `'strict-dynamic'`
 * then extends trust to whatever those scripts load, so host entries are only a fallback.
 */
// T-38 (PR-20) pixel destinations. Loaders are injected by the nonce-trusted bundle (strict-dynamic),
// so `script` is the CSP2 fallback; `connect`/`img` carry the pixels' beacons; `frame` the Google
// conversion-linker iframe. Google hosts follow the "Google Ads" list of developers.google.com/tag-platform/security/guides/csp
// (read 2026-12-23); verify against a live test event.
export const THIRD_PARTY = {
  script: ["https://connect.facebook.net", "https://analytics.tiktok.com", "https://www.googletagmanager.com"],
  connect: [
    "https://www.facebook.com",
    "https://analytics.tiktok.com",
    // T-151: the TikTok pixel's IPv6 enrichment beacon (`/ipv6/enrich_ipv6`). Not in TikTok's published snippet; observed from the real
    // pixel script as a connect-src violation in an E2E run (T-106, 2026-11-16). A live test event is still pending (PR-20).
    "https://analytics-ipv6.tiktokw.us",
    "https://www.googletagmanager.com",
    "https://www.google.com",
    "https://www.google.co.id",
    "https://www.googleadservices.com",
    "https://googleads.g.doubleclick.net",
    "https://pagead2.googlesyndication.com",
    "https://ad.doubleclick.net",
  ],
  img: ["https://www.facebook.com", "https://analytics.tiktok.com", "https://www.google.com", "https://www.google.co.id", "https://googleads.g.doubleclick.net", "https://www.googletagmanager.com", "https://www.googleadservices.com", "https://pagead2.googlesyndication.com"],
  // T-212: the video block of a landing page, loaded only after the buyer taps it.
  frame: ["https://td.doubleclick.net", "https://www.googletagmanager.com", "https://www.youtube-nocookie.com"],
};

export const CSP_HEADER = "Content-Security-Policy";
/** Request header Next reads to stamp the nonce on its own inline scripts (see the bundled CSP guide). */
export const NONCE_HEADER = "x-nonce";
export const HSTS_HEADER = "Strict-Transport-Security";
/**
 * T-94: the HSTS value for one request, or null for none. Never over plain HTTP and never for a loopback host, whatever the settings say.
 * `includeSubDomains` only on the platform and store roots and the hosts under them; any other host, such as a store's own domain
 * (T-15), gets the bare max-age (ADR-0014 §6). Never `preload`: it needs an owner decision and outlives any rollback.
 */
export function hstsValue(policy: { maxAge: number; includeSubDomains: boolean } | null, req: { https: boolean; host: string | null; roots: readonly string[] }): string | null {
  const host = (req.host ?? "").trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  if (!policy || !req.https || !host || host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || /^127(\.\d{1,3}){3}$/.test(host)) return null;
  const ours = req.roots.some((root) => host === root || host.endsWith(`.${root}`));
  return `max-age=${policy.maxAge}${policy.includeSubDomains && ours ? "; includeSubDomains" : ""}`;
}

/** Build-time constants for every path, static assets included (next.config.ts `headers()`). */
export const STATIC_SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  // Legacy fallback for browsers without CSP Level 2; frame-ancestors below is the real rule.
  { key: "X-Frame-Options", value: "DENY" },
];

const list = (own: string, extra: string[]) => [own, ...extra].join(" ");

/** Nonce-based CSP for HTML responses. All app routes render dynamically, so the nonce costs nothing (docs/tracks/hardening.md). */
export function contentSecurityPolicy(nonce: string, { dev, https }: { dev: boolean; https: boolean }) {
  return [
    "default-src 'self'",
    // Dev only: React rebuilds server stack traces with eval; the overlay injects inline styles.
    `script-src ${list("'self'", THIRD_PARTY.script)} 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    `img-src ${list("'self'", THIRD_PARTY.img)}`,
    `connect-src ${list("'self'", THIRD_PARTY.connect)}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // Admin, seller, login, checkout and storefront alike: nothing on this origin may be framed.
    "frame-ancestors 'none'",
    THIRD_PARTY.frame.length ? `frame-src ${THIRD_PARTY.frame.join(" ")}` : "frame-src 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

/** 128 random bits, base64 (edge runtime: no Buffer needed). */
export function newNonce() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}
