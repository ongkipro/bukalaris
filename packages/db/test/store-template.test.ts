import { and, asc, eq, like } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { auditLog, membership, product, store, TEMPLATES } from "../src/schema.ts";
import { savePromoHub } from "../src/promotions/manage.ts";
import { storefrontBanner } from "../src/promotions/storefront.ts";
import {
  addProductMedia,
  getStorefrontStore,
  getStoreSettings,
  updateStoreLook,
  updateStoreProfile,
  updateStoreSettings,
  updateStoreTemplate,
} from "../src/storefront/content.ts";
import { withStore } from "../src/platform/tenant.ts";
import { db, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { image } from "./images.ts";

describe("storefront theme (etalase | minimalis | galeri)", () => {
  it("defaults to etalase, owner may change and audit records it, staff is refused, invalid values fail in service and database, other store stays untouched", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");

    expect(TEMPLATES).toEqual(["etalase", "minimalis", "galeri"]);
    expect(await getStoreSettings(a.owner)).toMatchObject({ template: "etalase", theme: "responsive" });
    expect(await getStorefrontStore(a.sf)).toMatchObject({ template: "etalase", theme: "responsive" });

    // Owner changes template to minimalis and back to etalase.
    await updateStoreTemplate(a.owner, { template: "minimalis" });
    expect(await getStoreSettings(a.owner)).toMatchObject({ template: "minimalis", theme: "responsive", accent: "ink" });
    expect(await getStorefrontStore(a.sf)).toMatchObject({ template: "minimalis", theme: "responsive" });

    // Other store is untouched.
    expect(await getStorefrontStore(b.sf)).toMatchObject({ template: "etalase" });
    expect(await getStoreSettings(b.owner)).toMatchObject({ template: "etalase" });

    // Profile and look updates preserve the chosen template.
    await updateStoreProfile(a.owner, { name: "Toko Butik A", description: "Katalog pilihan.", whatsapp: "", publicAddress: "", publicCity: "", publicEmail: "", instagram: "", tiktok: "" });
    await updateStoreLook(a.owner, { theme: "mobile", accent: "teal" });
    expect(await getStorefrontStore(a.sf)).toMatchObject({ template: "minimalis", theme: "mobile", accent: "teal" });

    // Staff is refused; template stays unchanged.
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: a.storeId, userId: staffId, role: "staff" });
    const staff = await seller(staffId);
    await expect(updateStoreTemplate(staff, { template: "etalase" })).rejects.toMatchObject({ code: "forbidden" });
    expect(await getStorefrontStore(a.sf)).toMatchObject({ template: "minimalis" });

    // Invalid value refused by Zod and by the database check constraint.
    await expect(updateStoreTemplate(a.owner, { template: "butik" })).rejects.toBeInstanceOf(ZodError);
    await expect(updateStoreSettings(a.owner, { name: "Toko A", template: "butik" })).rejects.toBeInstanceOf(ZodError);
    await expect(platform.update(store).set({ template: "butik" as never }).where(eq(store.id, a.storeId))).rejects.toMatchObject({
      cause: { constraint_name: "store_template_chk" },
    });
    expect(await getStorefrontStore(a.sf)).toMatchObject({ template: "minimalis" });

    // RLS prevents cross-store UPDATE on template even via raw app-role query.
    expect(await withStore(db, a.storeId, (tx) => tx.update(store).set({ template: "minimalis" }).where(eq(store.id, b.storeId)).returning({ id: store.id }))).toEqual([]);
    expect(await getStorefrontStore(b.sf)).toMatchObject({ template: "etalase" });

    // Switch back to etalase and verify both audit entries.
    await updateStoreTemplate(a.owner, { template: "etalase" });
    expect(await getStorefrontStore(a.sf)).toMatchObject({ template: "etalase" });
    const audit = await platform
      .select({ action: auditLog.action, actorUserId: auditLog.actorUserId })
      .from(auditLog)
      .where(and(eq(auditLog.storeId, a.storeId), like(auditLog.action, "store.template:%")))
      .orderBy(asc(auditLog.id));
    expect(audit).toEqual([
      { action: "store.template:minimalis", actorUserId: a.ownerId },
      { action: "store.template:etalase", actorUserId: a.ownerId },
    ]);
  });

  it("storefrontBanner returns the enabled promo hub banner for an active product only and stays store-scoped", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");

    expect(await storefrontBanner(a.sf)).toBeNull();

    const { id: mediaId } = await addProductMedia(a.owner, a.productId, await image(1200, 600), "Banner promo koleksi baru");
    // Disabled promo hub returns null even with a banner image set.
    await savePromoHub(a.owner, {
      enabled: false,
      title: "Koleksi Akhir Tahun",
      subtitle: "Potongan terbatas untuk pilihan kain tenun.",
      bannerMediaId: mediaId,
      bannerCtaLabel: "Lihat produk",
      bannerCtaHref: "/collections/baru",
      freeShipEnabled: false,
      freeShipThresholdIdr: 0,
      percentRounding: "floor",
      featuredCollectionIds: [],
    });
    expect(await storefrontBanner(a.sf)).toBeNull();

    // Enabled promo hub returns the banner for store A only.
    await savePromoHub(a.owner, {
      enabled: true,
      title: "Koleksi Akhir Tahun",
      subtitle: "Potongan terbatas untuk pilihan kain tenun.",
      bannerMediaId: mediaId,
      bannerCtaLabel: "Lihat produk",
      bannerCtaHref: "/collections/baru",
      freeShipEnabled: false,
      freeShipThresholdIdr: 0,
      percentRounding: "floor",
      featuredCollectionIds: [],
    });
    expect(await storefrontBanner(a.sf)).toEqual({
      title: "Koleksi Akhir Tahun",
      subtitle: "Potongan terbatas untuk pilihan kain tenun.",
      ctaLabel: "Lihat produk",
      ctaHref: "/collections/baru",
      productId: a.productId,
      image: { id: mediaId, alt: "Banner promo koleksi baru", width: 1200, height: 600 },
    });
    expect(await storefrontBanner(b.sf)).toBeNull();

    // A banner image whose product is no longer active is not served publicly, so storefrontBanner returns null.
    await platform.update(product).set({ status: "draft" }).where(eq(product.id, a.productId));
    expect(await storefrontBanner(a.sf)).toBeNull();
  });
});
