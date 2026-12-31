"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { createPage, discardPageDraft, DomainError, freeSlug, getPage, isPageStarter, listPages, PAGE_STARTERS, type PageKind, unpublishPage, updatePage } from "@bukalaris/db";
import { ZodError } from "zod";
import type { KeepFormState } from "@/components/keep-form";
import { keep, run, text } from "../_run";
import { KIND } from "./kind";

const draftFields = (f: FormData) => ({ title: text(f, "title"), slug: text(f, "slug"), body: text(f, "body"), ...(f.has("category") && { category: text(f, "category"), coverMediaId: text(f, "coverMediaId") }) });
const fields = (f: FormData) => ({ ...draftFields(f), status: text(f, "status") || "draft" });

/** Refused for a field or an open blank, not for a right or a stale form: the text itself can still be kept as the draft. */
const fixable = (err: unknown) => err instanceof ZodError || (err instanceof DomainError && (err.code === "page_blank" || err.code === "slug_taken"));

/** Anything but `post` is a page: the kind is bound into the form, so a browser could send another. */
const kindOf = (v: unknown): PageKind => (v === "post" ? "post" : "page");

export async function createPageAction(rawKind: PageKind, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, `${KIND[kindOf(rawKind)].base}/new`);
  const kind = kindOf(rawKind);
  const scope = await sellerScope();
  const starter = text(f, "mulai");
  if (kind === "post" || !isPageStarter(starter)) return keep((id) => `${KIND[kind].base}/${id}?saved=1`, () => createPage(scope, { ...fields(f), kind }));
  return keep(String, async () => {
    try {
      return `/seller/pages/${await createPage(scope, fields(f))}?saved=1`;
    } catch (err) {
      // The answers go into a draft at a free address, and the editor says why.
      if (!fixable(err)) throw err;
      const { label, slug: base } = PAGE_STARTERS[starter];
      const slug = freeSlug(base, [...(await listPages(scope)), ...(await listPages(scope, "post"))].map((p) => p.slug));
      const id = await createPage(scope, { title: text(f, "title").trim() || label, slug, body: text(f, "body") });
      return withError(`/seller/pages/${id}`, `${userError(err)} Draf tersimpan di alamat /${slug}.`);
    }
  });
}

const expected = (f: FormData) => ({ expectedUpdatedAt: text(f, "expectedUpdatedAt") || undefined });

/** SC-08: `intent` comes from the button pressed — `save` keeps a draft, `publish` makes it live (D-48). */
export async function updatePageAction(rawKind: PageKind, pageId: number, f: FormData) {
  const kind = kindOf(rawKind);
  const back = `${KIND[kind].base}/${pageId}`;
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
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
      throw new DomainError("draft_kept", `${userError(err)} Draf tersimpan${text(f, "slug") === p.slug ? "" : `, alamatnya tetap ${KIND[kind].path(p.slug)}`}.`);
    }
  });
}

export async function discardPageDraftAction(rawKind: PageKind, pageId: number, expectedUpdatedAt: string, f: FormData) {
  const kind = kindOf(rawKind);
  const back = `${KIND[kind].base}/${pageId}`;
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, () => `${back}?saved=discarded`, () => discardPageDraft(scope, pageId, { expectedUpdatedAt }));
}

export async function unpublishPageAction(rawKind: PageKind, pageId: number, expectedUpdatedAt: string, f: FormData) {
  const kind = kindOf(rawKind);
  const back = `${KIND[kind].base}/${pageId}`;
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, () => `${back}?saved=unpublished`, () => unpublishPage(scope, pageId, { expectedUpdatedAt }));
}

/** From the pages list (D-88): publish or unpublish with the same stale-edit guard as the editor. */
export async function listPageStatusAction(rawKind: PageKind, pageId: number, action: "publish" | "unpublish", expectedUpdatedAt: string, back: string, f: FormData) {
  const { base: LIST, Noun } = KIND[kindOf(rawKind)];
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
    if (!p) throw new DomainError("not_found", `${Noun} tidak ditemukan.`);
    await updatePage(scope, pageId, { title: p.title, slug: p.slug, body: p.body, intent: "publish" }, { expectedUpdatedAt });
  });
}
