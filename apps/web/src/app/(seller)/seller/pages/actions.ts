"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { createPage, discardPageDraft, DomainError, freeSlug, getPage, isPageStarter, listPages, PAGE_STARTERS, unpublishPage, updatePage } from "@bukalaris/db";
import { ZodError } from "zod";
import { run, text } from "../_run";

const LIST = "/seller/pages";

const draftFields = (f: FormData) => ({ title: text(f, "title"), slug: text(f, "slug"), body: text(f, "body") });
const fields = (f: FormData) => ({ ...draftFields(f), status: text(f, "status") || "draft" });

/** Refused for a field or an open blank, not for a right or a stale form: the text itself can still be kept as the draft. */
const fixable = (err: unknown) => err instanceof ZodError || (err instanceof DomainError && (err.code === "page_blank" || err.code === "slug_taken"));

export async function createPageAction(f: FormData) {
  await requirePortalCsrf(f, "/seller/pages/new");
  const scope = await sellerScope();
  const starter = text(f, "mulai");
  if (!isPageStarter(starter)) return run("/seller/pages/new", (id) => `/seller/pages/${id}?saved=1`, () => createPage(scope, fields(f)));
  await run(`/seller/pages/new?mulai=${starter}`, String, async () => {
    try {
      return `/seller/pages/${await createPage(scope, fields(f))}?saved=1`;
    } catch (err) {
      // The new-page form starts from the template again, so the answers go into a draft at a free address, and the editor says why.
      if (!fixable(err)) throw err;
      const { label, slug: base } = PAGE_STARTERS[starter];
      const slug = freeSlug(base, (await listPages(scope)).map((p) => p.slug));
      const id = await createPage(scope, { title: text(f, "title").trim() || label, slug, body: text(f, "body") });
      return withError(`/seller/pages/${id}`, `${userError(err)} Draf tersimpan di alamat /pages/${slug}.`);
    }
  });
}

const expected = (f: FormData) => ({ expectedUpdatedAt: text(f, "expectedUpdatedAt") || undefined });

/** SC-08: `intent` comes from the button pressed — `save` keeps a draft, `publish` makes it live (D-48). */
export async function updatePageAction(pageId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/pages/${pageId}`);
  const scope = await sellerScope();
  const back = `/seller/pages/${pageId}`;
  const intent = text(f, "intent") || "save";
  await run(back, () => `${back}?saved=${intent === "publish" ? "published" : "draft"}`, async () => {
    try {
      await updatePage(scope, pageId, { ...draftFields(f), intent }, expected(f));
    } catch (err) {
      // Keep what was typed as the draft, or it would be lost with the form. Never the address: that applies to the live page at once.
      if (!fixable(err)) throw err;
      const p = await getPage(scope, pageId);
      if (!p) throw err;
      await updatePage(scope, pageId, { title: text(f, "title").trim() || p.title, slug: p.slug, body: text(f, "body"), intent: "save" }, expected(f));
      throw new DomainError("draft_kept", `${userError(err)} Draf tersimpan${text(f, "slug") === p.slug ? "" : `, alamatnya tetap /pages/${p.slug}`}.`);
    }
  });
}

export async function discardPageDraftAction(pageId: number, expectedUpdatedAt: string, f: FormData) {
  await requirePortalCsrf(f, `/seller/pages/${pageId}`);
  const scope = await sellerScope();
  const back = `/seller/pages/${pageId}`;
  await run(back, () => `${back}?saved=discarded`, () => discardPageDraft(scope, pageId, { expectedUpdatedAt }));
}

export async function unpublishPageAction(pageId: number, expectedUpdatedAt: string, f: FormData) {
  await requirePortalCsrf(f, `/seller/pages/${pageId}`);
  const scope = await sellerScope();
  const back = `/seller/pages/${pageId}`;
  await run(back, () => `${back}?saved=unpublished`, () => unpublishPage(scope, pageId, { expectedUpdatedAt }));
}

/** From the pages list (D-88): publish or unpublish with the same stale-edit guard as the editor. */
export async function listPageStatusAction(pageId: number, action: "publish" | "unpublish", expectedUpdatedAt: string, back: string, f: FormData) {
  const query = new URLSearchParams(typeof back === "string" && back.startsWith(`${LIST}?`) ? back.slice(LIST.length + 1) : "");
  for (const key of ["saved", "error"]) query.delete(key);
  const here = query.size ? `${LIST}?${query}` : LIST;
  await requirePortalCsrf(f, here);
  const scope = await sellerScope();
  await run(here, () => `${here}${query.size ? "&" : "?"}saved=${action === "publish" ? "published" : "unpublished"}`, async () => {
    if (action === "unpublish") {
      await unpublishPage(scope, pageId, { expectedUpdatedAt });
      return;
    }
    const p = await getPage(scope, pageId);
    if (!p) throw new DomainError("not_found", "Halaman tidak ditemukan.");
    await updatePage(scope, pageId, { title: p.title, slug: p.slug, body: p.body, intent: "publish" }, { expectedUpdatedAt });
  });
}
