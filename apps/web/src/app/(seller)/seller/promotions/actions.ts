"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { parsePercentToBps } from "@/lib/affiliate";
import { sellerScope } from "@/lib/context";
import { userError, withUndo } from "@/lib/errors";
import { DomainError, jakartaInstant, saveFlashSale, savePromoHub, saveVoucher, setPromotionStatus } from "@bukalaris/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "../_run";

export type PromotionFormState = { error?: string; errors?: Record<string, string>; saved?: boolean; code?: string; values?: Record<string, string> };
export async function savePromotionAction(_previous: PromotionFormState, f: FormData): Promise<PromotionFormState> {
  try {
    await requirePortalCsrf(f);
  } catch (err) {
    return { error: userError(err) };
  }
  const scope = await sellerScope();
  const values = Object.fromEntries([...f.entries()].filter(([k]) => !k.startsWith("$ACTION_")).map(([k, v]) => [k, String(v)]));
  values.featuredCollectionIds = f.getAll("featuredCollectionIds").join(","); // one name, several ticks
  const n = (key: string) => Number(f.get(key) ?? 0);
  const optional = (key: string) => f.get(key) ? n(key) : null;
  const s = (key: string) => String(f.get(key) ?? "");
  try {
    const id = optional("id") ?? undefined;
    let code: string | undefined;
    if (s("type") === "voucher") {
      const voucher = await saveVoucher(scope, { code: s("code").trim() || undefined, kind: s("kind"), scope: s("scope"), productId: s("scope") === "product" ? optional("productId") : null, collectionId: s("scope") === "collection" ? optional("collectionId") : null, value: s("kind") === "percent" ? parsePercentToBps(s("value")) ?? 0 : n("value"), minPurchaseIdr: n("minPurchaseIdr"), maxDiscountIdr: optional("maxDiscountIdr"), usageLimit: optional("usageLimit"), buyerUsageLimit: optional("buyerUsageLimit"), startsAt: jakartaInstant(s("startsAt")), endsAt: jakartaInstant(s("endsAt")), status: s("status"), public: f.has("public") }, id);
      code = voucher.code;
    } else if (s("type") === "flash") {
      await saveFlashSale(scope, { title: s("title"), startsAt: jakartaInstant(s("startsAt")), endsAt: jakartaInstant(s("endsAt")), status: s("status"), items: f.getAll("variantId").map((v, i) => ({ variantId: Number(v), salePriceIdr: n(`salePriceIdr_${i}`), stockCap: optional(`stockCap_${i}`) })) }, id);
    } else if (s("type") === "hub") {
      await savePromoHub(scope, { enabled: f.has("enabled"), title: s("title"), subtitle: s("subtitle"), bannerMediaId: optional("bannerMediaId"), bannerCtaLabel: s("bannerCtaLabel"), bannerCtaHref: s("bannerCtaHref"), freeShipEnabled: f.has("freeShipEnabled"), freeShipThresholdIdr: n("freeShipThresholdIdr"), percentRounding: s("percentRounding"), featuredCollectionIds: f.getAll("featuredCollectionIds").map(Number) });
    } else return { error: "Jenis promo tidak valid.", values };
    revalidatePath("/seller/promotions", "layout");
    revalidatePath(`/s/${scope.storeSlug}/promo`);
    return { saved: true, ...(code ? { code } : {}) };
  } catch (err) {
    if (err instanceof z.ZodError) return { error: "Periksa aturan promo.", errors: Object.fromEntries(err.issues.map((i) => [String(i.path[0]), i.message])), values };
    if (err instanceof DomainError && err.code === "voucher_code_taken") return { error: "Periksa aturan promo.", errors: { code: err.message }, values };
    return { error: userError(err), values };
  }
}

/** Nonaktifkan / Aktifkan in the row menu, back to the same tab and page of the list. */
export async function switchPromotionAction(kind: "voucher" | "flash", id: number, status: "active" | "disabled", back: string, f: FormData) {
  const list = kind === "flash" ? "/seller/promotions/flash-sales" : "/seller/promotions";
  const query = new URLSearchParams(typeof back === "string" && back.startsWith(`${list}?`) ? back.slice(list.length + 1) : "");
  for (const key of ["saved", "error"]) query.delete(key);
  const here = query.size ? `${list}?${query}` : list;
  await requirePortalCsrf(f, here);
  const scope = await sellerScope();
  const flash = kind === "flash";
  const done = status === "disabled" && scope.billing.writable
    ? withUndo({ message: `${flash ? "Flash sale" : "Voucher"} dinonaktifkan.`, kind: flash ? "flash.stop" : "voucher.stop", target: id, former: "active", left: "disabled", store: scope.storeId, back: here })
    : `${here}${query.size ? "&" : "?"}saved=1`;
  await run(here, () => done, async () => {
    const to = z.enum(["active", "disabled"]).parse(status);
    // A row that says "Aktif" and is not any more is refused, so "Urungkan" never starts one that was off already.
    await setPromotionStatus(scope, z.enum(["voucher", "flash"]).parse(kind), z.number().int().positive().parse(id), to, to === "active" ? "disabled" : "active");
    revalidatePath("/seller/promotions", "layout");
    revalidatePath(`/s/${scope.storeSlug}/promo`);
  });
}
