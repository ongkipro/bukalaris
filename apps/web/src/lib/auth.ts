import "server-only";
import { createHmac } from "node:crypto";
import { authRateLimitStorage, clientIpHeader, db, dbMailer, endOtherSessions, hit, platformDb, recordSessionMfa, refundHit, resolveUserSuspended, RL_MFA_VERIFY, sanitizeError } from "@bukalaris/db";
import { hostRootsFromEnv, resolveHostSurface, surfaceCookieNames, surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { account, auditLog, session, twoFactor, user, verification } from "@bukalaris/db/schema";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { twoFactor as twoFactorPlugin } from "better-auth/plugins/two-factor";

export const RESET_TOKEN_TTL_SEC = 60 * 60;

/** Second-factor verification endpoints; a success on one of them marks the session as MFA-verified (D-21). */
// `get-totp-uri` returns the TOTP secret for the password alone: closed too, or a stolen password + session would mint codes forever
// (T-17 review P1). Enrolment reads the URI from the `/two-factor/enable` answer instead.
const CLOSED_OVER_HTTP = new Set(["/two-factor/disable", "/two-factor/generate-backup-codes", "/two-factor/get-totp-uri"]);
const MFA_METHOD = { "/two-factor/verify-totp": "totp", "/two-factor/verify-backup-code": "backup_code", "/two-factor/verify-otp": "otp" } as const;
const mfaVerifyKey = (userId: string) => `mfa-verify:${userId}`;

/**
 * One Better Auth instance per surface (T-70 slice 3, ADR-0008 §1, DOM-6): the Owner console, Seller Admin,
 * Affiliate portal and Buyer portal each have their own origin, secret and host-only `__Host-` cookie names,
 * chosen from the request HOST (never from a header, query or body value the browser sends). `local` is the
 * one-host path mode used on plain `localhost` (development, tests, M1 single-host deployment) and keeps the
 * legacy cookie names. A cookie from one surface is signed with another surface's secret and under another
 * name, so it can never open a session on a different surface.
 */
export type AuthSurface = "local" | "owner" | "seller" | "affiliate" | "buyer";
const SURFACES: readonly AuthSurface[] = ["local", "owner", "seller", "affiliate", "buyer"];

/** Auth surface served by `host`, or null when the host serves no sign-in surface (checkout, storefront, logs, apex, unknown). */
export function authSurfaceForHost(host: string | null, env: NodeJS.ProcessEnv = process.env): AuthSurface | null {
  // Platform surfaces are matched on the platform root only (ADR-0014): `owner.<store root>` is never a sign-in surface.
  const s = resolveHostSurface(host, hostRootsFromEnv(env));
  switch (s.kind) {
    case "local_path":
      return "local";
    case "owner":
    case "seller":
    case "affiliate":
    case "buyer":
      return s.kind;
    default:
      return null;
  }
}

/** Origin of a surface: the only origin its auth instance accepts for cookie-authenticated writes. */
export function authOrigin(surface: AuthSurface, env: NodeJS.ProcessEnv = process.env): string {
  const o = surfaceOriginsFromEnv(env);
  return { local: o.platformOrigin, owner: o.ownerOrigin, seller: o.appOrigin, affiliate: o.affiliateOrigin, buyer: o.buyerOrigin }[surface];
}

const ORIGIN_ENV: Record<Exclude<AuthSurface, "local">, string> = { owner: "OWNER_ORIGIN", seller: "APP_ORIGIN", affiliate: "AFFILIATE_ORIGIN", buyer: "BUYER_ORIGIN" };

/** Distinct secret per surface: an explicit `AUTH_SECRET_<SURFACE>`, else derived from the base secret by domain separation. */
export function surfaceSecret(surface: AuthSurface, env: NodeJS.ProcessEnv): string | undefined {
  const base = env.BETTER_AUTH_SECRET;
  if (surface === "local") return base;
  const explicit = env[`AUTH_SECRET_${surface.toUpperCase()}`];
  if (explicit) return explicit;
  return base ? createHmac("sha256", base).update(`bukalaris-auth-surface:${surface}`).digest("hex") : undefined;
}

/** Cookie names for a surface (`__Host-` in production, plain names over local HTTP). Secondary cookies share the surface name. */
function surfaceCookies(surface: Exclude<AuthSurface, "local">, prod: boolean) {
  const names = surfaceCookieNames(prod);
  const session = { owner: names.ownerSession, seller: names.sellerSession, affiliate: names.affiliateSession, buyer: names.buyerSession }[surface];
  const prefix = prod ? "__Host-" : "";
  const attributes = { secure: prod, path: "/" };
  const named = (suffix: string) => ({ name: `${prefix}bl_${surface}_${suffix}`, attributes });
  return {
    session_token: { name: session, attributes },
    session_data: named("sd"),
    account_data: named("ad"),
    dont_remember: named("dr"),
    two_factor: named("2fa"),
    trust_device: named("td"),
  };
}

function createAuth(surface: AuthSurface) {
  const mailer = dbMailer(db());
  const env = process.env;
  const prod = env.NODE_ENV === "production";
  // Fail closed: in production a host-mode surface needs its own configured origin. Falling back to another surface's
  // origin would make its sign-in accept the wrong Origin and build links on the wrong host (DEPLOY-COOLIFY, DOM-5).
  if (prod && surface !== "local" && !env[ORIGIN_ENV[surface]]) throw new Error(`${ORIGIN_ENV[surface]} is required in production for the ${surface} surface`);
  // T-124: Better Auth 1.7.7 reads `options.secrets ?? BETTER_AUTH_SECRETS` before `secret` (context/create-context.mjs) and then
  // signs and encrypts with its first entry, so the variable would give every surface the same secret and undo the
  // per-surface separation above. Refuse it instead of silently sharing one secret.
  if (env.BETTER_AUTH_SECRETS) throw new Error("BETTER_AUTH_SECRETS is not supported: it would replace the per-surface auth secrets");
  const origin = authOrigin(surface, env);
  return betterAuth({
    appName: "Bukalaris",
    baseURL: origin,
    secret: surfaceSecret(surface, env),
    // An allowlist of exactly this surface's origin (never a wildcard): Better Auth refuses a cookie-authenticated
    // write whose Origin is anything else. The route handler adds the Sec-Fetch-Site and no-Origin checks.
    trustedOrigins: [origin],
    database: drizzleAdapter(db(), { provider: "pg", schema: { user, session, account, verification, twoFactor } }),
    emailAndPassword: {
      enabled: true,
      // Accounts are provisioned by the platform (seed / invitation); no public signup (IAM named boundary).
      disableSignUp: true,
      // AU-02 recovery: the HTTP route answers identically for unknown e-mails (verified in 1.7.30 password.mjs; unchanged since 1.7.7).
      resetPasswordTokenExpiresIn: RESET_TOKEN_TTL_SEC,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user: u, url }) => {
        await mailer.send({
          to: u.email,
          subject: "Atur ulang kata sandi Bukalaris",
          oneTime: { purpose: "recovery", expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_SEC * 1000) },
          text: [
            `Halo ${u.name},`,
            `Buka tautan berikut untuk mengatur ulang kata sandi Anda (berlaku ${RESET_TOKEN_TTL_SEC / 60} menit, sekali pakai):`,
            url,
            "Abaikan email ini jika Anda tidak memintanya.",
          ].join("\n"),
        });
      },
      onPasswordReset: async ({ user: u }) => {
        // Account-level audit row (no store): only the platform pool may write audit_log outside a store context.
        await platformDb().insert(auditLog).values({ actorUserId: u.id, action: "password.reset" });
      },
    },
    telemetry: { enabled: false },
    // T-83 RL-LOGIN: Better Auth's own rules (sign-in 3/10 s, reset 3/60 s, two-factor 3/10 s, default 100/10 s) are kept;
    // only the counter moves from per-process memory to the shared Postgres counter, so every instance and restart
    // enforces one budget per surface and client IP. A failing counter refuses (429), never bypasses.
    rateLimit: {
      customStorage: authRateLimitStorage(db, surface, (err) =>
        console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "auth_rate_limit_store_failed", surface, error: sanitizeError(err) })),
      ),
    },
    // The client IP for that key comes from the ONE header the hosting topology trusts (CLIENT_IP_HEADER, D-23), the same
    // choice as the checkout counters; without it Better Auth would trust a single client-supplied x-forwarded-for value.
    advanced: {
      // `__Host-` needs Secure + no Domain + Path=/. Better Auth would prepend `__Secure-` itself, so the prefix is
      // written into each explicit cookie name instead (production only; plain names over local HTTP).
      ...(surface === "local" ? {} : { useSecureCookies: false, cookies: surfaceCookies(surface, prod) }),
      ipAddress: { ipAddressHeaders: [clientIpHeader(env)] },
    },
    // T-63: an identity the Owner console suspended gets no new session on any surface (existing sessions are deleted at suspension).
    databaseHooks: { session: { create: { before: async (s) => ((await resolveUserSuspended(db(), s.userId)) ? false : undefined) } } },
    hooks: {
      // T-17: regenerating backup codes and switching MFA off need the password AND a current second factor, which only the AU-05 server
      // actions check (`(identity)/account/security/actions.ts`, calling `auth.api` without a request). Over HTTP these native routes, which
      // ask for the password alone, answer not-found. Matched on the resolved endpoint path, so no URL spelling reaches them.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.request && CLOSED_OVER_HTTP.has(ctx.path)) throw new APIError("NOT_FOUND");
        // T-129 (D-59): no trusted devices; every sign-in of an account with MFA asks for a code. Better Auth issues the 30-day
        // trust cookie only when a verify request asks for it (`trustDevice`); our forms never do, so a request that asks is refused.
        if ((ctx.body as { trustDevice?: unknown } | undefined)?.trustDevice)
          throw new APIError("BAD_REQUEST", { code: "TRUST_DEVICE_DISABLED", message: "Perangkat tepercaya tidak tersedia." });
        // T-128 (D-60): a code checked over HTTP on a signed-in session (enrolment, step-up) counts against one budget per user,
        // so guesses sent from many addresses share it; a correct code gives its slot back (after hook). The sign-in code step
        // has no session yet: Better Auth limits each challenge to 5 attempts and locks the account after 10 failures.
        if (Object.hasOwn(MFA_METHOD, ctx.path)) {
          const signedIn = await getSessionFromCtx(ctx, { disableRefresh: true });
          // A server action (no HTTP request) checks a code only as a step-up. On an account whose enrolment is still pending,
          // Better Auth would complete the enrolment and replace the session under the running action; enrolment belongs to the
          // security page (AU-05), so the code is refused and the action shows its own "not active yet" message.
          if (!ctx.request && signedIn && (signedIn.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled !== true)
            throw new APIError("FORBIDDEN", { code: "MFA_NOT_ENABLED", message: "Verifikasi dua langkah belum aktif." });
          if (ctx.request && signedIn && (await hit(db(), mfaVerifyKey(signedIn.user.id), RL_MFA_VERIFY)).count > RL_MFA_VERIFY.limit)
            throw new APIError("TOO_MANY_REQUESTS", { code: "MFA_ATTEMPTS_EXCEEDED", message: "Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi." });
        }
      }),
      // D-21: MFA is bound to the session, not to `user.two_factor_enabled`. A verified code creates the session (sign-in)
      // or re-confirms it (enrolment, step-up); the Owner console accepts only sessions with this record (lib/context.ts).
      after: createAuthMiddleware(async (ctx) => {
        const method = (MFA_METHOD as Record<string, "totp" | "backup_code" | "otp">)[ctx.path];
        if (!method || isAPIError(ctx.context.returned)) return;
        const s = ctx.context.newSession ?? ctx.context.session;
        if (s) await recordSessionMfa(platformDb(), { sessionId: s.session.id, userId: s.user.id, method });
        // The session the request came with; none at the sign-in code step.
        const signedIn = ctx.context.session;
        if (!signedIn) return;
        // T-128 (D-60): enrolment replaces the session (Better Auth `replaceSession`). Every other session of the user ends here,
        // on the server and without a row limit; the enrolment page's own request is narrower and a tab closed too early skips it.
        const kept = ctx.context.newSession;
        if (kept && kept.session.id !== signedIn.session.id) await endOtherSessions(db(), signedIn.user.id, kept.session.id);
        // Only HTTP requests were counted (before hook): a correct code gives its slot back.
        if (ctx.request) await refundHit(db(), mfaVerifyKey(signedIn.user.id), RL_MFA_VERIFY);
      }),
    },
    plugins: [
      // IAM-9: platform operators must verify TOTP before /admin (enforced in lib/context.ts).
      twoFactorPlugin({ issuer: "Bukalaris" }),
      nextCookies(), // must stay last
    ],
  });
}

const instances: Partial<Record<AuthSurface, ReturnType<typeof createAuth>>> = {};
/** Lazy so `next build` needs neither DATABASE_URL nor BETTER_AUTH_SECRET. */
export function auth(surface: AuthSurface) {
  if (!SURFACES.includes(surface)) throw new Error(`unknown auth surface: ${surface}`);
  return (instances[surface] ??= createAuth(surface));
}

/** Auth instance for the request's host, or null when this host serves no sign-in surface. */
export function authForHost(host: string | null) {
  const surface = authSurfaceForHost(host);
  return surface ? { surface, auth: auth(surface), origin: authOrigin(surface) } : null;
}
