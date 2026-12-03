import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  assertExpectedDatabaseIdentity,
  createDb,
  DatabaseIdentityError,
  findDatabaseIdentityError,
  isDbIdentityVerified,
  verifyDbIdentity,
} from "../src/client.ts";
import { localRoleUrl } from "../src/local-roles.ts";
import { admin } from "./helpers.ts";

// Runtime database role identity proof (SEC-25, ADR-0005, T-76).
// Real PostgreSQL tests against the disposable *_test database:
//   - bukalaris_app (NOBYPASSRLS, non-superuser) and bukalaris_platform (BYPASSRLS per ADR-0005, non-superuser) pass
//   - bukalaris_owner, superuser, a BYPASSRLS scratch role, and swapped roles are refused before any query runs
//   - error messages always name the environment variable and never include the connection URL or password
//   - the real outbox worker subprocess refuses an owner URL and succeeds with the platform URL

const adminUrl = process.env.TEST_DATABASE_URL!;
const ownerUrl = localRoleUrl(adminUrl, "bukalaris_owner");
const appUrl = localRoleUrl(adminUrl, "bukalaris_app");
const platformUrl = localRoleUrl(adminUrl, "bukalaris_platform");
const DB_ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCRATCH_ROLE = "bukalaris_t76_bypass_scratch";
const SCRATCH_PASS = "t76-scratch-secret-pass-987654";

function urlWithRole(base: string, role: string, password: string): string {
  const u = new URL(base);
  u.username = role;
  u.password = password;
  return u.toString();
}

function assertNoUrlLeak(msg: string, ...urls: string[]) {
  expect(msg).not.toMatch(/postgres(ql)?:\/\//i);
  for (const raw of urls) {
    const u = new URL(raw);
    expect(msg).not.toContain(raw);
    if (u.password && u.password !== u.username) expect(msg).not.toContain(u.password);
    expect(msg).not.toContain(`@${u.host}`);
  }
}

describe("runtime database identity proof (SEC-25, T-76)", () => {
  afterAll(async () => {
    await admin.execute(sql.raw(`drop role if exists "${SCRATCH_ROLE}"`));
  });

  it("pure policy check enforces role name, matching session_user, non-superuser, and NOBYPASSRLS for bukalaris_app", () => {
    expect(() =>
      assertExpectedDatabaseIdentity({ role: "bukalaris_app", sessionRole: "bukalaris_app", isSuperuser: false, hasBypassRls: false }, "bukalaris_app", "DATABASE_URL"),
    ).not.toThrow();
    expect(() =>
      assertExpectedDatabaseIdentity({ role: "bukalaris_platform", sessionRole: "bukalaris_platform", isSuperuser: false, hasBypassRls: true }, "bukalaris_platform", "PLATFORM_DATABASE_URL"),
    ).not.toThrow();

    // SET ROLE masquerading: session_user is still superuser/owner even if current_user matches.
    expect(() =>
      assertExpectedDatabaseIdentity({ role: "bukalaris_app", sessionRole: "bukalaris_owner", isSuperuser: false, hasBypassRls: false }, "bukalaris_app", "DATABASE_URL"),
    ).toThrow(/DATABASE_URL.*session_user "bukalaris_owner"/);

    // Even a role named bukalaris_app that gained BYPASSRLS or SUPERUSER is refused.
    expect(() =>
      assertExpectedDatabaseIdentity({ role: "bukalaris_app", sessionRole: "bukalaris_app", isSuperuser: false, hasBypassRls: true }, "bukalaris_app", "DATABASE_URL"),
    ).toThrow(/DATABASE_URL.*BYPASSRLS/);
    expect(() =>
      assertExpectedDatabaseIdentity({ role: "bukalaris_app", sessionRole: "bukalaris_app", isSuperuser: true, hasBypassRls: false }, "bukalaris_app", "DATABASE_URL"),
    ).toThrow(/DATABASE_URL.*superuser/);
    expect(() =>
      assertExpectedDatabaseIdentity({ role: "bukalaris_platform", sessionRole: "bukalaris_platform", isSuperuser: true, hasBypassRls: true }, "bukalaris_platform", "PLATFORM_DATABASE_URL"),
    ).toThrow(/PLATFORM_DATABASE_URL.*superuser/);
    expect(() =>
      assertExpectedDatabaseIdentity({ role: "bukalaris_platform", sessionRole: "bukalaris_platform", isSuperuser: false, hasBypassRls: false }, "bukalaris_platform", "PLATFORM_DATABASE_URL"),
    ).toThrow(/PLATFORM_DATABASE_URL.*lacks expected BYPASSRLS/);

    // Cross-chunk branded error recognition (e.g. Turbopack instrumentation vs route chunks sharing globalThis pools).
    const crossChunkErr = Object.assign(new Error("DATABASE_URL database identity proof failed: synthetic cross-chunk"), {
      [Symbol.for("bukalaris.db.DatabaseIdentityError")]: true,
      envVar: "DATABASE_URL",
    });
    expect(findDatabaseIdentityError(new Error("wrapped", { cause: crossChunkErr }))).toBe(crossChunkErr);
  });

  it("refuses a privileged login masquerading as bukalaris_app via startup SET ROLE option", async () => {
    const spoofed = new URL(adminUrl);
    spoofed.searchParams.set("options", "-c role=bukalaris_app");
    const spoofPool = createDb(spoofed.toString(), "DATABASE_URL", { expectedRole: "bukalaris_app" });
    try {
      let caught: unknown;
      try {
        await verifyDbIdentity(spoofPool);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(DatabaseIdentityError);
      expect((caught as Error).message).toContain("DATABASE_URL");
      expect((caught as Error).message).toContain("session_user");
      assertNoUrlLeak((caught as Error).message, spoofed.toString());
    } finally {
      await spoofPool.$client.end().catch(() => {});
    }
  });

  it("accepts the real bukalaris_app and bukalaris_platform roles and caches the proof once per pool", async () => {
    const appPool = createDb(appUrl, "DATABASE_URL", { expectedRole: "bukalaris_app" });
    const platPool = createDb(platformUrl, "PLATFORM_DATABASE_URL", { expectedRole: "bukalaris_platform" });
    try {
      expect(isDbIdentityVerified(appPool)).toBe(false);
      expect(isDbIdentityVerified(platPool)).toBe(false);

      // First query automatically triggers the one-time proof before executing.
      const appRows = (await appPool.execute(sql`select current_user as u`)) as unknown as { u: string }[];
      expect(appRows[0]?.u).toBe("bukalaris_app");
      expect(isDbIdentityVerified(appPool)).toBe(true);

      await verifyDbIdentity(platPool);
      expect(isDbIdentityVerified(platPool)).toBe(true);
      const platRows = (await platPool.execute(sql`select current_user as u`)) as unknown as { u: string }[];
      expect(platRows[0]?.u).toBe("bukalaris_platform");
    } finally {
      await Promise.all([appPool.$client.end(), platPool.$client.end()]);
    }
  });

  it("refuses the owner URL on both app and platform pools, names the env var, and never leaks the URL", async () => {
    const badApp = createDb(ownerUrl, "DATABASE_URL", { expectedRole: "bukalaris_app" });
    const badPlat = createDb(ownerUrl, "PLATFORM_DATABASE_URL", { expectedRole: "bukalaris_platform" });
    try {
      let appErr: unknown;
      try {
        await badApp.execute(sql`select 1`);
      } catch (err) {
        appErr = err;
      }
      const idAppErr = findDatabaseIdentityError(appErr);
      expect(idAppErr).toBeInstanceOf(DatabaseIdentityError);
      expect(idAppErr!.envVar).toBe("DATABASE_URL");
      expect(idAppErr!.message).toContain("DATABASE_URL");
      expect(idAppErr!.message).toContain("BYPASSRLS");
      assertNoUrlLeak(idAppErr!.message, ownerUrl);
      expect(isDbIdentityVerified(badApp)).toBe(false);

      // Pool stays permanently refused on subsequent queries without executing SQL.
      await expect(verifyDbIdentity(badApp)).rejects.toBeInstanceOf(DatabaseIdentityError);

      let platErr: unknown;
      try {
        await badPlat.execute(sql`select 1`);
      } catch (err) {
        platErr = err;
      }
      const idPlatErr = findDatabaseIdentityError(platErr);
      expect(idPlatErr).toBeInstanceOf(DatabaseIdentityError);
      expect(idPlatErr!.envVar).toBe("PLATFORM_DATABASE_URL");
      expect(idPlatErr!.message).toContain("PLATFORM_DATABASE_URL");
      expect(idPlatErr!.message).toContain("bukalaris_owner");
      assertNoUrlLeak(idPlatErr!.message, ownerUrl);
      expect(isDbIdentityVerified(badPlat)).toBe(false);
    } finally {
      await Promise.all([badApp.$client.end().catch(() => {}), badPlat.$client.end().catch(() => {})]);
    }
  });

  it("refuses a superuser URL on both pools without leaking credentials", async () => {
    const superApp = createDb(adminUrl, "DATABASE_URL", { expectedRole: "bukalaris_app" });
    const superPlat = createDb(adminUrl, "PLATFORM_DATABASE_URL", { expectedRole: "bukalaris_platform" });
    try {
      for (const [pool, envVar] of [
        [superApp, "DATABASE_URL"],
        [superPlat, "PLATFORM_DATABASE_URL"],
      ] as const) {
        let caught: unknown;
        try {
          await verifyDbIdentity(pool);
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(DatabaseIdentityError);
        expect((caught as DatabaseIdentityError).isSuperuser).toBe(true);
        expect((caught as Error).message).toContain(envVar);
        expect((caught as Error).message).toContain("superuser");
        assertNoUrlLeak((caught as Error).message, adminUrl);
        expect(isDbIdentityVerified(pool)).toBe(false);
      }
    } finally {
      await Promise.all([superApp.$client.end().catch(() => {}), superPlat.$client.end().catch(() => {})]);
    }
  });

  it("refuses a BYPASSRLS scratch role on both pools and swapped roles", async () => {
    await admin.execute(sql.raw(`drop role if exists "${SCRATCH_ROLE}"`));
    await admin.execute(sql.raw(`create role "${SCRATCH_ROLE}" login bypassrls password '${SCRATCH_PASS}'`));
    const scratchUrl = urlWithRole(adminUrl, SCRATCH_ROLE, SCRATCH_PASS);
    const scratchApp = createDb(scratchUrl, "DATABASE_URL", { expectedRole: "bukalaris_app" });
    const scratchPlat = createDb(scratchUrl, "PLATFORM_DATABASE_URL", { expectedRole: "bukalaris_platform" });
    const swappedApp = createDb(platformUrl, "DATABASE_URL", { expectedRole: "bukalaris_app" });
    const swappedPlat = createDb(appUrl, "PLATFORM_DATABASE_URL", { expectedRole: "bukalaris_platform" });
    try {
      // Scratch BYPASSRLS role refused for DATABASE_URL (and its secret password never leaks).
      let err1: unknown;
      try {
        await scratchApp.transaction(async (tx) => tx.execute(sql`select 1`));
      } catch (e) {
        err1 = e;
      }
      expect(err1).toBeInstanceOf(DatabaseIdentityError);
      expect((err1 as Error).message).toContain("DATABASE_URL");
      expect((err1 as Error).message).toContain("BYPASSRLS");
      assertNoUrlLeak((err1 as Error).message, scratchUrl);

      // Scratch BYPASSRLS role refused for PLATFORM_DATABASE_URL.
      let err2: unknown;
      try {
        await verifyDbIdentity(scratchPlat);
      } catch (e) {
        err2 = e;
      }
      expect(err2).toBeInstanceOf(DatabaseIdentityError);
      expect((err2 as Error).message).toContain("PLATFORM_DATABASE_URL");
      assertNoUrlLeak((err2 as Error).message, scratchUrl);

      // Cross-role swaps refused.
      await expect(verifyDbIdentity(swappedApp)).rejects.toMatchObject({ name: "DatabaseIdentityError", envVar: "DATABASE_URL" });
      await expect(verifyDbIdentity(swappedPlat)).rejects.toMatchObject({ name: "DatabaseIdentityError", envVar: "PLATFORM_DATABASE_URL" });
    } finally {
      await Promise.all([
        scratchApp.$client.end().catch(() => {}),
        scratchPlat.$client.end().catch(() => {}),
        swappedApp.$client.end().catch(() => {}),
        swappedPlat.$client.end().catch(() => {}),
      ]);
      await admin.execute(sql.raw(`drop role if exists "${SCRATCH_ROLE}"`));
    }
  });

  it("leaves a pool unverified on transient connectivity failure so readiness stays 503", async () => {
    const unreachable = createDb("postgres://bukalaris_app:secretpass@127.0.0.1:1/nope", "DATABASE_URL", { expectedRole: "bukalaris_app" });
    try {
      let caught: unknown;
      try {
        await verifyDbIdentity(unreachable);
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeDefined();
      expect(caught).not.toBeInstanceOf(DatabaseIdentityError);
      expect(isDbIdentityVerified(unreachable)).toBe(false);
    } finally {
      await unreachable.$client.end().catch(() => {});
    }
  });

  it("outbox worker refuses owner URL at boot without starting, and runs cleanly as bukalaris_platform", () => {
    const baseEnv = {
      ...process.env,
      NODE_ENV: "test",
      MAIL_MODE: "local",
      BETTER_AUTH_URL: "http://localhost:3100",
      ORDER_LINK_SECRET: "t76-test-order-link-secret-0123456789abcdef",
      KEYRING_BUYER_FINGERPRINT: "t76:dDc2LWJ1eWVyLWZpbmdlcnByaW50LWtleS0wMTIzNDU2Nw==",
      INTEGRATION_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64"),
    };

    const bad = spawnSync("node", ["src/worker.ts", "--once"], {
      cwd: DB_ROOT,
      env: { ...baseEnv, PLATFORM_DATABASE_URL: ownerUrl },
      encoding: "utf8",
      timeout: 15_000,
    });
    expect(bad.status).not.toBe(0);
    const combinedBad = `${bad.stdout}\n${bad.stderr}`;
    expect(combinedBad).toContain("db_identity_failed");
    expect(combinedBad).toContain("PLATFORM_DATABASE_URL");
    expect(combinedBad).not.toContain('"event":"started"');
    assertNoUrlLeak(combinedBad, ownerUrl);

    const good = spawnSync("node", ["src/worker.ts", "--once"], {
      cwd: DB_ROOT,
      env: { ...baseEnv, PLATFORM_DATABASE_URL: platformUrl },
      encoding: "utf8",
      timeout: 15_000,
    });
    expect(good.status).toBe(0);
    expect(good.stdout).toContain('"event":"started"');
    expect(good.stdout).toContain('"event":"stopped"');
  });
});
