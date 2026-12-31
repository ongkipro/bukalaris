"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { userError } from "@/lib/errors";
import { unlinkMedia, writeLogo } from "@/lib/media";
import { can, getStoreSettings, templatesOf, saveStoreTheme, updateStoreTemplate } from "@bukalaris/db";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { run, text } from "../_run";
import { themeDraft, themeForm } from "./form.mts";
import { StorePreview } from "./store-preview";

const THEME = "/seller/theme";
const unlinkAll = async (keys: string[]) => void (await Promise.all(keys.map(unlinkMedia)));

/** "Pakai tema ini": the theme alone, in the look it had last (D-116). */
export async function applyThemeAction(f: FormData) {
  await requirePortalCsrf(f, THEME);
  const scope = await sellerScope();
  const template = text(f, "template");
  await run(THEME, () => `${THEME}?saved=${template}`, () => updateStoreTemplate(scope, { template }));
}

/** The whole form at once (P-16), which also puts its theme in use: a chosen file is the new logo, the tick removes the present one, neither leaves it. A refusal is answered in place. */
export async function saveThemeAction(_prev: KeepFormState, f: FormData): Promise<KeepFormState> {
  const raw = themeForm(f);
  let used: boolean;
  try {
    await requirePortalCsrf(f);
    const scope = await sellerScope();
    const file = f.get("logo");
    const logo = file instanceof File && file.size > 0 ? new Uint8Array(await file.arrayBuffer()) : f.has("removeLogo") ? "remove" : null;
    used = (await getStoreSettings(scope)).template === raw.template;
    const { stale } = await saveStoreTheme(scope, raw, logo, writeLogo, unlinkAll);
    await unlinkAll(stale);
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(`${THEME}/atur?tema=${raw.template}&saved=${used ? "1" : "pakai"}`);
}

/** The unsaved form drawn as the store's home. The draft lives in this one request: it is stored nowhere and in no address, so the public shop cannot meet it (D-56). */
export async function previewThemeAction(f: FormData): Promise<ReactNode> {
  await requirePortalCsrf(f);
  const scope = await sellerScope();
  if (!can(scope, "settings.manage")) return null;
  // Read through the store's own scope: an id of another store's collection or image finds nothing.
  return <StorePreview slug={scope.storeSlug} {...themeDraft(f, templatesOf((await getStoreSettings(scope)).customTemplate))} />;
}
