"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { savedAt } from "@/lib/errors";
import {
  ADDABLE_BLOCKS,
  appendBlock,
  createLandingPage,
  createLandingPageFromProduct,
  DomainError,
  duplicateLandingPage,
  getLandingPage,
  listOrderableProducts,
  moveBlock,
  newBlock,
  publishLandingPage,
  removeBlock,
  replaceBlock,
  saveDraft,
  unpublishLandingPage,
  updateLandingPageMeta,
  type BlockType,
  type LandingBlock,
  type LandingDocument,
  type SellerScope,
} from "@bukalaris/db";
import { notFound } from "next/navigation";
import type { KeepFormState } from "@/components/keep-form";
import { keep, run, text } from "../_run";

// Landing Page Builder actions (SC-14/15, T-42). Every edit is "load the current draft, apply
// one change, save it as a new revision"; `saveDraft` rejects the save when the form's
// expectedRevisionId is no longer the draft pointer, so a stale tab cannot overwrite newer work.

const LIST = "/seller/landing-pages";
const editor = (id: number) => `${LIST}/${id}`;

async function draftOf(scope: SellerScope, pageId: number): Promise<LandingDocument> {
  const p = await getLandingPage(scope, pageId);
  if (!p) notFound();
  return p.draft.document;
}

type Change = (doc: LandingDocument, scope: SellerScope) => LandingDocument | Promise<LandingDocument>;
const blocksSaved = (pageId: number) => () => savedAt(editor(pageId), "blok");

async function change(pageId: number, f: FormData, op: Change) {
  const scope = await sellerScope();
  return saveDraft(scope, pageId, text(f, "expectedRevisionId"), await op(await draftOf(scope, pageId), scope));
}
const edit = (pageId: number, f: FormData, op: Change) => run(editor(pageId), blocksSaved(pageId), () => change(pageId, f, op));

/** Empty, or filled from one product (C25). Such a page brings its own title and address. */
export async function createLandingPageAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, "/seller/landing-pages/new");
  const scope = await sellerScope();
  return keep((id) => `${editor(id)}?saved=1`, () =>
    text(f, "productId") ? createLandingPageFromProduct(scope, text(f, "productId")) : createLandingPage(scope, { title: text(f, "title"), slug: text(f, "slug") }),
  );
}

/** A draft copy with its own address (T-190), opened in the editor. */
export async function duplicateLandingPageAction(pageId: number, f: FormData) {
  await requirePortalCsrf(f, editor(pageId));
  const scope = await sellerScope();
  await run(editor(pageId), (id) => `${editor(id as number)}?saved=duplicate`, () => duplicateLandingPage(scope, pageId));
}

/** Title/slug live on the page row; accent and font scale are part of the versioned document. */
export async function updateSettingsAction(pageId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, editor(pageId));
  const scope = await sellerScope();
  return keep(() => savedAt(editor(pageId), "pengaturan"), async () => {
    await updateLandingPageMeta(scope, pageId, { title: text(f, "title"), slug: text(f, "slug") });
    const doc = await draftOf(scope, pageId);
    const design = { accent: text(f, "accent"), fontScale: text(f, "fontScale") } as LandingDocument["design"];
    if (design.accent !== doc.design.accent || design.fontScale !== doc.design.fontScale) {
      await saveDraft(scope, pageId, text(f, "expectedRevisionId"), { ...doc, design });
    }
  });
}

export async function addBlockAction(pageId: number, f: FormData) {
  await requirePortalCsrf(f, editor(pageId));
  await edit(pageId, f, async (doc, scope) => {
    const type = ADDABLE_BLOCKS.find((t) => t === text(f, "type"));
    if (!type) throw new DomainError("bad_block", "Jenis blok tidak dikenal.");
    const block = newBlock(type);
    if (block.type === "order") {
      const products = await listOrderableProducts(scope);
      const pick = products.find((p) => p.status === "active") ?? products[0];
      if (!pick) throw new DomainError("no_product", "Tambahkan produk dulu di menu Produk sebelum memasang bagian pemesanan.");
      block.productId = pick.id;
    }
    return appendBlock(doc, block);
  });
}

export async function moveBlockAction(pageId: number, f: FormData) {
  await requirePortalCsrf(f, editor(pageId));
  const dir = text(f, "dir") === "up" ? "up" : "down";
  await edit(pageId, f, (doc) => moveBlock(doc, text(f, "blockId"), dir));
}

export async function removeBlockAction(pageId: number, f: FormData) {
  await requirePortalCsrf(f, editor(pageId));
  await edit(pageId, f, (doc) => removeBlock(doc, text(f, "blockId")));
}

const nullableId = (v: string) => (v.trim() === "" ? null : v);

/** Raw block from the form fields; the document schema validates it inside `saveDraft`. */
function blockFromForm(type: BlockType, id: string, f: FormData): unknown {
  const t = (k: string) => text(f, k);
  const rows = (max: number, keys: string[], first: string) =>
    Array.from({ length: max }, (_, i) => Object.fromEntries(keys.map((k) => [k, t(`items.${i}.${k}`)]))).filter((r) => r[first]!.trim() !== "");
  switch (type) {
    case "hero": return { id, type, headline: t("headline"), subheadline: t("subheadline"), mediaId: nullableId(t("mediaId")) };
    case "text": return { id, type, body: t("body") };
    case "image": return { id, type, mediaId: nullableId(t("mediaId")), caption: t("caption") };
    case "video": return { id, type, videoId: t("videoId"), title: t("title"), portrait: t("portrait") === "1", mediaId: nullableId(t("mediaId")) };
    case "signs":
    case "benefits":
    case "steps":
    case "guarantee": return { id, type, title: t("title"), items: rows(8, ["title", "body"], "title") };
    case "testimonials": return { id, type, title: t("title"), items: rows(8, ["quote", "name", "note", "mediaId"], "quote").map((r) => ({ ...r, mediaId: nullableId(r.mediaId!) })) };
    case "faq": return { id, type, title: t("title"), items: rows(12, ["q", "a"], "q") };
    case "cta": return { id, type, label: t("label"), note: t("note") };
    case "order": return { id, type, productId: t("productId"), title: t("title"), note: t("note") };
  }
}

/** A refused block (a wrong video link, a title that is missing) is answered in its panel, which keeps what was typed. */
export async function saveBlockAction(pageId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, editor(pageId));
  return keep(blocksSaved(pageId), () => change(pageId, f, (doc) => {
    const id = text(f, "blockId");
    const current = doc.blocks.find((b) => b.id === id);
    if (!current) throw new DomainError("not_found", "Blok ini sudah dihapus.");
    return replaceBlock(doc, blockFromForm(current.type, id, f) as LandingBlock);
  }));
}

export async function publishAction(pageId: number, f: FormData) {
  await requirePortalCsrf(f, editor(pageId));
  const scope = await sellerScope();
  await run(editor(pageId), () => `${editor(pageId)}?saved=published`, () => publishLandingPage(scope, pageId, text(f, "expectedRevisionId")));
}

export async function unpublishAction(pageId: number, f: FormData) {
  await requirePortalCsrf(f, editor(pageId));
  const scope = await sellerScope();
  await run(editor(pageId), () => `${editor(pageId)}?saved=unpublished`, () => unpublishLandingPage(scope, pageId));
}

/** From the landing page list (D-88): take a published landing page offline while keeping its draft and the list filters. */
export async function listUnpublishLandingPageAction(pageId: number, back: string, f: FormData) {
  const query = new URLSearchParams(typeof back === "string" && back.startsWith(`${LIST}?`) ? back.slice(LIST.length + 1) : "");
  for (const key of ["saved", "error"]) query.delete(key);
  const here = query.size ? `${LIST}?${query}` : LIST;
  await requirePortalCsrf(f, here);
  const scope = await sellerScope();
  await run(here, () => `${here}${query.size ? "&" : "?"}saved=unpublished`, () => unpublishLandingPage(scope, pageId));
}
