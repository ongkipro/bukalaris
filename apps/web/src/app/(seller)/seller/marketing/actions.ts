"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { savedAt, userError } from "@/lib/errors";
import { clearDestinationToken, createFeedToken, feedUrls, revokeFeedToken, saveDestination } from "@bukalaris/db";
import { revalidatePath } from "next/cache";
import type { KeepFormState } from "@/components/keep-form";
import { keep, run, text } from "../_run";

const PAGE = "/seller/marketing";

// ── Catalog feeds (T-40) ─────────────────────────────────────────────────────

export type FeedTokenState = { urls?: { meta: string; google: string }; error?: string } | null;

/** The one-time token travels only in the action result (never a URL, cookie or log), inside the two feed URLs. */
export async function createFeedTokenAction(_previous: FeedTokenState, f: FormData): Promise<FeedTokenState> {
  try {
    await requirePortalCsrf(f);
  } catch (err) {
    return { error: userError(err) };
  }
  const scope = await sellerScope();
  try {
    const { token } = await createFeedToken(scope);
    revalidatePath(PAGE);
    return { urls: feedUrls(token) };
  } catch (err) {
    return { error: userError(err) };
  }
}

export async function revokeFeedTokenAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, () => savedAt(PAGE, "feed"), () => revokeFeedToken(scope));
}

// ── Ad destinations (T-38) ───────────────────────────────────────────────────

/** Save one destination; the token field is write-only (blank keeps the stored token). */
export async function saveDestinationAction(provider: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  return keep(() => savedAt(PAGE, `destination-${provider}`), () =>
    saveDestination(scope, provider, {
      pixelId: text(f, "pixelId"),
      conversionLabel: text(f, "conversionLabel") || undefined,
      token: text(f, "token") || undefined,
      testEventCode: text(f, "testEventCode") || undefined,
      enabled: f.get("enabled") === "on",
    }),
  );
}

export async function clearTokenAction(provider: string, f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, () => savedAt(PAGE, `destination-${provider}`), () => clearDestinationToken(scope, provider));
}
