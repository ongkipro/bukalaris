import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withStore } from "../src/platform/tenant.ts";
import { auditLog, store } from "../src/schema.ts";
import { getStorefrontStore, getStoreSettings, saveStoreTheme, setStoreCustomTheme, updateStoreTemplate } from "../src/storefront/content.ts";
import { NO_CONTENT, offeredLook, templatesOf, THEMES } from "../src/storefront/theme.ts";
import { db, makeOperator, makeStore, platform } from "./helpers.ts";

type S = Awaited<ReturnType<typeof makeStore>>;
const give = (s: S, template: string | null, was: string | null = null) => setStoreCustomTheme(s.op, s.storeId, { template, was, reason: "Pesanan toko ini" });
const save = (s: S, template: "etalase" | "custom-a" | "custom-b", corner: "halus" | "bulat" = "bulat") =>
  saveStoreTheme(s.owner, { template, theme: "responsive", accent: "ink", look: offeredLook(template, { ...THEMES[template].look, corner }), content: { ...NO_CONTENT, announcement: "Halo" } }, null);
const row = async (s: S) => (await platform.select({ template: store.template, custom: store.customTemplate }).from(store).where(eq(store.id, s.storeId)))[0];
const cause = (p: Promise<unknown>) => p.then(() => "ok", (e) => String(e.cause?.message ?? e.message));

describe("D-120: a custom theme belongs to one store", () => {
  it("a store without it neither sees nor saves it; the store that has it does", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    await give(a, "custom-a");
    expect(templatesOf((await getStoreSettings(a.owner)).customTemplate)).toEqual(["etalase", "minimalis", "galeri", "custom-a"]);
    expect(templatesOf((await getStoreSettings(b.owner)).customTemplate)).toEqual(["etalase", "minimalis", "galeri"]);
    expect(await row(a)).toEqual({ template: "etalase", custom: "custom-a" }); // giving only offers it

    await save(a, "custom-a");
    expect(await getStorefrontStore(a.sf)).toMatchObject({ template: "custom-a", look: { corner: "bulat" }, content: { announcement: "Halo" } });

    for (const refused of [() => save(b, "custom-a"), () => save(a, "custom-b"), () => updateStoreTemplate(b.owner, { template: "custom-a" })]) await expect(refused()).rejects.toMatchObject({ code: "not_found" });
    expect(await row(b)).toEqual({ template: "etalase", custom: null });
  });

  it("the database holds the same rule, and the app role cannot give a store a custom theme", async () => {
    const s = await makeStore("toko-a");
    const asApp = (set: Partial<typeof store.$inferInsert>) => cause(withStore(db, s.storeId, (tx) => tx.update(store).set(set).where(eq(store.id, s.storeId))));
    expect(await asApp({ template: "custom-a" })).toContain("store_template_chk");
    expect(await asApp({ customTemplate: "custom-a" })).toContain("permission denied");
    await give(s, "custom-b");
    expect(await asApp({ template: "custom-a" })).toContain("store_template_chk");
    expect(await asApp({ template: "custom-b" })).toBe("ok");
  });

  it("taking it back returns the store to Etalase and keeps its settings, so giving it again brings the look back", async () => {
    const s = await makeStore("toko-a");
    await give(s, "custom-a");
    await save(s, "custom-a");
    await give(s, null, "custom-a");
    expect(await getStorefrontStore(s.sf)).toMatchObject({ template: "etalase", look: THEMES.etalase.look, content: { announcement: "Halo" } });
    await give(s, "custom-a");
    await updateStoreTemplate(s.owner, { template: "custom-a" });
    expect(await getStorefrontStore(s.sf)).toMatchObject({ template: "custom-a", look: { corner: "bulat" } });

    // A theme of its own choice stays when the custom one goes.
    await save(s, "etalase", "halus");
    await updateStoreTemplate(s.owner, { template: "minimalis" });
    await give(s, null, "custom-a");
    expect(await row(s)).toEqual({ template: "minimalis", custom: null });
  });

  it("asks for the capability and a reason, refuses a change over another person's, and leaves an audit row", async () => {
    const s = await makeStore("toko-a");
    await expect(setStoreCustomTheme(await makeOperator(["tenants.read"]), s.storeId, { template: "custom-a", was: null, reason: "Pesanan toko ini" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(setStoreCustomTheme(s.op, s.storeId, { template: "custom-a", was: null, reason: "x" })).rejects.toThrow();
    await expect(give(s, "etalase")).rejects.toThrow();
    await expect(give(s, null)).rejects.toMatchObject({ code: "invalid" });
    await give(s, "custom-a");
    await expect(give(s, "custom-b")).rejects.toMatchObject({ code: "conflict" }); // the form still showed "none"
    expect(await row(s)).toEqual({ template: "etalase", custom: "custom-a" });
    const audit = await platform.select().from(auditLog).where(and(eq(auditLog.storeId, s.storeId), eq(auditLog.action, "store.custom_theme")));
    expect(audit).toHaveLength(1);
  });
});
