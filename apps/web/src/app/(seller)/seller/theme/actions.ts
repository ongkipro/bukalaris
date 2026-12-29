"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { unlinkMedia, writeLogo } from "@/lib/media";
import { getStoreSettings, offeredLook, saveStoreTheme, TEMPLATES, themeOf } from "@bukalaris/db";
import { run, text } from "../_run";

const THEME = "/seller/theme";
const unlinkAll = async (keys: string[]) => void (await Promise.all(keys.map(unlinkMedia)));

/** The whole look at once (P-16): a chosen file is the new logo, the tick removes the present one, neither leaves it. */
export async function saveThemeAction(f: FormData) {
  await requirePortalCsrf(f, THEME);
  const scope = await sellerScope();
  await run(THEME, () => `${THEME}?saved=1`, async () => {
    const file = f.get("logo");
    const logo = file instanceof File && file.size > 0 ? new Uint8Array(await file.arrayBuffer()) : f.has("removeLogo") ? "remove" : null;
    const template = TEMPLATES.find((t) => t === text(f, "template")) ?? "etalase";
    const { look, content } = themeOf(template, (await getStoreSettings(scope)).themeConfig);
    const { stale } = await saveStoreTheme(scope, { template, theme: text(f, "theme"), accent: text(f, "accent"), look: offeredLook(template, look), content }, logo, writeLogo, unlinkAll);
    await unlinkAll(stale);
  });
}
