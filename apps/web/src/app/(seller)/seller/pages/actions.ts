"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { sellerScope } from "@/lib/context";
import { createPage, discardPageDraft, unpublishPage, updatePage } from "@bukalaris/db";
import { run, text } from "../_run";

const draftFields = (f: FormData) => ({ title: text(f, "title"), slug: text(f, "slug"), body: text(f, "body") });
const fields = (f: FormData) => ({ ...draftFields(f), status: text(f, "status") });

export async function createPageAction(f: FormData) {
  await requirePortalCsrf(f, "/seller/pages/new");
  const scope = await sellerScope();
  await run("/seller/pages/new", (id) => `/seller/pages/${id}?saved=1`, () => createPage(scope, fields(f)));
}

const expected = (f: FormData) => ({ expectedUpdatedAt: text(f, "expectedUpdatedAt") || undefined });

/** SC-08: `intent` comes from the button pressed — `save` keeps a draft, `publish` makes it live (D-48). */
export async function updatePageAction(pageId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/pages/${pageId}`);
  const scope = await sellerScope();
  const back = `/seller/pages/${pageId}`;
  const intent = text(f, "intent") || "save";
  await run(back, () => `${back}?saved=${intent === "publish" ? "published" : "draft"}`, () => updatePage(scope, pageId, { ...draftFields(f), intent }, expected(f)));
}

export async function discardPageDraftAction(pageId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/pages/${pageId}`);
  const scope = await sellerScope();
  const back = `/seller/pages/${pageId}`;
  await run(back, () => `${back}?saved=discarded`, () => discardPageDraft(scope, pageId, expected(f)));
}

export async function unpublishPageAction(pageId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/pages/${pageId}`);
  const scope = await sellerScope();
  const back = `/seller/pages/${pageId}`;
  await run(back, () => `${back}?saved=unpublished`, () => unpublishPage(scope, pageId, expected(f)));
}
