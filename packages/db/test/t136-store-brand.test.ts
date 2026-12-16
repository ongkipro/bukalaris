import { and, asc, eq, like, sql } from "drizzle-orm";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { ACCENTS, auditLog, cart, membership, store } from "../src/schema.ts";
import { pgCode } from "../src/ops/capabilities.ts";
import { getStorefrontStore, getStoreSettings, logoRef, removeStoreLogo, setStoreLogo, STORE_BUSY, updateStoreSettings } from "../src/storefront/content.ts";
import { LP_ACCENTS } from "../src/storefront/landing.ts";
import { mediaFile, mediaFileKeys } from "../src/storefront/media-variants.ts";
import { admin, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { image, pngHeader } from "./images.ts";

type Files = { key: string; bytes: Uint8Array }[];
const keysOf = (files: Files) => files.map((f) => f.key);
/** Backends of this database waiting on a lock in a statement that matches `re` (as the superuser, who sees every role's wait). */
const waitingIn = async (re: string) =>
  Number((await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query ~* ${re}`))[0]!.n);

describe("T-136: store brand tokens (UI-1, D-69)", () => {
  it("the owner picks an accent from the landing palette; staff may not; a value outside it is refused by the service and by the database", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    expect(await getStorefrontStore(a.sf)).toMatchObject({ accent: "ink", logo: null });
    await updateStoreSettings(a.owner, { name: "Toko A", theme: "responsive", accent: "teal" });
    expect(await getStorefrontStore(a.sf)).toMatchObject({ accent: "teal", theme: "responsive" });
    expect(await getStoreSettings(a.owner)).toMatchObject({ accent: "teal", logo: null });
    expect(await getStorefrontStore(b.sf)).toMatchObject({ accent: "ink" });

    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: a.storeId, userId: staffId, role: "staff" });
    await expect(updateStoreSettings(await seller(staffId), { name: "Toko A", accent: "rose" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(updateStoreSettings(a.owner, { name: "Toko A", accent: "neon" }), "the service refuses it before the database").rejects.toBeInstanceOf(ZodError);
    await expect(platform.update(store).set({ accent: "neon" as never }).where(eq(store.id, a.storeId))).rejects.toMatchObject({ cause: { constraint_name: "store_accent_chk" } });
    expect(await getStorefrontStore(a.sf)).toMatchObject({ accent: "teal" });
    // One palette: a landing page and its store offer the same names.
    expect(LP_ACCENTS).toBe(ACCENTS);
  });

  it("every accent but ink has a measured token block in the stylesheet, and ink has none (its tokens are the buyer tokens)", () => {
    const css = readFileSync(new URL("../../../apps/web/src/app/globals.css", import.meta.url), "utf8");
    for (const a of ACCENTS.filter((x) => x !== "ink")) expect(css, a).toMatch(new RegExp(`\\[data-store-accent="${a}"\\] \\{[^}]*--primary: #[0-9a-f]{6};[^}]*--primary-hover: #[0-9a-f]{6};[^}]*--ring: #[0-9a-f]{6};`));
    expect(css).not.toContain('[data-store-accent="ink"]');
    // Review nit: the pairs of D-69 item 3 are measured on every test run, for every accent block the stylesheet has (exit 1 on a failing pair).
    execFileSync(process.execPath, [fileURLToPath(new URL("../../../scripts/token-contrast.mjs", import.meta.url))], { stdio: "pipe" });
  });

  it("a logo is rendered under its own keys, a new one takes the next version and hands back the old files, and a removal keeps the version", async () => {
    const a = await makeStore("toko-a");
    const files: Files = [];
    const persist = async (f: Files) => void files.push(...f);
    const first = await setStoreLogo(a.owner, await image(800, 200), persist);
    expect(first).toEqual({ logo: { version: 1, width: 800, height: 200 }, stale: [] });
    expect(keysOf(files)).toEqual([`${a.storeId}/logo-1-320.webp`, `${a.storeId}/logo-1-640.webp`, `${a.storeId}/logo-1-800.webp`, `${a.storeId}/logo-1-800.jpg`]);
    expect(keysOf(files)).toEqual(mediaFileKeys(logoRef(a.storeId, first.logo)));
    expect(await getStorefrontStore(a.sf)).toMatchObject({ logo: first.logo });
    // What the logo route serves for each URL: one stored WebP width, or the JPEG; never a width that was not rendered.
    expect(mediaFile(logoRef(a.storeId, first.logo), "320")).toEqual({ key: `${a.storeId}/logo-1-320.webp`, mime: "image/webp" });
    expect(mediaFile(logoRef(a.storeId, first.logo), null)).toEqual({ key: `${a.storeId}/logo-1-800.jpg`, mime: "image/jpeg" });
    expect(mediaFile(logoRef(a.storeId, first.logo), "960")).toBeNull();

    files.length = 0;
    const second = await setStoreLogo(a.owner, await image(300, 300, "webp"), persist);
    expect(second.logo).toEqual({ version: 2, width: 300, height: 300 });
    expect(second.stale).toEqual(mediaFileKeys(logoRef(a.storeId, first.logo)));
    expect(keysOf(files)).toEqual([`${a.storeId}/logo-2-300.webp`, `${a.storeId}/logo-2-300.jpg`]);

    expect(await removeStoreLogo(a.owner)).toEqual(mediaFileKeys(logoRef(a.storeId, second.logo)));
    expect(await getStorefrontStore(a.sf)).toMatchObject({ logo: null });
    expect(await removeStoreLogo(a.owner)).toEqual([]);
    expect((await setStoreLogo(a.owner, await image(100, 50))).logo.version).toBe(3);

    const audit = await platform
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(and(eq(auditLog.storeId, a.storeId), like(auditLog.action, "store.logo:%")))
      .orderBy(asc(auditLog.id));
    expect(audit.map((r) => r.action)).toEqual(["store.logo:1", "store.logo:2", "store.logo:removed", "store.logo:3"]);
    // The database keeps width and height together, and a logo needs a version.
    await expect(platform.update(store).set({ logoHeight: null }).where(eq(store.id, a.storeId))).rejects.toMatchObject({ cause: { constraint_name: "store_logo_chk" } });
    await expect(platform.update(store).set({ logoVersion: 0 }).where(eq(store.id, a.storeId))).rejects.toMatchObject({ cause: { constraint_name: "store_logo_chk" } });
  });

  it("only the owner changes the logo; a file that is not a readable image is refused; a failed write keeps the logo buyers see", async () => {
    const a = await makeStore("toko-a");
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: a.storeId, userId: staffId, role: "staff" });
    const staff = await seller(staffId);
    await expect(setStoreLogo(staff, await image(200, 100))).rejects.toMatchObject({ code: "forbidden" });
    await expect(removeStoreLogo(staff)).rejects.toMatchObject({ code: "forbidden" });
    await expect(setStoreLogo(a.owner, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).rejects.toMatchObject({ code: "bad_type" });
    await expect(setStoreLogo(a.owner, pngHeader(100, 100))).rejects.toMatchObject({ code: "bad_image" });

    const kept = await setStoreLogo(a.owner, await image(200, 100));
    await expect(
      setStoreLogo(a.owner, await image(400, 100), async () => {
        throw new Error("disk full");
      }),
    ).rejects.toThrow("disk full");
    expect(await getStorefrontStore(a.sf)).toMatchObject({ logo: kept.logo });
    // The rolled-back attempt's version is taken again, which is why the app replaces a file left at that key (`writeLogo`).
    expect((await setStoreLogo(a.owner, await image(400, 100))).logo.version).toBe(kept.logo.version + 1);
  });

  /** A gate inside `persist`: `entered` resolves once the upload holds the store row, `release()` lets it go on. */
  function heldUpload() {
    let enter!: () => void;
    const entered = new Promise<void>((r) => (enter = r));
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    return { entered, release, persist: async () => (enter(), released) };
  }
  /** Rejects when `p` is still pending after `ms`: an unbounded lock wait fails the test instead of hanging it with the lock held. */
  const within = <T,>(ms: number, p: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`still waiting after ${ms} ms`)), ms)));
    return Promise.race([p, late]).finally(() => clearTimeout(timer));
  };
  /** True while another transaction holds the store row against a writer (NOWAIT answers at once, 55P03). */
  const storeHeld = (storeId: number) =>
    admin.execute(sql`select 1 from store where id = ${storeId} for no key update nowait`).then(
      () => false,
      (err: unknown) => {
        if (pgCode(err) === "55P03") return true;
        throw err;
      },
    );

  it("a failed upload removes its own files while it still holds the store row (review finding 1)", async () => {
    const a = await makeStore("toko-a");
    const seen: { keys: string[]; held: boolean }[] = [];
    await expect(
      setStoreLogo(
        a.owner,
        await image(400, 100),
        async () => {
          throw new Error("disk full");
        },
        async (keys) => void seen.push({ keys, held: await storeHeld(a.storeId) }),
      ),
    ).rejects.toThrow("disk full");
    // Removed before the rollback let the row go: an upload that takes version 1 next cannot have written yet.
    expect(seen).toEqual([{ keys: mediaFileKeys(logoRef(a.storeId, { version: 1, width: 400, height: 100 })), held: true }]);
    expect(await getStorefrontStore(a.sf)).toMatchObject({ logo: null });
  });

  it("an upload holds the store row without blocking the store's new rows, whose foreign-key checks share it (review finding 2)", async () => {
    const a = await makeStore("toko-a");
    const held = heldUpload();
    const upload = setStoreLogo(a.owner, await image(200, 100), held.persist);
    try {
      await held.entered;
      expect(await storeHeld(a.storeId), "the upload holds the row").toBe(true);
      // A buyer's new cart (like an order) checks its store key with FOR KEY SHARE, which FOR NO KEY UPDATE lets through.
      await admin.transaction(async (t) => {
        await t.execute(sql`set local lock_timeout = '2s'`);
        await t.insert(cart).values({ storeId: a.storeId });
      });
    } finally {
      held.release();
      await Promise.allSettled([upload]);
    }
    expect((await upload).logo.version).toBe(1);
  });

  it("an upload, a removal or a settings save waits at most 5 s behind an order that holds the store, then answers busy (review finding 2)", async () => {
    const a = await makeStore("toko-a");
    await setStoreLogo(a.owner, await image(200, 100));
    // An order transaction holds the store row shared while it is placed (`placeOrder`).
    let holding!: () => void;
    const held = new Promise<void>((r) => (holding = r));
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    const order = admin.transaction(async (t) => {
      await t.execute(sql`select 1 from store where id = ${a.storeId} for share`);
      holding();
      await released;
    });
    try {
      await held;
      const bytes = await image(300, 100);
      const started = Date.now();
      await expect(within(8_000, setStoreLogo(a.owner, bytes))).rejects.toMatchObject({ code: "busy", message: STORE_BUSY });
      expect(Date.now() - started, "it waited for the order first").toBeGreaterThanOrEqual(4_500);
      await expect(within(8_000, removeStoreLogo(a.owner))).rejects.toMatchObject({ code: "busy" });
      await expect(within(8_000, updateStoreSettings(a.owner, { name: "Toko A", theme: "responsive", accent: "rose" }))).rejects.toMatchObject({ code: "busy" });
    } finally {
      release();
      await order;
    }
    expect(await getStoreSettings(a.owner)).toMatchObject({ accent: "ink", logo: { version: 1 } });
  }, 30_000);

  it("a second upload waits for the first to commit and takes the next version, so two uploads never write the same files", async () => {
    const a = await makeStore("toko-a");
    let entered!: () => void;
    const inPersist = new Promise<void>((r) => (entered = r));
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    const first = setStoreLogo(a.owner, await image(200, 100), async () => {
      entered();
      await released;
    });
    let second: ReturnType<typeof setStoreLogo> | undefined;
    try {
      await inPersist;
      second = setStoreLogo(a.owner, await image(300, 100));
      void second.catch(() => {});
      await vi.waitFor(async () => expect(await waitingIn('from "store" .*for no key update'), "the second upload waits for the first").toBe(1), { timeout: 5_000, interval: 20 });
    } finally {
      release();
      await Promise.allSettled([first, second]);
    }
    const x = await first;
    const y = await second!;
    expect([x.logo.version, y.logo.version]).toEqual([1, 2]);
    expect(y.stale).toEqual(mediaFileKeys(logoRef(a.storeId, x.logo)));
  });
});
