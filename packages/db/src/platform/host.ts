/**
 * Platform host resolution, reserved labels, per-surface origins, per-surface cookies,
 * and DOM-5 host × path × method dispatch (T-70, ADR-0008 §3, 08-DOMAIN-ROUTING DOM-4..DOM-6).
 * Two root domains (T-102, ADR-0014 §1-3): platform surfaces on the platform root, native storefronts on the store root.
 */

export const RESERVED_HOST_LABEL_LIST = [
  "owner",
  "app",
  "checkout",
  "affiliate",
  "buyer",
  "logs",
  "www",
  "api",
  "mail",
  "status",
  "docs",
  "assets",
  "cdn",
  "cname",
  "berkah",
  "bos",
] as const;

export type ReservedHostLabel = (typeof RESERVED_HOST_LABEL_LIST)[number];

/**
 * Names that would pass for a page of Bukalaris itself (C13): no store can claim them and no host with one resolves to a store. They are a
 * separate list because `RESERVED_HOST_LABEL_LIST` is also the database check `store_slug_not_reserved_chk`, which changes only with a migration.
 */
export const RESERVED_LOOKALIKE_LABEL_LIST = ["admin", "seller", "login", "panduan", "bantuan", "changelog"] as const;

export const RESERVED_HOST_LABELS: Record<string, true> = Object.fromEntries(
  [...RESERVED_HOST_LABEL_LIST, ...RESERVED_LOOKALIKE_LABEL_LIST].map((label) => [label, true as const]),
);

export const RESERVED_ROUTE_ROOTS: Record<string, true> = {
  report: true,
  updates: true,
  affiliate: true,
  buyer: true,
  a: true,
  r: true,
  admin: true,
  seller: true,
  checkout: true,
  api: true,
  login: true,
  account: true,
  invite: true,
  s: true,
  lp: true,
  o: true,
  feeds: true,
  dev: true,
  products: true,
  collections: true,
  pages: true,
  search: true,
  cart: true,
  media: true,
  member: true,
  members: true,
  sitemap: true,
  robots: true,
};
/** D-121, D-122: a store page stands at the root of the store, so the words of the store's other addresses are taken too. */
export const RESERVED_PAGE_SLUGS: ReadonlySet<string> = new Set([...Object.keys(RESERVED_ROUTE_ROOTS), "produk", "kategori", "cari", "keranjang", "promo", "blog", "logo"]);

const DNS_LABEL_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isReservedHostLabel(label: string): boolean {
  return Boolean(RESERVED_HOST_LABELS[label.trim().toLowerCase()]);
}

export function validDnsLabel(label: string): boolean {
  const normalized = label.trim().toLowerCase();
  return normalized.length >= 1 && normalized.length <= 63 && DNS_LABEL_RE.test(normalized);
}

export function validClaimableLabel(label: string): boolean {
  const normalized = label.trim().toLowerCase();
  return validDnsLabel(normalized) && !isReservedHostLabel(normalized);
}

export function normalizeHostname(host: string | null | undefined): string {
  if (!host) return "";
  return host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

/**
 * Map a request Host to a store slug: `<slug>.<rootDomain>[:port]` → slug.
 * Reserved platform/infrastructure labels (`owner`, `app`, `checkout`, `affiliate`,
 * `buyer`, `logs`, `cname`, `berkah`, `bos`, etc.), apex, nested subdomains, and other
 * domains return `null`.
 */
export function slugFromHost(host: string | null, rootDomain: string): string | null {
  const hostname = normalizeHostname(host);
  const root = normalizeHostname(rootDomain);
  if (!hostname || !root) return null;
  const suffix = `.${root}`;
  if (!hostname.endsWith(suffix)) return null;
  const label = hostname.slice(0, -suffix.length);
  return validClaimableLabel(label) ? label : null;
}

/**
 * The two registrable domains of ADR-0014: platform surfaces (`owner.`, `app.`, `checkout.`, ...) on `platform`,
 * native storefronts (`<slug>.`) and the custom-domain target `cname.` on `store`. One string means one root for both
 * (local development, and every deployment made before T-102).
 */
export type HostRoots = { platform: string; store: string };

export function hostRoots(roots: string | HostRoots): HostRoots {
  if (typeof roots === "string") {
    const one = normalizeHostname(roots) || "localhost";
    return { platform: one, store: one };
  }
  return { platform: normalizeHostname(roots.platform) || "localhost", store: normalizeHostname(roots.store) || "localhost" };
}

/**
 * `PLATFORM_ROOT_DOMAIN` and `STORE_ROOT_DOMAIN`, read separately. An unset platform root falls back to the store root (one
 * root, the pre-T-102 layout); the store root never falls back to the platform root, because the storefront link builders
 * read `STORE_ROOT_DOMAIN` too. Default `localhost`. Neither root may be a platform-labelled host of the other (DEPLOY-COOLIFY).
 */
export function hostRootsFromEnv(env: NodeJS.ProcessEnv = process.env): HostRoots {
  const store = env.STORE_ROOT_DOMAIN || "localhost";
  return hostRoots({ platform: env.PLATFORM_ROOT_DOMAIN || store, store });
}

/**
 * T-94: the staged HSTS policy, from explicit settings only. `HSTS_MAX_AGE` (whole seconds, at most two years) unset or empty: no header.
 * `0` tells browsers to forget the host, the only way back once a longer value was sent. `HSTS_INCLUDE_SUBDOMAINS=1` is a separate decision.
 * There is no `preload` setting on purpose. Anything else throws: checked at start (`productionConfigProblems`) and used by the proxy.
 */
export type HstsPolicy = { maxAge: number; includeSubDomains: boolean };
export const HSTS_MAX_AGE_LIMIT = 63_072_000;
export function hstsPolicyFromEnv(env: NodeJS.ProcessEnv = process.env): HstsPolicy | null {
  if (env.ENABLE_HSTS) throw new Error("ENABLE_HSTS is replaced by HSTS_MAX_AGE and HSTS_INCLUDE_SUBDOMAINS");
  const age = env.HSTS_MAX_AGE;
  const sub = env.HSTS_INCLUDE_SUBDOMAINS;
  if (sub && sub !== "1") throw new Error("HSTS_INCLUDE_SUBDOMAINS must be 1 or unset");
  if (!age) {
    if (sub) throw new Error("HSTS_INCLUDE_SUBDOMAINS needs HSTS_MAX_AGE");
    return null;
  }
  if (!/^[0-9]{1,8}$/.test(age) || Number(age) > HSTS_MAX_AGE_LIMIT) throw new Error(`HSTS_MAX_AGE must be whole seconds from 0 to ${HSTS_MAX_AGE_LIMIT}`);
  return { maxAge: Number(age), includeSubDomains: sub === "1" };
}

export type HostSurface =
  | { kind: "local_path" }
  | { kind: "apex" }
  | { kind: "store_apex" }
  | { kind: "owner" }
  | { kind: "seller" }
  | { kind: "checkout" }
  | { kind: "affiliate" }
  | { kind: "buyer" }
  | { kind: "logs" }
  | { kind: "www" }
  | { kind: "reserved_unused"; label: string }
  | { kind: "affiliate_store"; handle: string }
  | { kind: "store"; slug: string }
  | { kind: "unknown" };

const LOCAL_HOSTS: Record<string, true> = {
  localhost: true,
  "127.0.0.1": true,
};

/** Surfaces served on one label of the platform root. */
const PLATFORM_LABEL_SURFACE: Record<string, HostSurface> = {
  owner: { kind: "owner" },
  app: { kind: "seller" },
  checkout: { kind: "checkout" },
  affiliate: { kind: "affiliate" },
  buyer: { kind: "buyer" },
  logs: { kind: "logs" },
  www: { kind: "www" },
};

/** The part of `hostname` before `.<root>`, or null when the host is not under that root. */
const labelsUnder = (hostname: string, root: string) => (hostname.endsWith(`.${root}`) ? hostname.slice(0, -root.length - 1) : null);

/**
 * Order (ADR-0014 §2): exact platform hosts on the platform root, then `<label>.<store root>`, then a verified custom
 * domain; anything else is `unknown` (fail closed). With two roots a store slug on the platform root and a platform or
 * reserved label on the store root never resolve to a surface, and the store-root apex and `www` only redirect.
 */
export function resolveHostSurface(
  host: string | null,
  rootDomain: string | HostRoots,
  customDomainStore?: (hostname: string) => string | null,
): HostSurface {
  const hostname = normalizeHostname(host);
  const { platform: root, store: storeRoot } = hostRoots(rootDomain);
  const split = storeRoot !== root;
  if (!hostname) return { kind: "unknown" };

  // Local path mode when running directly on localhost / 127.0.0.1 with the platform root "localhost"
  if (LOCAL_HOSTS[root] && LOCAL_HOSTS[hostname]) {
    return { kind: "local_path" };
  }
  if (hostname === root) {
    return { kind: "apex" };
  }
  if (split && hostname === storeRoot) return { kind: "store_apex" };
  const platformSub = labelsUnder(hostname, root);
  if (platformSub !== null) {
    // Own keys only: `constructor.<root>` or `__proto__.<root>` must never match an Object prototype member.
    const platformSurface = Object.hasOwn(PLATFORM_LABEL_SURFACE, platformSub) ? PLATFORM_LABEL_SURFACE[platformSub] : undefined;
    if (platformSurface) return platformSurface;
    if (platformSub.endsWith(".affiliate")) {
      const handle = platformSub.slice(0, -".affiliate".length);
      if (!handle.includes(".") && validClaimableLabel(handle)) {
        return { kind: "affiliate_store", handle };
      }
      // Never fall back to store lookup for *.affiliate.<root>
      return { kind: "unknown" };
    }
  }
  const storeSub = split ? labelsUnder(hostname, storeRoot) : platformSub;
  if (storeSub !== null && !storeSub.includes(".")) {
    if (split && storeSub === "www") return { kind: "store_apex" };
    if (isReservedHostLabel(storeSub)) return { kind: "reserved_unused", label: storeSub };
    if (validClaimableLabel(storeSub)) return { kind: "store", slug: storeSub };
    return { kind: "unknown" };
  }
  if (platformSub !== null && !platformSub.includes(".") && isReservedHostLabel(platformSub)) return { kind: "reserved_unused", label: platformSub };
  // A nested host under either root, or (two roots) a store slug on the platform root: never a store or a custom-domain lookup.
  if (platformSub !== null || storeSub !== null) return { kind: "unknown" };
  if (customDomainStore) {
    try {
      const resolved = customDomainStore(hostname);
      if (resolved && validClaimableLabel(resolved)) return { kind: "store", slug: resolved };
    } catch {
      // Fail closed on resolver error (ADR-0008 §3 step 5)
      return { kind: "unknown" };
    }
  }
  return { kind: "unknown" };
}

export type SurfaceOrigins = {
  platformOrigin: string;
  ownerOrigin: string;
  appOrigin: string;
  checkoutOrigin: string;
  affiliateOrigin: string;
  buyerOrigin: string;
  logsOrigin: string;
};

const trimSlash = (u: string) => u.replace(/\/+$/, "");

/**
 * Origin that a redirect-only host sends safe requests to: the platform apex, for the platform `www` host and (two roots)
 * the store-root apex and its `www` (ADR-0014 §1). The request's port is kept (local host mode). Null for every other host.
 */
export function redirectOriginForHost(host: string | null, rootDomain: string | HostRoots, proto: string): string | null {
  const kind = resolveHostSurface(host, rootDomain).kind;
  if (kind !== "www" && kind !== "store_apex") return null;
  const port = /:(\d+)$/.exec((host ?? "").trim())?.[1];
  return `${proto}://${hostRoots(rootDomain).platform}${port ? `:${port}` : ""}`;
}

export function surfaceOriginsFromEnv(env: NodeJS.ProcessEnv = process.env): SurfaceOrigins {
  const fallback = trimSlash(env.PLATFORM_ORIGIN ?? env.BETTER_AUTH_URL ?? "http://localhost:3000");
  return {
    platformOrigin: trimSlash(env.PLATFORM_ORIGIN ?? fallback),
    ownerOrigin: trimSlash(env.OWNER_ORIGIN ?? fallback),
    appOrigin: trimSlash(env.APP_ORIGIN ?? fallback),
    checkoutOrigin: trimSlash(env.CHECKOUT_ORIGIN ?? fallback),
    affiliateOrigin: trimSlash(env.AFFILIATE_ORIGIN ?? fallback),
    buyerOrigin: trimSlash(env.BUYER_ORIGIN ?? fallback),
    logsOrigin: trimSlash(env.LOGS_ORIGIN ?? fallback),
  };
}

/**
 * The one link-origin function for store-owned links (ADR-0014 decision 7, DOM-5 "Base origin by link type", T-103): storefront,
 * feed, order-status (`/o/…`), checkout recovery (`/checkout/r/…`) and e-mail links of a store. Built from configuration only, never
 * from a request host. `origin` serves the buyer paths (`/checkout`, `/o`, `/r`); `storefront` is the storefront base.
 * Order: the store's verified primary custom domain (`primaryDomain`; callers get it from `primaryStoreLinks`, T-15), else
 * `<slug>.<store root>` (`https`, or the configured platform origin's scheme and port on a `*.localhost` root), else one-host path
 * mode when the store root is plain `localhost`: buyer paths on the platform origin, the storefront under `/s/<slug>`.
 */
export function storeLinks(
  slug: string,
  opts: { env?: NodeJS.ProcessEnv; primaryDomain?: (slug: string) => string | null } = {},
): { origin: string; storefront: string } {
  const env = opts.env ?? process.env;
  const custom = normalizeHostname(opts.primaryDomain?.(slug));
  if (custom) return { origin: `https://${custom}`, storefront: `https://${custom}` };
  const { store } = hostRootsFromEnv(env);
  const platformOrigin = surfaceOriginsFromEnv(env).platformOrigin;
  if (LOCAL_HOSTS[store]) return { origin: platformOrigin, storefront: `${platformOrigin}/s/${slug}` };
  let origin = `https://${slug}.${store}`;
  if (store.endsWith(".localhost")) {
    const local = new URL(platformOrigin);
    local.hostname = `${slug}.${store}`;
    origin = local.origin;
  }
  return { origin, storefront: origin };
}

export function surfaceCookieNames(prod = process.env.NODE_ENV === "production") {
  const prefix = prod ? "__Host-" : "";
  return {
    ownerSession: `${prefix}bl_owner`,
    sellerSession: `${prefix}bl_seller`,
    sellerStore: `${prefix}bl_store`,
    affiliateSession: `${prefix}bl_aff`,
    buyerSession: `${prefix}bl_buyer`,
    orderCart: `${prefix}bl_order_cart`,
    referralClick: `${prefix}bl_click`,
    storeCart: (storeId: number | string) => `${prefix}bl_cart_${storeId}`,
  };
}

export type DispatchDecision =
  | { action: "pass"; surface: HostSurface["kind"]; storeSlug?: string; affiliateHandle?: string; noCookies?: boolean }
  | { action: "rewrite"; pathname: string; surface: HostSurface["kind"]; storeSlug?: string; affiliateHandle?: string; noCookies?: boolean }
  | { action: "redirect"; status: 308; location: string; surface: HostSurface["kind"]; noCookies?: boolean; /** To the primary host, which its owner can change back. */ toPrimary?: boolean }
  | { action: "not_found"; status: 404; surface: HostSurface["kind"]; noCookies?: boolean };

const isProbe = (p: string) => p === "/api/health" || p === "/api/ready";
const isSafeMethod = (m: string) => m === "GET" || m === "HEAD";
const matchesPrefix = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** D-121 (T-227): the store's addresses are Indonesian. The English ones of before keep working: links in ads, chats and search results point at them. */
const RENAMED_STORE_PATHS: Record<string, string> = { products: "produk", collections: "kategori", search: "cari", cart: "keranjang" };
/** The address of today for a path inside a store (`/products/x` → `/produk/x`); any other path comes back unchanged. */
export function currentStorePath(path: string): string {
  const [, first = "", rest = ""] = /^\/([a-z]+)((?:[/?#][^]*)?)$/.exec(path) ?? [];
  if (first === "pages") return /^\/[^/?#]/.test(rest) ? rest : path; // a page stands at the root (D-122)
  return Object.hasOwn(RENAMED_STORE_PATHS, first) ? `/${RENAMED_STORE_PATHS[first]}${rest}` : path;
}

const EXPLICIT_SURFACE_PREFIXES = ["/admin", "/seller", "/affiliate", "/buyer", "/updates", "/a", "/s"];
const isAnyExplicitSurfacePrefix = (pathname: string) => EXPLICIT_SURFACE_PREFIXES.some((p) => matchesPrefix(pathname, p));

/**
 * Exact public pages served on the platform apex host (`bukalaris.com`), GET and HEAD only.
 * Includes the three legal pages owned by the legal route tree. Everything else on apex stays 404.
 */
export const APEX_PUBLIC_PATHS = [
  "/",
  "/fitur",
  "/fitur/pengiriman-cod",
  "/harga",
  "/cara-mulai",
  "/tentang",
  "/kontak",
  "/syarat-ketentuan",
  "/kebijakan-privasi",
  "/syarat-afiliasi",
] as const;

/** Those pages and the two files a crawler asks for, which are no pages and so are not in the sitemap. */
const APEX_PUBLIC_PATH_SET: ReadonlySet<string> = new Set([...APEX_PUBLIC_PATHS, "/robots.txt", "/sitemap.xml"]);

const decodes = (path: string) => {
  try {
    decodeURIComponent(path);
    return true;
  } catch {
    return false;
  }
};

/**
 * Pure DOM-5 host × path × method decision engine (ADR-0008 §3, 08-DOMAIN-ROUTING DOM-5).
 */
export function dispatchHostPath(input: {
  host: string | null;
  /** One root for every host, or the two roots of ADR-0014. */
  rootDomain: string | HostRoots;
  pathname: string;
  search?: string;
  method?: string;
  proto?: string;
  devOutbox?: boolean;
  checkoutOrigin?: string;
  customDomainStore?: (hostname: string) => string | null;
  /** T-15 (DOM-3): the store's served primary custom host, or null while `<slug>.<store root>` is primary. Undefined: not asked, no redirect. */
  primaryHost?: string | null;
}): DispatchDecision {
  const pathname = input.pathname || "/";
  const search = input.search ?? "";
  const method = (input.method ?? "GET").toUpperCase();
  const proto = input.proto ?? "https";
  const surface = resolveHostSurface(input.host, input.rootDomain, input.customDomainStore);

  // Infrastructure probes pass on EVERY host (DOM-5 row `/api/health`, `/api/ready`).
  if (isProbe(pathname)) {
    return { action: "pass", surface: surface.kind, noCookies: surface.kind === "logs" };
  }

  // No address of ours holds a NUL, which PostgreSQL text refuses, or an escape that cannot be decoded: a typed-in one is not found, not a server error.
  if (/%00/.test(pathname + search) || !decodes(pathname)) {
    return { action: "not_found", status: 404, surface: surface.kind };
  }

  // `/api/internal/*` is never routable on any public host (DOM-5).
  if (matchesPrefix(pathname, "/api/internal")) {
    return { action: "not_found", status: 404, surface: surface.kind };
  }

  // T-112 (ADR-0016 section 7 item 27): reserved member-area paths answer 404 on EVERY host (case-insensitive) until T-119 is scheduled.
  const lowerPath = pathname.toLowerCase();
  if (
    matchesPrefix(lowerPath, "/member") ||
    matchesPrefix(lowerPath, "/members") ||
    matchesPrefix(lowerPath, "/buyer/members") ||
    matchesPrefix(lowerPath, "/seller/memberships") ||
    /^\/s\/[^/]+\/(member|members)(\/|$)/.test(lowerPath)
  ) {
    return { action: "not_found", status: 404, surface: surface.kind };
  }

  switch (surface.kind) {
    case "local_path": {
      const [, root = "", inside = ""] = /^(\/s\/[^/]+)(\/[^]*)$/.exec(pathname) ?? [];
      const now = currentStorePath(inside);
      if (now !== inside && isSafeMethod(method)) {
        return { action: "redirect", status: 308, location: `${proto}://${input.host}${root}${now}${search}`, surface: "local_path" };
      }
      return { action: "pass", surface: "local_path" };
    }

    case "www":
    case "store_apex": {
      if (!isSafeMethod(method)) return { action: "not_found", status: 404, surface: surface.kind };
      // The platform apex (the port, if any, is kept: local mode).
      const origin = redirectOriginForHost(input.host, input.rootDomain, proto)!;
      return { action: "redirect", status: 308, location: `${origin}${pathname}${search}`, surface: surface.kind };
    }

    case "reserved_unused":
    case "unknown":
      return { action: "not_found", status: 404, surface: surface.kind };

    case "apex": {
      if (APEX_PUBLIC_PATH_SET.has(pathname)) {
        return isSafeMethod(method) ? { action: "pass", surface: "apex" } : { action: "not_found", status: 404, surface: "apex" };
      }
      if (matchesPrefix(pathname, "/r")) {
        return method === "GET" ? { action: "pass", surface: "apex" } : { action: "not_found", status: 404, surface: "apex" };
      }
      if (pathname === "/api/payments/autolaris/callback" || pathname === "/api/shipping/mengantar/webhook") {
        return method === "POST" ? { action: "pass", surface: "apex" } : { action: "not_found", status: 404, surface: "apex" };
      }
      // `/report` and `/api/public/reports` stay 404 until Compliance center is activated (DOM-5).
      return { action: "not_found", status: 404, surface: "apex" };
    }

    case "owner": {
      if (pathname === "/") return { action: "rewrite", pathname: "/admin", surface: "owner" };
      if (matchesPrefix(pathname, "/admin")) return { action: "pass", surface: "owner" };
      if (pathname === "/login" || matchesPrefix(pathname, "/account") || matchesPrefix(pathname, "/api/auth")) {
        return { action: "pass", surface: "owner" };
      }
      if (matchesPrefix(pathname, "/dev/outbox") && input.devOutbox) {
        return { action: "pass", surface: "owner" };
      }
      return { action: "not_found", status: 404, surface: "owner" };
    }

    case "seller": {
      if (pathname === "/") return { action: "rewrite", pathname: "/seller", surface: "seller" };
      if (matchesPrefix(pathname, "/seller")) return { action: "pass", surface: "seller" };
      if (
        pathname === "/login" ||
        matchesPrefix(pathname, "/account") ||
        matchesPrefix(pathname, "/invite") ||
        matchesPrefix(pathname, "/feeds") ||
        matchesPrefix(pathname, "/api/auth") ||
        matchesPrefix(pathname, "/api/storefront/v1")
      ) {
        return { action: "pass", surface: "seller" };
      }
      if (matchesPrefix(pathname, "/o") && isSafeMethod(method)) {
        const co = trimSlash(input.checkoutOrigin ?? `${proto}://checkout.${hostRoots(input.rootDomain).platform}`);
        return { action: "redirect", status: 308, location: `${co}${pathname}${search}`, surface: "seller" };
      }
      return { action: "not_found", status: 404, surface: "seller" };
    }

    case "checkout": {
      if (matchesPrefix(pathname, "/checkout") || matchesPrefix(pathname, "/o") || pathname === "/api/signals" || pathname === "/api/visits") {
        return { action: "pass", surface: "checkout" };
      }
      return { action: "not_found", status: 404, surface: "checkout" };
    }

    case "affiliate": {
      if (pathname === "/") return { action: "rewrite", pathname: "/affiliate", surface: "affiliate" };
      if (pathname === "/login") return { action: "rewrite", pathname: "/affiliate/login", surface: "affiliate" };
      if (matchesPrefix(pathname, "/affiliate") || matchesPrefix(pathname, "/api/auth")) {
        return { action: "pass", surface: "affiliate" };
      }
      return { action: "not_found", status: 404, surface: "affiliate" };
    }

    case "buyer": {
      if (pathname === "/") return { action: "rewrite", pathname: "/buyer", surface: "buyer" };
      if (pathname === "/login") return { action: "rewrite", pathname: "/buyer/login", surface: "buyer" };
      if (matchesPrefix(pathname, "/buyer") || matchesPrefix(pathname, "/api/auth")) {
        return { action: "pass", surface: "buyer" };
      }
      return { action: "not_found", status: 404, surface: "buyer" };
    }

    case "logs": {
      if (!isSafeMethod(method)) return { action: "not_found", status: 404, surface: "logs", noCookies: true };
      if (pathname === "/") return { action: "rewrite", pathname: "/updates", surface: "logs", noCookies: true };
      if (matchesPrefix(pathname, "/updates")) return { action: "pass", surface: "logs", noCookies: true };
      return { action: "not_found", status: 404, surface: "logs", noCookies: true };
    }

    case "affiliate_store": {
      if (!isSafeMethod(method)) return { action: "not_found", status: 404, surface: "affiliate_store" };
      if (matchesPrefix(pathname, `/a/${surface.handle}`)) {
        return { action: "pass", surface: "affiliate_store", affiliateHandle: surface.handle };
      }
      if (
        isAnyExplicitSurfacePrefix(pathname) ||
        matchesPrefix(pathname, "/checkout") ||
        matchesPrefix(pathname, "/api") ||
        pathname === "/login" ||
        matchesPrefix(pathname, "/account") ||
        matchesPrefix(pathname, "/invite") ||
        matchesPrefix(pathname, "/o") ||
        matchesPrefix(pathname, "/feeds") ||
        matchesPrefix(pathname, "/dev") ||
        matchesPrefix(pathname, "/r") ||
        pathname === "/report"
      ) {
        return { action: "not_found", status: 404, surface: "affiliate_store" };
      }
      return {
        action: "rewrite",
        pathname: `/a/${surface.handle}${pathname === "/" ? "" : pathname}`,
        surface: "affiliate_store",
        affiliateHandle: surface.handle,
      };
    }

    case "store": {
      const own: DispatchDecision = { action: "pass", surface: "store", storeSlug: surface.slug };
      // DOM-3: a storefront page, a landing page and a referral click (its cookie must live where the buyer shops) have one address. Reads only.
      const toPrimary = (path = pathname): DispatchDecision | null => {
        if (input.primaryHost === undefined || !isSafeMethod(method)) return null;
        const primary = input.primaryHost ?? `${surface.slug}.${hostRoots(input.rootDomain).store}`;
        if (primary === normalizeHostname(input.host)) return null;
        const port = /:(\d+)$/.exec((input.host ?? "").trim())?.[1];
        return { action: "redirect", status: 308, location: `${proto}://${primary}${port ? `:${port}` : ""}${path}${search}`, surface: "store", toPrimary: true };
      };
      if (pathname === "/api/signals" || pathname === "/api/visits") return own;
      // T-103 (ADR-0014 decision 5): checkout, confirmation, the recovery link and the signed order-status page run on the store
      // host; the app serves only this host's store on them (`hostStoreScope` in apps/web/src/lib/storefront.ts). The one-use
      // hand-off of PR-16 stays on the checkout host; only its static "link not valid" page is shared (the recovery link's refusal).
      const handoff = matchesPrefix(pathname, "/checkout/h") && pathname !== "/checkout/h/invalid";
      if ((matchesPrefix(pathname, "/checkout") && !handoff) || matchesPrefix(pathname, "/o")) return own;
      // C-D1: the referral click route for this store's own links, GET only like the apex row (RL-CLICK applies).
      if (matchesPrefix(pathname, "/r")) return method === "GET" ? (toPrimary() ?? own) : { action: "not_found", status: 404, surface: "store" };
      if (pathname === `/s/${surface.slug}` || pathname.startsWith(`/s/${surface.slug}/`)) {
        if (!isSafeMethod(method)) return { action: "not_found", status: 404, surface: "store" };
        const stripped = pathname.slice(`/s/${surface.slug}`.length) || "/";
        return {
          action: "redirect",
          status: 308,
          location: `${proto}://${input.host}${currentStorePath(stripped)}${search}`,
          surface: "store",
        };
      }
      if (
        isAnyExplicitSurfacePrefix(pathname) ||
        matchesPrefix(pathname, "/checkout") ||
        matchesPrefix(pathname, "/api") ||
        pathname === "/login" ||
        matchesPrefix(pathname, "/account") ||
        matchesPrefix(pathname, "/invite") ||
        matchesPrefix(pathname, "/o") ||
        matchesPrefix(pathname, "/feeds") ||
        matchesPrefix(pathname, "/dev") ||
        matchesPrefix(pathname, "/r") ||
        pathname === "/report"
      ) {
        return { action: "not_found", status: 404, surface: "store" };
      }
      // The cart stays (its cookie lives on one host), and so do the store's images (checkout allows its own origin alone).
      const now = currentStorePath(pathname);
      const moved = ["/keranjang", "/media", "/logo"].some((p) => matchesPrefix(now, p)) ? null : toPrimary(now);
      if (moved) return moved;
      if (now !== pathname && isSafeMethod(method)) return { action: "redirect", status: 308, location: `${proto}://${input.host}${now}${search}`, surface: "store" };
      return {
        action: "rewrite",
        pathname: `/s/${surface.slug}${pathname === "/" ? "" : pathname}`,
        surface: "store",
        storeSlug: surface.slug,
      };
    }
  }
}
