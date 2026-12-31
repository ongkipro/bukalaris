import { and, asc, count, desc, eq, getTableColumns, ilike, inArray, isNotNull, isNull, max, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { accountStatusEvent, ACCENTS, type Accent, auditLog, CUSTOM_TEMPLATES, collection, collectionProduct, landingPage, landingPageRevision, media, membership, order, page, PAGE_KINDS, type PageKind, product, promoHub, store, type Template, TEMPLATES, user, variant } from "../schema.ts";
import { DomainError, requireCap, type OperatorScope, type SellerScope, type StorefrontScope } from "../platform/scoped.ts";
import { isReservedHostLabel, RESERVED_PAGE_SLUGS, surfaceOriginsFromEnv, validClaimableLabel } from "../platform/host.ts";
import { inStore } from "../platform/tenant.ts";
import { canonicalSlug, lockProduct, slugifyTitle } from "../seller/commerce/catalog.ts";
import { withPersonalDataAccess } from "../ops/console-access.ts";
import { auditOfStore, auditView } from "../ops/console-redaction.ts";
import { governed, maskEmail, maskName } from "../ops/accounts-governance.ts";
import { DEMO_STORE_SLUGS } from "../ops/console-figures.ts";
import { projectOffers } from "../affiliate/catalog.ts";
import { affiliateCatalog } from "../affiliate/schema-affiliate.ts";
import { firstBlank, freeSlug } from "./page-starters.ts";
import { pauseColumns } from "./pause.ts";
import { dbMailer, inviteFirstOwner, openOwnerInvitation } from "../platform/accounts.ts";
import { hasPlatformCap, pgCode, requirePlatformCap } from "../ops/capabilities.ts";
import { shownPrice } from "../promotions/storefront.ts";
import { MEDIA_MAX_PIXELS, MEDIA_PIXELS_MESSAGE, mediaFileKeys, renderedKeys, renderVariants } from "./media-variants.ts";
import { type Look, parseContent, parseLook, type ThemeContent, themeOf, THEMES } from "./theme.ts";

// M2 content track: store settings/theme (SC-10/11), collections (SC-05/06, SF-02),
// CMS pages (SC-07/08, SF-05), product media (DATA-6) and storefront search (SF-03).
// Every store-owned query filters by scope.storeId; children also carry compound FKs.

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Alamat link wajib diisi.")
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Alamat link hanya huruf kecil, angka dan tanda hubung.");
const publish = z.enum(["draft", "published"]);
/** A new collection or page whose address was left empty gets one from its title. Two at once: the unique constraint answers the second. */
async function withSlug(raw: unknown, word: string, taken: () => Promise<readonly string[]>): Promise<unknown> {
  const { title, slug: typed } = (raw ?? {}) as { title?: unknown; slug?: unknown };
  return typeof typed === "string" && !typed.trim() && typeof title === "string" ? { ...(raw as object), slug: freeSlug(slugifyTitle(title) ?? word, await taken()) } : raw;
}
const notFound = (what: string) => new DomainError("not_found", `${what} tidak ditemukan.`);

function constraint(err: unknown): string | undefined {
  return (err as { cause?: { constraint_name?: string } })?.cause?.constraint_name;
}

// ---------------------------------------------------------------------------
// Store settings and theme (owner only).
// ---------------------------------------------------------------------------
export type Theme = "responsive" | "mobile";

/** Indonesian numbers only: "0812…", "+62812…", "62812…", "+62 0812…" → "62812…". */
const whatsapp = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s().-]/g, "").replace(/^\+/, "").replace(/^(62)?0/, "62"))
  .refine((s) => s === "" || /^62[0-9]{8,13}$/.test(s), "Nomor WhatsApp harus nomor Indonesia, contoh 0812xxxxxxx.")
  .transform((s) => s || null);

export const storeSettingsInput = z.strictObject({
  name: z.string().trim().min(1, "Nama toko wajib diisi.").max(200),
  description: z.string().trim().max(2000).default(""),
  whatsapp: whatsapp.prefault(""),
  theme: z.enum(["responsive", "mobile"]).default("responsive"),
  template: z.enum([...TEMPLATES, ...CUSTOM_TEMPLATES]).default("etalase"), // a custom one: `ownTemplate`
  accent: z.enum(ACCENTS).default("ink"),
});

const PUBLIC_EMAIL = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
/** One line of text; empty means the store publishes none. */
const publicLine = (max: number, message: string) =>
  z.string().transform((s) => s.trim().replace(/\s+/g, " ")).refine((s) => s.length <= max, message).transform((s) => s || null);

/**
 * T-182 (C55): the account name behind what a seller types: `@nama`, `nama`, or the profile's own https address. An address on any other host, over http,
 * with a port or a login in it, or of something that is no profile (a post, a short link) is refused. Only the name is stored; `socialUrl` builds the link.
 */
const account = (network: { name: string; hosts: readonly string[]; path: RegExp; handle: RegExp }) =>
  z
    .string()
    .trim()
    .transform((s, ctx) => {
      if (!s) return null;
      let handle: string | undefined = s.replace(/^@/, "");
      if (/[/:\\]/.test(s)) {
        const url = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`);
        const own = url && url.protocol === "https:" && network.hosts.includes(url.host) && !url.username && !url.password;
        handle = own ? network.path.exec(url.pathname)?.[1] : undefined;
      }
      handle = handle?.toLowerCase();
      if (handle && network.handle.test(handle) && !network.hosts.includes(handle)) return handle; // the bare host is an address without a profile
      ctx.addIssue({ code: "custom", message: `Isi nama akun ${network.name}, misalnya @namatoko, atau alamat profil https di ${network.hosts[0]}.` });
      return z.NEVER;
    });

/** T-182 (C55): what the store publishes about itself in its footer. Every field is optional and nothing is copied from the pickup address or a login. */
export const storeContactInput = z.strictObject({
  publicAddress: publicLine(300, "Alamat maksimal 300 karakter."),
  publicCity: publicLine(100, "Kota maksimal 100 karakter."),
  publicEmail: z.string().trim().max(254, "Email maksimal 254 karakter.").refine((s) => s === "" || PUBLIC_EMAIL.test(s), "Email publik tidak valid, contoh halo@namatoko.com.").transform((s) => s || null),
  instagram: account({ name: "Instagram", hosts: ["www.instagram.com", "instagram.com"], path: /^\/([^/]+)\/?$/, handle: /^[a-z0-9_][a-z0-9._]{0,29}$/ }),
  tiktok: account({ name: "TikTok", hosts: ["www.tiktok.com", "tiktok.com"], path: /^\/@([^/]+)\/?$/, handle: /^[a-z0-9._]{2,24}$/ }),
});
export type StoreContact = z.output<typeof storeContactInput>;
const contactColumns = { publicAddress: store.publicAddress, publicCity: store.publicCity, publicEmail: store.publicEmail, instagram: store.instagram, tiktok: store.tiktok };
/** The only place a stored account name becomes a link: always https on the network's own host. */
export const socialUrl = (network: "instagram" | "tiktok", handle: string) =>
  network === "instagram" ? `https://www.instagram.com/${encodeURIComponent(handle)}/` : `https://www.tiktok.com/@${encodeURIComponent(handle)}`;

/** T-136 (D-69): a store's logo as the shell, the buyer frame and the logo route need it; null when the store has none. */
export type StoreLogo = { version: number; width: number; height: number };
const logoColumns = { version: store.logoVersion, width: store.logoWidth, height: store.logoHeight };
const logoOf = (r: { version: number; width: number | null; height: number | null }): StoreLogo | null =>
  r.width === null || r.height === null ? null : { version: r.version, width: r.width, height: r.height };
/** The stored files of a logo, as `mediaFile` and `mediaFileKeys` take them (media-variants.ts). */
export const logoRef = (storeId: number, logo: StoreLogo) => ({ storeId, id: logo.version, width: logo.width, logo: true });

export async function getStoreSettings(scope: SellerScope) {
  return inStore(scope, async (scope) => {
    const [row] = await scope.exec
      .select({ name: store.name, slug: store.slug, description: store.description, whatsapp: store.whatsapp, theme: store.theme, template: store.template, customTemplate: store.customTemplate, themeConfig: store.themeConfig, accent: store.accent, ...pauseColumns, ...contactColumns, ...logoColumns })
      .from(store)
      .where(eq(store.id, scope.storeId));
    const { version, width, height, ...settings } = row!;
    return { ...settings, logo: logoOf({ version, width, height }) };
  });
}

/**
 * T-136 review finding 2: a Settings write waits at most 5 s for the store row (`lockProduct`'s bound), then answers busy. Every order
 * holds the row shared while it is placed (`placeOrder`), so during a rush an unbounded wait could hold the seller's request and a pooled
 * connection for as long as orders keep coming.
 */
export const STORE_BUSY = "Toko sedang menerima pesanan pembeli. Coba simpan lagi beberapa detik lagi.";

const LOOK = { theme: true, accent: true, template: true } as const;
/** Both parts at once: the demo seed and tests. The two pages save only what they show, so one can never reset the other. */
export const updateStoreSettings = (scope: SellerScope, raw: unknown) => saveSettings(scope, () => storeSettingsInput.parse(raw));
const profileInput = storeSettingsInput.omit(LOOK).extend(storeContactInput.shape);
const profileText = z.record(z.string(), z.unknown()).transform((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" ? v.replace(/\r\n?/g, "\n") : v]))); // a form sends other line ends than it was given
/**
 * SC-10 and C55, `/seller/settings`: name, description, WhatsApp number and the public contact, saved together or not at all. `shown`: the fields as the page
 * showed them. Only what differs from them is written, so a tab left open cannot put back an old number (SET-4).
 */
export const updateStoreProfile = (scope: SellerScope, raw: unknown, shown?: unknown) =>
  saveSettings(scope, () => {
    const input = profileInput.parse(raw);
    if (shown === undefined) return input;
    const [now, was] = [profileText.parse(raw), profileText.parse(shown)];
    const same = (k: string, field: z.ZodType) => {
      const before = field.safeParse(was[k]);
      return before.success && before.data === field.parse(now[k]);
    };
    return Object.fromEntries(Object.entries(input).filter(([k]) => !same(k, profileInput.shape[k as keyof typeof profileInput.shape]))) as Partial<typeof input>;
  });
/** `/seller/theme`: layout and accent colour. Both are required here: a form without them is a mistake, not a wish for the default. */
export const updateStoreLook = (scope: SellerScope, raw: unknown) =>
  saveSettings(scope, () => z.strictObject({ theme: storeSettingsInput.shape.theme.unwrap(), accent: storeSettingsInput.shape.accent.unwrap() }).parse(raw));
/** "Pakai tema ini" on `/seller/theme` (D-116): the store changes to another theme, in the look that theme had last; nothing else changes. */
export const updateStoreTemplate = (scope: SellerScope, raw: unknown) =>
  saveSettings(scope, () => z.strictObject({ template: storeSettingsInput.shape.template.unwrap() }).parse(raw));

/** What `/seller/theme/atur` saves in one go (P-16, D-116). Everything is required: a form without it is a mistake, not a wish for the default. */
const themeInput = z.strictObject({ template: storeSettingsInput.shape.template.unwrap(), theme: storeSettingsInput.shape.theme.unwrap(), accent: storeSettingsInput.shape.accent.unwrap(), look: z.unknown(), content: z.unknown() });

/** D-120: a custom theme is for the store it was given to; to every other store it does not exist. `store_template_chk` holds the same rule. */
function ownTemplate(template: Template, custom: string | null) {
  if (!(TEMPLATES as readonly string[]).includes(template) && template !== custom) throw notFound("Tema");
}

async function saveSettings(scope: SellerScope, parse: () => Partial<z.output<typeof storeSettingsInput> & StoreContact>): Promise<void> {
  requireCap(scope, "settings.manage"); // owner only; refused while the subscription is past due (T-50), like every Seller Admin write
  const input = parse();
  const fields = Object.keys(input);
  if (!fields.length) return;
  const action = input.theme ? `store.settings:${input.theme}` : input.template ? `store.template:${input.template}` : "store.settings";
  await inStore(scope, async ({ exec: tx }) => {
    if (input.template) ownTemplate(input.template, (await tx.select({ custom: store.customTemplate }).from(store).where(eq(store.id, scope.storeId)))[0]!.custom);
    await lockProduct(tx, () => tx.update(store).set(input).where(eq(store.id, scope.storeId)), STORE_BUSY);
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action, ...(action === "store.settings" && { reason: `fields=${fields.join(",")}` }) }); // names only, never a value
  });
}

/**
 * T-136 (D-69): replace the store's logo. The bytes are sniffed, bounded and rendered like a product image (SEC-8, D-54) before
 * any lock. One transaction then takes the next version under the store row (so two committed uploads never share one), writes the
 * files through `persist` and records them. Returns the new logo and the previous logo's files, which the caller removes after the commit.
 *
 * Review finding 1: when writing or recording fails, `discard` removes this attempt's files while the store row is still held. An
 * upload that then takes the same version (this one rolls back) can never lose its files to this cleanup. A failed COMMIT leaves them:
 * live if the commit happened after all, otherwise replaced by the next attempt of that version (`writeLogo` replaces a file).
 * Review finding 2: FOR NO KEY UPDATE, which still serializes the store's writers but lets new carts, orders and audit rows of the store
 * (their foreign-key checks take FOR KEY SHARE) go on while the files are written; the wait for it is bounded (`STORE_BUSY`).
 */
export async function setStoreLogo(
  scope: SellerScope,
  bytes: Uint8Array,
  persist: PersistLogo = async () => {},
  discard: DiscardLogo = async () => {},
): Promise<{ logo: StoreLogo; stale: string[] }> {
  const { logo, stale } = await saveBrand(scope, null, bytes, (version) => `store.logo:${version}`, persist, discard);
  return { logo: logo!, stale };
}

/**
 * P-16, D-116: the theme with its look, the store's content in it, layout, accent and logo in one transaction with one audit row, so buyers never meet
 * half of a new look. The looks of the other themes stay as they are. `logo`: new bytes, "remove", or null to leave it. Files as in `setStoreLogo`; the
 * caller removes `stale` after the commit.
 */
export async function saveStoreTheme(scope: SellerScope, raw: unknown, logo: Uint8Array | "remove" | null, persist: PersistLogo = async () => {}, discard: DiscardLogo = async () => {}): Promise<{ stale: string[] }> {
  requireCap(scope, "settings.manage");
  const { look: rawLook, content: rawContent, ...brand } = themeInput.parse(raw);
  const theme = { ...brand, look: parseLook(brand.template, rawLook), content: parseContent(rawContent) };
  const part = logo === null ? "" : logo === "remove" ? "/logo-removed" : "/logo";
  return saveBrand(scope, theme, logo, () => `store.theme:${brand.template}/${brand.theme}/${brand.accent}${part}`, persist, discard);
}

type PersistLogo = (files: { key: string; bytes: Uint8Array }[]) => Promise<void>;
type DiscardLogo = (keys: string[]) => Promise<void>;
type SavedTheme = { template: Template; theme: Theme; accent: Accent; look: Look; content: ThemeContent };
async function saveBrand(scope: SellerScope, saved: SavedTheme | null, change: Uint8Array | "remove" | null, action: (version: number) => string, persist: PersistLogo, discard: DiscardLogo): Promise<{ logo: StoreLogo | null; stale: string[] }> {
  requireCap(scope, "settings.manage");
  const bytes = change instanceof Uint8Array ? change : null;
  if (bytes) {
    const img = validateImage(bytes);
    if (img.width * img.height > MEDIA_MAX_PIXELS) throw new DomainError("too_many_pixels", MEDIA_PIXELS_MESSAGE);
  }
  const out = bytes && (await renderVariants(bytes, scope.storeId));
  return inStore(scope, async ({ exec: tx }) => {
    const [before] = await lockProduct(tx, () => tx.select({ ...logoColumns, themeConfig: store.themeConfig, custom: store.customTemplate }).from(store).where(eq(store.id, scope.storeId)).for("no key update"), STORE_BUSY);
    const old = logoOf(before!);
    // Without a new logo the version stays, so the next one never takes a key whose file may still be cached.
    const logo = out ? { version: before!.version + 1, width: out.width, height: out.height } : change === "remove" ? null : old;
    if (saved) ownTemplate(saved.template, before!.custom);
    if (saved) await ownThemeContent(tx, scope.storeId, saved.content);
    await tx
      .update(store)
      .set({
        ...(saved && {
          template: saved.template,
          theme: saved.theme,
          accent: saved.accent,
          themeConfig: { looks: { ...before!.themeConfig.looks, [saved.template]: saved.look }, content: saved.content },
        }),
        logoVersion: logo?.version ?? before!.version,
        logoWidth: logo?.width ?? null,
        logoHeight: logo?.height ?? null,
      })
      .where(eq(store.id, scope.storeId));
    const files = out ? renderedKeys({ storeId: scope.storeId, id: logo!.version, logo: true }, out) : [];
    try {
      if (files.length) await persist(files);
      await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: action(logo?.version ?? before!.version) });
    } catch (err) {
      if (files.length) await discard(files.map((f) => f.key)).catch(() => undefined); // the failure itself is what the seller needs to see
      throw err;
    }
    return { logo, stale: old && change !== null ? mediaFileKeys(logoRef(scope.storeId, old)) : [] };
  });
}

/** D-116: a theme names only this store's own collection and an image of its library. The image is locked like a landing page's, so `removeStoreImage` sees this use or is seen here. */
async function ownThemeContent(tx: SellerScope["exec"], storeId: number, { featured, story }: ThemeContent) {
  if (featured !== null && !(await tx.$count(collection, and(eq(collection.storeId, storeId), eq(collection.id, featured))))) throw notFound("Koleksi pilihan");
  if (story.mediaId === null) return;
  const [m] = await tx.select({ id: media.id }).from(media).where(and(eq(media.storeId, storeId), eq(media.id, story.mediaId), isNull(media.productId))).for("key share");
  if (!m) throw notFound("Gambar cerita");
}

/** T-136: remove the store's logo (the shell shows the name again). Returns its files, which the caller removes after the commit. */
export async function removeStoreLogo(scope: SellerScope): Promise<string[]> {
  requireCap(scope, "settings.manage");
  return inStore(scope, async ({ exec: tx }) => {
    const [before] = await lockProduct(tx, () => tx.select(logoColumns).from(store).where(eq(store.id, scope.storeId)).for("no key update"), STORE_BUSY);
    const old = logoOf(before!);
    if (!old) return [];
    // The version stays, so the next logo takes a new one and never a key whose file may still be cached.
    await tx.update(store).set({ logoWidth: null, logoHeight: null }).where(eq(store.id, scope.storeId));
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: "store.logo:removed" });
    return mediaFileKeys(logoRef(scope.storeId, old));
  });
}

// ---------------------------------------------------------------------------
// Collections.
// ---------------------------------------------------------------------------
const productIds = z
  .array(z.coerce.number().int().positive())
  .max(500)
  .transform((ids) => [...new Set(ids)]);

export const collectionInput = z.strictObject({
  title: z.string().trim().min(1, "Judul wajib diisi.").max(200),
  slug,
  description: z.string().trim().max(2000).default(""),
  status: publish.default("draft"),
  productIds: productIds.default([]),
});
export type CollectionInput = z.input<typeof collectionInput>;

export async function listCollections(scope: SellerScope) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    return scope.exec
      .select({
        id: collection.id,
        title: collection.title,
        slug: collection.slug,
        status: collection.status,
        products: count(collectionProduct.productId),
        /** Its picture in the list is the cover of its first product. */
        firstProductId: sql<number | null>`(array_agg(${collectionProduct.productId} order by ${collectionProduct.position}) filter (where ${collectionProduct.productId} is not null))[1]::float8`,
      })
      .from(collection)
      .leftJoin(collectionProduct, eq(collectionProduct.collectionId, collection.id))
      .where(eq(collection.storeId, scope.storeId))
      .groupBy(collection.id)
      .orderBy(desc(collection.id));
  });
}

/** The collections one product is in, for its own page. */
export async function listProductCollections(scope: SellerScope, productId: number) {
  requireCap(scope, "catalog.read");
  return inStore(scope, ({ exec }) =>
    exec
      .select({ id: collection.id, title: collection.title })
      .from(collectionProduct)
      .innerJoin(collection, and(eq(collection.storeId, collectionProduct.storeId), eq(collection.id, collectionProduct.collectionId)))
      .where(and(eq(collectionProduct.storeId, scope.storeId), eq(collectionProduct.productId, productId)))
      .orderBy(asc(collection.title)),
  );
}

export async function getCollection(scope: SellerScope, collectionId: number) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    const [row] = await scope.exec
      .select()
      .from(collection)
      .where(and(eq(collection.storeId, scope.storeId), eq(collection.id, collectionId)));
    if (!row) return null;
    const members = await scope.exec
      .select({ productId: collectionProduct.productId })
      .from(collectionProduct)
      .where(and(eq(collectionProduct.storeId, scope.storeId), eq(collectionProduct.collectionId, collectionId)))
      .orderBy(asc(collectionProduct.position));
    return { ...row, productIds: members.map((m) => m.productId) };
  });
}

/** Replace the ordered membership; every product must belong to this store (checked, and FK-enforced). */
async function setMembers(tx: SellerScope["exec"], scope: SellerScope, collectionId: number, ids: number[]) {
  if (ids.length > 0) {
    const owned = await tx
      .select({ id: product.id })
      .from(product)
      .where(and(eq(product.storeId, scope.storeId), inArray(product.id, ids)));
    if (owned.length !== ids.length) throw new DomainError("foreign_product", "Produk tidak ditemukan di toko ini.");
  }
  await tx.delete(collectionProduct).where(and(eq(collectionProduct.storeId, scope.storeId), eq(collectionProduct.collectionId, collectionId)));
  if (ids.length > 0) {
    await tx.insert(collectionProduct).values(ids.map((productId, position) => ({ collectionId, storeId: scope.storeId, productId, position })));
  }
}

function collectionError(err: unknown): never {
  if (constraint(err) === "collection_store_slug_uq") throw new DomainError("slug_taken", "Alamat link sudah dipakai koleksi lain di toko ini.");
  if (constraint(err) === "collection_product_product_fk") throw new DomainError("foreign_product", "Produk tidak ditemukan di toko ini.");
  throw err;
}

export async function createCollection(scope: SellerScope, raw: unknown): Promise<number> {
  requireCap(scope, "catalog.write");
  try {
    return await inStore(scope, async ({ exec: tx }) => {
      const taken = async () => (await tx.select({ slug: collection.slug }).from(collection).where(eq(collection.storeId, scope.storeId))).map((c) => c.slug);
      const { productIds: ids, ...input } = collectionInput.parse(await withSlug(raw, "koleksi", taken));
      const [c] = await tx.insert(collection).values({ ...input, storeId: scope.storeId }).returning({ id: collection.id });
      await setMembers(tx, scope, c!.id, ids);
      return c!.id;
    });
  } catch (err) {
    collectionError(err);
  }
}

export async function updateCollection(scope: SellerScope, collectionId: number, raw: unknown): Promise<void> {
  requireCap(scope, "catalog.write");
  const { productIds: ids, ...input } = collectionInput.parse(raw);
  try {
    await inStore(scope, async ({ exec: tx }) => {
      const updated = await tx
        .update(collection)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(collection.storeId, scope.storeId), eq(collection.id, collectionId)))
        .returning({ id: collection.id });
      if (updated.length === 0) throw notFound("Koleksi");
      await setMembers(tx, scope, collectionId, ids);
    });
  } catch (err) {
    collectionError(err);
  }
}

/** The most products one "Urungkan" puts back: they travel in its token. */
export const COLLECTION_UNDO_MAX = 50;
const removedInput = z.array(z.tuple([z.number().int().positive().safe(), z.number().int().min(0).max(500)])).min(1).max(COLLECTION_UNDO_MAX);
/** "Urungkan" after products were taken out (P-09): each goes back to its place in the collection as it is now, so what others changed since stays. */
export async function restoreToCollection(scope: SellerScope, collectionId: number, raw: unknown): Promise<void> {
  requireCap(scope, "catalog.write");
  const removed = removedInput.parse(raw).sort((a, b) => a[1] - b[1]);
  try {
    await inStore(scope, async ({ exec: tx }) => {
      const [c] = await tx.update(collection).set({ updatedAt: new Date() }).where(and(eq(collection.storeId, scope.storeId), eq(collection.id, collectionId))).returning({ id: collection.id });
      if (!c) throw notFound("Koleksi");
      const now = await tx.select({ id: collectionProduct.productId }).from(collectionProduct).where(and(eq(collectionProduct.storeId, scope.storeId), eq(collectionProduct.collectionId, collectionId))).orderBy(asc(collectionProduct.position));
      const ids = now.map((m) => m.id);
      for (const [id, at] of removed) if (!ids.includes(id)) ids.splice(at, 0, id);
      await setMembers(tx, scope, collectionId, productIds.parse(ids));
    });
  } catch (err) {
    collectionError(err);
  }
}

// ---------------------------------------------------------------------------
// CMS pages.
// ---------------------------------------------------------------------------
/** Storefront and platform routes a page can never claim (DATA-6 "reserved routes"). */
export { RESERVED_PAGE_SLUGS };
export type { PageKind };

export const pageInput = z.strictObject({
  title: z.string().trim().min(1, "Judul wajib diisi.").max(200),
  slug: slug.refine((s) => !RESERVED_PAGE_SLUGS.has(s), "Alamat link ini dicadangkan untuk rute toko."),
  body: z.string().max(50_000).default(""),
  status: publish.default("draft"),
  /** D-122. An article is a page of the blog; the kind never changes. */
  kind: z.enum(PAGE_KINDS).default("page"),
  /** Articles only. Left out on a save, the cover stays. */
  coverMediaId: z.union([z.literal("").transform(() => null), z.coerce.number().int().positive()]).nullish(),
  /** Articles only. Its address is made of its letters and digits, so it needs one of them. */
  category: z.string().trim().max(40, "Nama kategori maksimal 40 karakter.").transform((v) => v.replace(/\s+/g, " ") || null).refine((v) => v === null || slugifyTitle(v), "Nama kategori harus berisi huruf.").nullish(),
});
export type PageInput = z.input<typeof pageInput>;

/**
 * SC-08 save (D-48). `save` keeps the edit as the working draft and never touches the live snapshot; `publish` saves and
 * copies the draft to the live snapshot (`discardPageDraft` and `unpublishPage` are the other two transitions).
 * The slug is the page's address and applies on every save, like a product slug.
 */
export const pageSave = pageInput.omit({ status: true, kind: true }).extend({ intent: z.enum(["save", "publish"]).default("save") });
export const PAGE_STALE_EDIT = "Halaman ini sudah diubah di tempat lain setelah kamu membukanya. Formulir sekarang menampilkan versi terbaru; ulangi perubahanmu.";

function pageError(err: unknown): never {
  if (constraint(err) === "page_store_slug_uq") throw new DomainError("slug_taken", "Alamat link sudah dipakai halaman atau artikel lain di toko ini.");
  throw err;
}

/** The cover of an article is an image of the store's library, locked like a landing page's, so `removeStoreImage` sees this use or is seen here. */
async function ownCover(tx: SellerScope["exec"], storeId: number, kind: PageKind, { coverMediaId: id, category }: { coverMediaId?: number | null | undefined; category?: string | null | undefined }) {
  if (kind !== "post" && (id || category)) throw new DomainError("page_kind", "Hanya artikel blog yang punya gambar sampul dan kategori.");
  if (!id) return;
  const [m] = await tx.select({ id: media.id }).from(media).where(and(eq(media.storeId, storeId), eq(media.id, id), isNull(media.productId))).for("key share");
  if (!m) throw notFound("Gambar sampul");
}

/** A starter text (page-starters.ts) goes live only when the seller has answered every blank. */
function assertNoBlank(p: { title: string; body: string }) {
  const blank = firstBlank(`${p.title}\n${p.body}`);
  if (blank) throw new DomainError("page_blank", `Belum bisa terbit. Isi atau hapus dulu bagian ini: ${blank}.`);
}

/** The working draft differs from the last published version (shown live while `status` is published). */
const pageDraftAhead = sql<boolean>`(${page.publishedTitle} is not null and (${page.title} is distinct from ${page.publishedTitle} or ${page.body} is distinct from ${page.publishedBody}))`;

export async function listPages(scope: SellerScope, kind: PageKind = "page") {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    return scope.exec
      .select({ id: page.id, title: page.title, slug: page.slug, status: page.status, category: page.category, draftAhead: pageDraftAhead, updatedAt: page.updatedAt })
      .from(page)
      .where(and(eq(page.storeId, scope.storeId), eq(page.kind, kind)))
      .orderBy(desc(page.id));
  });
}

/** `kind`: the editor of one kind does not open the other. */
export async function getPage(scope: SellerScope, pageId: number, kind?: PageKind) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    const [row] = await scope.exec
      .select({ ...getTableColumns(page), draftAhead: pageDraftAhead })
      .from(page)
      .where(and(eq(page.storeId, scope.storeId), eq(page.id, pageId), kind && eq(page.kind, kind)));
    return row ?? null;
  });
}

export async function createPage(scope: SellerScope, raw: unknown): Promise<number> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async (scope) => {
    const taken = async () => [...RESERVED_PAGE_SLUGS, ...(await scope.exec.select({ slug: page.slug }).from(page).where(eq(page.storeId, scope.storeId))).map((p) => p.slug)];
    const input = pageInput.parse(await withSlug(raw, (raw as { kind?: unknown } | null)?.kind === "post" ? "artikel" : "halaman", taken));
    await ownCover(scope.exec, scope.storeId, input.kind, input);
    if (input.status === "published") assertNoBlank(input);
    const live = input.status === "published" ? { publishedTitle: input.title, publishedBody: input.body, publishedAt: new Date(), firstPublishedAt: new Date() } : {};
    try {
      const [p] = await scope.exec.insert(page).values({ ...input, ...live, storeId: scope.storeId }).returning({ id: page.id });
      return p!.id;
    } catch (err) {
      pageError(err);
    }
  });
}

/** Lock the page row and refuse a save made from a form rendered before the last change (same rule as SC-03, D-44). */
async function lockPage(exec: SellerScope["exec"], storeId: number, pageId: number, expectedUpdatedAt: string | undefined) {
  const expected = expectedUpdatedAt ? new Date(expectedUpdatedAt) : null;
  if (expected && Number.isNaN(expected.getTime())) throw new DomainError("stale_edit", PAGE_STALE_EDIT);
  const [row] = await exec.select().from(page).where(and(eq(page.storeId, storeId), eq(page.id, pageId))).for("update");
  if (!row) throw notFound("Halaman");
  if (expected && row.updatedAt.getTime() !== expected.getTime()) throw new DomainError("stale_edit", PAGE_STALE_EDIT);
  return row;
}

export async function updatePage(scope: SellerScope, pageId: number, raw: unknown, opts: { expectedUpdatedAt?: string } = {}): Promise<void> {
  requireCap(scope, "catalog.write");
  const { intent, ...draft } = pageSave.parse(raw);
  if (intent === "publish") assertNoBlank(draft);
  return inStore(scope, async (scope) => {
    const row = await lockPage(scope.exec, scope.storeId, pageId, opts.expectedUpdatedAt);
    await ownCover(scope.exec, scope.storeId, row.kind, draft);
    const now = new Date();
    const live = intent === "publish" ? { status: "published" as const, publishedTitle: draft.title, publishedBody: draft.body, publishedAt: now, firstPublishedAt: row.firstPublishedAt ?? now } : {};
    try {
      await scope.exec
        .update(page)
        .set({ ...draft, ...live, updatedAt: now })
        .where(and(eq(page.storeId, scope.storeId), eq(page.id, pageId)));
    } catch (err) {
      pageError(err);
    }
  });
}

/** Throw the working draft away: title and body return to the last published version (also after an unpublish). */
export async function discardPageDraft(scope: SellerScope, pageId: number, opts: { expectedUpdatedAt?: string } = {}): Promise<void> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async (scope) => {
    const row = await lockPage(scope.exec, scope.storeId, pageId, opts.expectedUpdatedAt);
    if (row.publishedTitle === null || row.publishedBody === null)
      throw new DomainError("not_published", "Halaman ini belum pernah diterbitkan, jadi tidak ada versi terbit untuk dikembalikan.");
    await scope.exec
      .update(page)
      .set({ title: row.publishedTitle, body: row.publishedBody, updatedAt: new Date() })
      .where(and(eq(page.storeId, scope.storeId), eq(page.id, pageId)));
  });
}

/** Take the page off the storefront. The draft and the last published version both stay (publish again or discard later). */
export async function unpublishPage(scope: SellerScope, pageId: number, opts: { expectedUpdatedAt?: string } = {}): Promise<void> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async (scope) => {
    await lockPage(scope.exec, scope.storeId, pageId, opts.expectedUpdatedAt);
    await scope.exec
      .update(page)
      .set({ status: "draft", updatedAt: new Date() })
      .where(and(eq(page.storeId, scope.storeId), eq(page.id, pageId)));
  });
}

// ---------------------------------------------------------------------------
// Product media. Bytes are sniffed, never trusted from the file name or declared type
// (SEC-8), and bounded before sharp renders the stored widths (D-54, media-variants.ts).
// ---------------------------------------------------------------------------
export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
export const MEDIA_MAX_PER_PRODUCT = 10;
export type ImageMime = "image/jpeg" | "image/png" | "image/webp";
export const mediaExt: Record<ImageMime, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const be16 = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const le16 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const le24 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** Content sniffing + header dimensions for jpg/png/webp; null for anything else. */
export function sniffImage(b: Uint8Array): { mime: ImageMime; width: number; height: number } | null {
  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && ascii(b, 12, 4) === "IHDR") {
    return { mime: "image/png", width: (be16(b, 16) << 16) | be16(b, 18), height: (be16(b, 20) << 16) | be16(b, 22) };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    let i = 2;
    while (i + 9 < b.length && b[i] === 0xff) {
      const marker = b[i + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { mime: "image/jpeg", width: be16(b, i + 7), height: be16(b, i + 5) };
      }
      i += 2 + be16(b, i + 2);
    }
    return null;
  }
  if (b.length >= 30 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    const chunk = ascii(b, 12, 4);
    if (chunk === "VP8 ") return { mime: "image/webp", width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff };
    if (chunk === "VP8L") {
      const w = 1 + (((b[22]! & 0x3f) << 8) | b[21]!);
      const h = 1 + (((b[24]! & 0x0f) << 10) | (b[23]! << 2) | ((b[22]! & 0xc0) >> 6));
      return { mime: "image/webp", width: w, height: h };
    }
    if (chunk === "VP8X") return { mime: "image/webp", width: 1 + le24(b, 24), height: 1 + le24(b, 27) };
  }
  return null;
}

/** Throws a DomainError unless the bytes are a bounded jpg/png/webp image. */
export function validateImage(b: Uint8Array) {
  if (b.length === 0) throw new DomainError("empty_file", "Pilih berkas gambar.");
  if (b.length > MEDIA_MAX_BYTES) throw new DomainError("too_large", "Ukuran gambar maksimal 5 MB.");
  const img = sniffImage(b);
  if (!img) throw new DomainError("bad_type", "Berkas harus gambar JPG, PNG atau WebP.");
  if (img.width < 1 || img.height < 1 || img.width > 10_000 || img.height > 10_000) {
    throw new DomainError("bad_dims", "Dimensi gambar tidak valid (maksimal 10000 px).");
  }
  return { ...img, bytes: b.length };
}

/** Key of an uploaded original as stored before D-54 (never written now; removed with its row). */
export const mediaKey = (m: { storeId: number; id: number; mime: ImageMime }) => `${m.storeId}/${m.id}.${mediaExt[m.mime]}`;

const alt = z.string().trim().max(300);

export async function listProductMedia(scope: SellerScope, productId: number) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    return scope.exec
      .select({ id: media.id, storeId: media.storeId, alt: media.alt, mime: media.mime, width: media.width, height: media.height, position: media.position })
      .from(media)
      .where(and(eq(media.storeId, scope.storeId), eq(media.productId, productId)))
      .orderBy(asc(media.position), asc(media.id));
  });
}

/**
 * Insert the metadata row for validated bytes. Sniffing, the byte, side and pixel caps and the
 * per-product count run before sharp renders the stored widths; `persist(files)` writes them inside
 * the insert transaction, so a failed write leaves no orphan row. The row keeps the upload's type and
 * size and its upright dimensions.
 */
export async function addProductMedia(
  scope: SellerScope,
  productId: number,
  bytes: Uint8Array,
  rawAlt: unknown,
  persist: Persist = async () => {},
) {
  return addMedia(scope, productId, bytes, rawAlt, persist, async (tx) => {
    const [owned] = await tx.select({ id: product.id }).from(product).where(and(eq(product.storeId, scope.storeId), eq(product.id, productId)));
    if (!owned) throw notFound("Produk");
    const [{ n, last }] = (await tx
      .select({ n: count(), last: max(media.position) })
      .from(media)
      .where(and(eq(media.storeId, scope.storeId), eq(media.productId, productId)))) as [{ n: number; last: number | null }];
    if (n >= MEDIA_MAX_PER_PRODUCT) throw new DomainError("too_many", `Maksimal ${MEDIA_MAX_PER_PRODUCT} gambar per produk.`);
    return (last ?? -1) + 1;
  });
}

type Persist = (files: { key: string; bytes: Uint8Array }[]) => Promise<void>;
/** One upload, of a product or of the store itself. `nextPosition` also refuses what may not be added; it runs before the render and again before the insert. */
async function addMedia(scope: SellerScope, productId: number | null, bytes: Uint8Array, rawAlt: unknown, persist: Persist, nextPosition: (tx: SellerScope["exec"]) => Promise<number>) {
  requireCap(scope, "catalog.write");
  const img = validateImage(bytes);
  if (img.width * img.height > MEDIA_MAX_PIXELS) throw new DomainError("too_many_pixels", MEDIA_PIXELS_MESSAGE);
  const altText = alt.parse(rawAlt ?? "");
  await inStore(scope, ({ exec }) => nextPosition(exec)); // refuse a foreign product or an 11th image before the render (SEC-8)
  const out = await renderVariants(bytes, scope.storeId);
  return inStore(scope, async ({ exec: tx }) => {
    const position = await nextPosition(tx);
    const [m] = await tx
      .insert(media)
      .values({ storeId: scope.storeId, productId, position, alt: altText, mime: img.mime, bytes: img.bytes, width: out.width, height: out.height })
      .returning({ id: media.id });
    const files = renderedKeys({ storeId: scope.storeId, id: m!.id }, out);
    await persist(files);
    return { id: m!.id, width: out.width, height: out.height, keys: files.map((f) => f.key) };
  });
}

export async function updateMediaAlt(scope: SellerScope, mediaId: number, rawAlt: unknown): Promise<void> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async (scope) => {
    const updated = await scope.exec
      .update(media)
      .set({ alt: alt.parse(rawAlt ?? "") })
      .where(and(eq(media.storeId, scope.storeId), eq(media.id, mediaId)))
      .returning({ id: media.id });
    if (updated.length === 0) throw notFound("Gambar");
  });
}

/** Swap positions with the previous image (make it the cover sooner). */
export async function moveMediaUp(scope: SellerScope, mediaId: number): Promise<void> {
  requireCap(scope, "catalog.write");
  await inStore(scope, async ({ exec: tx }) => {
    const [m] = await tx.select().from(media).where(and(eq(media.storeId, scope.storeId), eq(media.id, mediaId)));
    if (!m || m.productId === null) throw notFound("Gambar"); // an image of the store itself has no order
    const siblings = await tx
      .select({ id: media.id, position: media.position })
      .from(media)
      .where(and(eq(media.storeId, scope.storeId), eq(media.productId, m.productId)))
      .orderBy(asc(media.position), asc(media.id));
    const i = siblings.findIndex((s) => s.id === mediaId);
    if (i <= 0) return;
    // Renumber densely so swaps stay well-defined even after deletions.
    [siblings[i - 1], siblings[i]] = [siblings[i]!, siblings[i - 1]!];
    for (const [position, s] of siblings.entries()) {
      await tx.update(media).set({ position }).where(and(eq(media.storeId, scope.storeId), eq(media.id, s.id)));
    }
  });
}

/** Delete the row; returns its storage keys (every width, and a pre-D-54 original) so the caller can unlink the files. */
export async function removeProductMedia(scope: SellerScope, mediaId: number): Promise<string[]> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async (scope) => {
    const [m] = await scope.exec
      .delete(media)
      .where(and(eq(media.storeId, scope.storeId), eq(media.id, mediaId), isNotNull(media.productId))) // an image of the store itself goes through removeStoreImage
      .returning({ id: media.id, storeId: media.storeId, mime: media.mime, width: media.width })
      .catch((err: unknown) => {
        // T-46: the promo hub banner (`promo_hub_banner_fk`) still points at this image; refuse in words, not a raw FK error.
        if (pgCode(err) === "23503") throw new DomainError("media_in_use", "Gambar ini dipakai sebagai banner halaman promo. Ganti atau hapus banner di Promosi dulu.");
        throw err;
      });
    if (!m) throw notFound("Gambar");
    return [...mediaFileKeys(m), mediaKey(m)];
  });
}

// ---------------------------------------------------------------------------
// Images of the store itself (T-182, C56): `product_id` is null. Uploaded for a banner or a landing page, with the same
// checks and stored widths as a product photo; public only while something published shows them, deleted only when unused.
// ---------------------------------------------------------------------------
export const MEDIA_MAX_PER_STORE = 50;

/** Revision `r` of a landing page shows image `media.id` in one of its blocks, or in an item of one (the photo of a testimonial). */
const showsImage = sql`(r.document @> jsonb_build_object('blocks', jsonb_build_array(jsonb_build_object('mediaId', ${media.id})))
  or r.document @> jsonb_build_object('blocks', jsonb_build_array(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('mediaId', ${media.id}))))))`;
/** Store `s` has image `media.id` in its story (D-116). */
const storyImage = sql`s.id = ${media.storeId} and s.theme_config #> '{content,story,mediaId}' = to_jsonb(${media.id})`;
/** The parts each theme shows until the seller saves a look for it, as `lookOf` reads them. */
const themeParts = sql.raw(`'${JSON.stringify(Object.fromEntries(Object.entries(THEMES).map(([t, { look }]) => [t, look.parts])))}'::jsonb`);
/**
 * Something a buyer can open now shows this image: a published article, the promo page that is switched on, the published revision of a published landing page, or the story on
 * the home page of the theme in use.
 */
const shownPublicly = sql`(exists (select 1 from ${promoHub} h where h.store_id = ${media.storeId} and h.enabled and h.banner_media_id = ${media.id})
  or exists (select 1 from ${store} s where ${storyImage} and coalesce(s.theme_config #> array['looks', s.template, 'parts'], ${themeParts} -> s.template) @> '"cerita"')
  or exists (select 1 from ${landingPage} l join ${landingPageRevision} r on r.store_id = l.store_id and r.id = l.published_revision_id
    where l.store_id = ${media.storeId} and l.status = 'published' and ${showsImage})
  or exists (select 1 from ${page} p where p.store_id = ${media.storeId} and p.status = 'published' and p.cover_media_id = ${media.id}))`;

/** Upload for the store's library. The count is taken under a lock of the store's own library, so two uploads at once cannot pass the limit. */
export async function addStoreImage(scope: SellerScope, bytes: Uint8Array, rawAlt: unknown, persist: Persist = async () => {}) {
  return addMedia(scope, null, bytes, rawAlt, persist, async (tx) => {
    await tx.execute(sql`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('bukalaris.store_images'), pg_catalog.hashtext(${String(scope.storeId)}))`);
    const n = await tx.$count(media, and(eq(media.storeId, scope.storeId), isNull(media.productId)));
    if (n >= MEDIA_MAX_PER_STORE) throw new DomainError("too_many", `Maksimal ${MEDIA_MAX_PER_STORE} gambar toko. Hapus yang tidak dipakai dulu.`);
    return 0; // the library is listed newest first
  });
}

/**
 * Where an image is used: the promo page's banner (also while the page is off), the story of the theme (also while hidden), or a landing page's draft or
 * published revision. Older revisions cannot come back, so they do not count.
 */
export type ImageUse = { kind: "promo" } | { kind: "theme" } | { kind: "landing" | "post"; id: number; title: string };
/** The place as the seller knows it. */
export const imageUseLabel = (use: ImageUse) => (use.kind === "promo" ? "Halaman promo" : use.kind === "theme" ? "Cerita toko di Tema" : use.kind === "post" ? `Artikel “${use.title}”` : `Landing page “${use.title}”`);
async function imageUses(tx: SellerScope["exec"], storeId: number, mediaId?: number): Promise<Map<number, ImageUse[]>> {
  const own = and(eq(media.storeId, storeId), isNull(media.productId), mediaId === undefined ? undefined : eq(media.id, mediaId));
  const banner = await tx.select({ id: media.id }).from(media).innerJoin(promoHub, and(eq(promoHub.storeId, media.storeId), eq(promoHub.bannerMediaId, media.id))).where(own);
  const story = await tx.select({ id: media.id }).from(media).where(and(own, sql`exists (select 1 from ${store} s where ${storyImage})`));
  const pages = await tx
    .select({ id: media.id, pageId: landingPage.id, title: landingPage.title })
    .from(media)
    .innerJoin(landingPage, eq(landingPage.storeId, media.storeId))
    .where(and(own, sql`exists (select 1 from ${landingPageRevision} r where r.store_id = ${landingPage.storeId} and r.id in (${landingPage.draftRevisionId}, ${landingPage.publishedRevisionId}) and ${showsImage})`))
    .orderBy(asc(landingPage.id));
  const posts = await tx.select({ id: media.id, pageId: page.id, title: page.title }).from(media).innerJoin(page, and(eq(page.storeId, media.storeId), eq(page.coverMediaId, media.id))).where(own).orderBy(asc(page.id));
  const uses = new Map<number, ImageUse[]>();
  const add = (id: number, use: ImageUse) => uses.set(id, [...(uses.get(id) ?? []), use]);
  for (const b of banner) add(b.id, { kind: "promo" });
  for (const m of story) add(m.id, { kind: "theme" });
  for (const p of pages) add(p.id, { kind: "landing", id: p.pageId, title: p.title });
  for (const p of posts) add(p.id, { kind: "post", id: p.pageId, title: p.title });
  return uses;
}

/** The store's library, newest first, with where each image is used. */
export async function listStoreImages(scope: SellerScope) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async ({ exec: tx }) => {
    const rows = await tx
      .select({ id: media.id, alt: media.alt, width: media.width, height: media.height })
      .from(media)
      .where(and(eq(media.storeId, scope.storeId), isNull(media.productId)))
      .orderBy(desc(media.id));
    const uses = await imageUses(tx, scope.storeId);
    return rows.map((r) => ({ ...r, uses: uses.get(r.id) ?? [] }));
  });
}

/** Any image of this store for Seller Admin's own route (its file comes from `mediaFile`), drafts included; null for another store's. */
export async function getSellerImage(scope: SellerScope, mediaId: number) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async ({ exec: tx }) => {
    const [m] = await tx.select({ id: media.id, storeId: media.storeId, width: media.width }).from(media).where(and(eq(media.storeId, scope.storeId), eq(media.id, mediaId)));
    return m ?? null;
  });
}

/**
 * Delete an unused image of the store; returns its files, which the caller removes after the commit. The row is locked before the uses are read, and a
 * landing page save locks the images it names (`assertReferences`), as the banner's foreign key does: a use saved meanwhile is seen here, or refused there.
 */
export async function removeStoreImage(scope: SellerScope, mediaId: number): Promise<string[]> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async ({ exec: tx }) => {
    const mine = and(eq(media.storeId, scope.storeId), eq(media.id, mediaId), isNull(media.productId));
    const [m] = await tx.select({ id: media.id, storeId: media.storeId, width: media.width }).from(media).where(mine).for("update");
    if (!m) throw notFound("Gambar");
    const [use] = (await imageUses(tx, scope.storeId, mediaId)).get(mediaId) ?? [];
    if (use) throw new DomainError("media_in_use", `Gambar ini masih dipakai: ${imageUseLabel(use)}. Ganti dulu gambarnya di sana.`);
    await tx.delete(media).where(mine);
    return mediaFileKeys(m);
  });
}

// ---------------------------------------------------------------------------
// Storefront reads: only this store's published content.
// ---------------------------------------------------------------------------
/** What a storefront `<img>` needs; the URL and its widths follow from id and width (media-variants.ts). */
export type Cover = { id: number; alt: string; width: number; height: number };
export const coverOf = (m: Cover): Cover => ({ id: m.id, alt: m.alt, width: m.width, height: m.height });

/** Store profile for the storefront shell: layout, theme with its look and content (D-116), description, WhatsApp, public contact, accent and logo (T-136). */
export async function getStorefrontStore(scope: StorefrontScope) {
  return inStore(scope, async (scope) => {
    const [row] = await scope.exec
      .select({ description: store.description, whatsapp: store.whatsapp, theme: store.theme, template: store.template, themeConfig: store.themeConfig, accent: store.accent, ...pauseColumns, ...contactColumns, ...logoColumns })
      .from(store)
      .where(eq(store.id, scope.storeId));
    const { version, width, height, themeConfig, ...profile } = row!;
    return { ...profile, ...themeOf(profile.template, themeConfig), logo: logoOf({ version, width, height }) };
  });
}

/**
 * Metadata for the public media route (its file comes from `mediaFile`); null when the image is not this store's, or is an image of the store itself that
 * nothing published shows (C56). A product image comes with its product's status, which the route checks; `productStatus` null is a store image in use.
 */
export async function getPublicMedia(scope: StorefrontScope, mediaId: number) {
  return inStore(scope, async (scope) => {
    const [m] = await scope.exec
      .select({ id: media.id, storeId: media.storeId, width: media.width, productStatus: product.status })
      .from(media)
      .leftJoin(product, and(eq(product.storeId, media.storeId), eq(product.id, media.productId)))
      .where(and(eq(media.storeId, scope.storeId), eq(media.id, mediaId), or(isNotNull(media.productId), shownPublicly)));
    return m ?? null;
  });
}

/** Cover image (position 0) per product for listings. */
export async function coverImages(scope: StorefrontScope | SellerScope, ids: number[]): Promise<Map<number, Cover>> {
  return inStore(scope, async (scope) => {
    const out = new Map<number, Cover>();
    if (ids.length === 0) return out;
    const rows = await scope.exec
      .select({ id: media.id, storeId: media.storeId, productId: media.productId, alt: media.alt, mime: media.mime, width: media.width, height: media.height })
      .from(media)
      .where(and(eq(media.storeId, scope.storeId), inArray(media.productId, ids)))
      .orderBy(asc(media.position), asc(media.id));
    for (const r of rows) if (r.productId !== null && !out.has(r.productId)) out.set(r.productId, coverOf(r));
    return out;
  });
}

/** All images of one published product, in order. A wide picture that serves as the promo banner lives on a product too, but is no picture of it. */
export async function publishedProductImages(scope: StorefrontScope, productId: number): Promise<Cover[]> {
  return inStore(scope, async (scope) => {
    const rows = await scope.exec
      .select({ id: media.id, storeId: media.storeId, alt: media.alt, mime: media.mime, width: media.width, height: media.height })
      .from(media)
      .innerJoin(product, and(eq(product.storeId, media.storeId), eq(product.id, media.productId)))
      .where(and(eq(media.storeId, scope.storeId), eq(media.productId, productId), eq(product.status, "active"),
        sql`not (${media.width} >= 2 * ${media.height} and exists (select 1 from ${promoHub} h where h.store_id = ${media.storeId} and h.banner_media_id = ${media.id}))`))
      .orderBy(asc(media.position), asc(media.id));
    return rows.map(coverOf);
  });
}

export async function listPublishedCollections(scope: StorefrontScope | SellerScope) {
  return inStore(scope, async (scope) => {
    return scope.exec
      .select({ id: collection.id, title: collection.title, slug: collection.slug, description: collection.description })
      .from(collection)
      .where(and(eq(collection.storeId, scope.storeId), eq(collection.status, "published")))
      .orderBy(asc(collection.id));
  });
}

const sellable = (scope: StorefrontScope) => and(eq(product.storeId, scope.storeId), eq(product.status, "active"));
const card = {
  id: product.id,
  catalogId: product.catalogId,
  title: product.title,
  slug: product.slug,
  minPrice: sql<number | null>`min(${variant.price})`.mapWith(Number),
  /** Every variant tracks stock and has none left: the product page's own rule, so untracked stock (the digital default) never counts as sold out. */
  soldOut: sql<boolean>`bool_and(${variant.trackStock} and ${variant.stock} <= 0)`,
};

/** SF-03/SF-04 sort (`?sort=`): `default` keeps the collection order (or A–Z in search); anything unknown falls back to it. */
export const PRODUCT_SORTS = ["default", "price_asc", "price_desc", "newest"] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];
export const toProductSort = (v: unknown): ProductSort => ((PRODUCT_SORTS as readonly unknown[]).includes(v) ? (v as ProductSort) : "default");

/** What a buyer narrows a collection or a search to. The prices are compared with the one the card shows now, a running flash price included. */
export type ProductFilter = { min?: number; max?: number; available?: boolean };
/** `?min=&maks=&tersedia=1`. "150.000" counts as 150000; anything that is no whole rupiah amount is ignored. */
export function toProductFilter(q: { min?: unknown; maks?: unknown; tersedia?: unknown }): ProductFilter {
  const rupiah = (v: unknown) => (typeof v === "string" && /^\s*(?:[0-9]{1,10}|[0-9]{1,3}(?:\.[0-9]{3}){1,3})\s*$/.test(v) && Number(v.replace(/\D/g, ""))) || undefined;
  const min = rupiah(q.min), max = rupiah(q.maks);
  return { ...(min && { min }), ...(max && { max }), ...(q.tersedia === "1" && { available: true }) };
}
export const isFiltered = (f: ProductFilter) => Object.keys(f).length > 0;
const matchesFilter = (f: ProductFilter) =>
  and(f.min ? sql`${shownPrice} >= ${f.min}::bigint` : undefined, f.max ? sql`${shownPrice} <= ${f.max}::bigint` : undefined, f.available ? sql`not ${card.soldOut}` : undefined);

/**
 * A storefront list order: a sort key and its direction, then a tiebreak, so the order is stable between requests (D-46) and a
 * keyset page can resume after any row (D-51). Price is the lowest variant price; `newest` keys on `created_at` in whole
 * microseconds, the exact value a cursor carries. Sorted lists break ties on the public catalog id, which follows creation
 * order like the id, so no database id reaches a storefront cursor (D-8); the Storefront API's unsorted list keys on the
 * product id itself (`byId`, D-47).
 */
type ListOrder = { key: SQL; desc: boolean; tie: SQL; tieDesc: boolean };
const listOrder = (sort: ProductSort, fallback: SQL): ListOrder => {
  const tie = sql`${product.catalogId}`;
  if (sort === "price_asc") return { key: sql`min(${variant.price})`, desc: false, tie, tieDesc: false };
  if (sort === "price_desc") return { key: sql`min(${variant.price})`, desc: true, tie, tieDesc: false };
  if (sort === "newest") return { key: sql`(extract(epoch from ${product.createdAt}) * 1000000)::bigint`, desc: true, tie, tieDesc: true };
  return { key: fallback, desc: false, tie, tieDesc: false };
};
const byId: ListOrder = { key: sql`${product.id}`, desc: false, tie: sql`${product.id}`, tieDesc: false };
const orderOf = (o: ListOrder) => [o.desc ? desc(o.key) : asc(o.key), o.tieDesc ? desc(o.tie) : asc(o.tie)];
/**
 * Rows strictly after `(key, tie)` in order `o`. The first conjunct (`key >= K`, `<= K` descending) is the bound an index can
 * seek on: inside the OR alone the planner filtered every earlier row (D-51 review). The OR is the exact keyset. Cursor values
 * are compared as bigint, so a forged one cannot overflow an integer column.
 */
const afterRow = (o: ListOrder, key: string, tie: string) => {
  const k = sql`${key}::bigint`;
  return and(
    o.desc ? sql`${o.key} <= ${k}` : sql`${o.key} >= ${k}`,
    or(o.desc ? sql`${o.key} < ${k}` : sql`${o.key} > ${k}`, and(sql`${o.key} = ${k}`, o.tieDesc ? sql`${o.tie} < ${tie}::bigint` : sql`${o.tie} > ${tie}::bigint`)),
  );
};

/** Published collection of this store (SF-02 header and title); its products come a page at a time from `listPublishedProductPage`. */
export async function getPublishedCollection(scope: StorefrontScope, slugValue: string) {
  return inStore(scope, async (scope) => {
    const [c] = await scope.exec
      .select({ id: collection.id, title: collection.title, slug: collection.slug, description: collection.description })
      .from(collection)
      .where(and(eq(collection.storeId, scope.storeId), eq(collection.status, "published"), eq(collection.slug, slugValue)));
    return c ?? null;
  });
}

export async function listPublishedPages(scope: StorefrontScope | SellerScope) {
  return inStore(scope, async (scope) => {
    return scope.exec
      .select({ id: page.id, title: sql<string>`${page.publishedTitle}`, slug: page.slug })
      .from(page)
      .where(and(eq(page.storeId, scope.storeId), eq(page.kind, "page"), eq(page.status, "published")))
      .orderBy(asc(page.id));
  });
}

export async function getPublishedPage(scope: StorefrontScope, slugValue: string) {
  return inStore(scope, async (scope) => {
    const [p] = await scope.exec
      // The live snapshot only (D-48): a saved draft of a published page never reaches the storefront.
      .select({ id: page.id, title: sql<string>`${page.publishedTitle}`, slug: page.slug, body: sql<string>`${page.publishedBody}`, publishedAt: page.publishedAt })
      .from(page)
      .where(and(eq(page.storeId, scope.storeId), eq(page.kind, "page"), eq(page.status, "published"), eq(page.slug, slugValue)));
    return p ?? null;
  });
}

// D-122: the blog. Buyers see the live snapshot, newest article first.
const published = (scope: StorefrontScope | SellerScope) => and(eq(page.storeId, scope.storeId), eq(page.kind, "post"), eq(page.status, "published"));
const postCard = {
  id: page.id,
  title: sql<string>`${page.publishedTitle}`,
  slug: page.slug,
  category: page.category,
  /** The first words of the text: enough for a card and a description. */
  start: sql<string>`left(${page.publishedBody}, 600)`,
  firstPublishedAt: sql<Date>`${page.firstPublishedAt}`.mapWith(page.firstPublishedAt),
  publishedAt: sql<Date>`${page.publishedAt}`.mapWith(page.publishedAt),
  cover: { id: media.id, alt: media.alt, width: media.width, height: media.height },
};
const coverJoin = and(eq(media.storeId, page.storeId), eq(media.id, page.coverMediaId));

/** The store has an article to read, so the menu may lead to the blog. */
export async function hasPublishedPosts(scope: StorefrontScope | SellerScope): Promise<boolean> {
  return inStore(scope, async ({ exec }) => (await exec.select({ id: page.id }).from(page).where(published(scope)).limit(1)).length > 0);
}

export const POSTS_PER_PAGE = 12;
/** The categories with a published article, by name. Two spellings with one address count as one. */
export async function listPostCategories(scope: StorefrontScope): Promise<{ name: string; slug: string }[]> {
  return inStore(scope, async ({ exec }) => {
    const rows = await exec.selectDistinct({ name: page.category }).from(page).where(and(published(scope), isNotNull(page.category))).orderBy(asc(page.category));
    return [...new Map(rows.map((r) => [slugifyTitle(r.name!)!, r.name!])).entries()].map(([slug, name]) => ({ slug, name }));
  });
}
/** One page of the blog and how many articles there are. `except`: the article being read, for "Artikel lain". */
export async function listPublishedPosts(scope: StorefrontScope, { page: n = 1, limit = POSTS_PER_PAGE, except, category }: { page?: number; limit?: number; except?: number; /** The slug of one. */ category?: string } = {}) {
  return inStore(scope, async ({ exec }) => {
    const names = category === undefined ? [] : (await exec.selectDistinct({ name: page.category }).from(page).where(and(published(scope), isNotNull(page.category)))).flatMap((r) => (slugifyTitle(r.name!) === category ? [r.name!] : []));
    const where = and(published(scope), except === undefined ? undefined : ne(page.id, except), category === undefined ? undefined : inArray(page.category, names));
    const posts = await exec.select(postCard).from(page).leftJoin(media, coverJoin).where(where).orderBy(desc(page.firstPublishedAt), desc(page.id)).limit(limit).offset((n - 1) * limit);
    return { posts, total: await exec.$count(page, where) };
  });
}

export async function getPublishedPost(scope: StorefrontScope, slugValue: string) {
  return inStore(scope, async ({ exec }) => {
    const [p] = await exec.select({ ...postCard, body: sql<string>`${page.publishedBody}` }).from(page).leftJoin(media, coverJoin).where(and(published(scope), eq(page.slug, slugValue)));
    return p ?? null;
  });
}

/** The sitemap protocol's own limit for one file. */
export const SITEMAP_MAX = 50_000;
/**
 * C38: the public addresses of this store below its own base, with the day they last changed: the home, published collections and pages, then the
 * newest products up to the limit.
 */
export async function storefrontSitemap(scope: StorefrontScope, max = SITEMAP_MAX): Promise<{ path: string; updatedAt?: Date }[]> {
  return inStore(scope, async (scope) => {
    const collections = await scope.exec.select({ slug: collection.slug, updatedAt: collection.updatedAt }).from(collection)
      .where(and(eq(collection.storeId, scope.storeId), eq(collection.status, "published"))).orderBy(asc(collection.id)).limit(max);
    const pages = await scope.exec.select({ slug: page.slug, kind: page.kind, publishedAt: page.publishedAt }).from(page)
      .where(and(eq(page.storeId, scope.storeId), eq(page.status, "published"))).orderBy(asc(page.id)).limit(max);
    const products = await scope.exec.select({ slug: product.slug, catalogId: product.catalogId, updatedAt: product.updatedAt }).from(product)
      .where(sellable(scope)).orderBy(desc(product.id)).limit(max);
    return [
      { path: "" },
      ...collections.map((c) => ({ path: `/kategori/${c.slug}`, updatedAt: c.updatedAt })),
      ...(pages.some((p) => p.kind === "post") ? [{ path: "/blog" }] : []),
      ...pages.map((p) => ({ path: p.kind === "post" ? `/blog/${p.slug}` : `/${p.slug}`, ...(p.publishedAt && { updatedAt: p.publishedAt }) })),
      ...products.map((p) => ({ path: `/produk/${canonicalSlug(p)}`, updatedAt: p.updatedAt })),
    ].slice(0, max);
  });
}

const searchQuery = z.string().trim().max(100);
// lazy: ILIKE is enough for catalogs of hundreds of products; upgrade to tsvector + GIN when sellers exceed that.
const matchesText = (q: string) => {
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return or(ilike(product.title, pattern), ilike(product.description, pattern));
};

/** Case-insensitive substring search over title/description of this store's active products; at most `limit`, and `more` says some were left out. */
export async function searchPublishedProducts(scope: StorefrontScope, rawQ: unknown, sort: ProductSort = "default", limit = 24, filter: ProductFilter = {}) {
  return inStore(scope, async (scope) => {
    const q = searchQuery.parse(typeof rawQ === "string" ? rawQ : "");
    if (q.length === 0) return { q, products: [], more: false };
    const products = await scope.exec
      .select(card)
      .from(product)
      .innerJoin(variant, and(eq(variant.storeId, product.storeId), eq(variant.productId, product.id), eq(variant.hidden, false)))
      .where(and(sellable(scope), matchesText(q)))
      .groupBy(product.id)
      .having(matchesFilter(filter))
      .orderBy(...orderOf(listOrder(sort, sql`${product.title}`)))
      .limit(limit + 1);
    return { q, products: products.slice(0, limit), more: products.length > limit };
  });
}

/**
 * One keyset page of this store's active products, so a cursor stays valid while the seller adds or archives products: the
 * Storefront API v1 list (T-16, HTTP-05) and the storefront home and collection grids (SF-01/SF-02, D-51). `q` uses the SF-03
 * search match; `collection` narrows to one published collection (404 when there is none) and its header comes back with the
 * page. Without `sort` the order is the product id and the cursor is the last id (D-47); with `sort` the order is D-46's
 * (`default`: the collection order) and the cursor is opaque and bound to that sort and collection. Every bad value, cursor
 * included, is a ZodError: the API route answers 400, the storefront shows the first page.
 */
export const productPageQuery = z.object({
  limit: z.coerce.number().int("limit harus bilangan bulat.").min(1, "limit minimal 1.").max(100, "limit maksimal 100.").default(25),
  cursor: z.string().regex(/^[1-9][0-9]{0,14}$/, "cursor tidak valid.").optional(), // ≤ 15 digits: always a safe integer
  q: searchQuery.optional(),
  collection: slug.optional(),
});
const sortedPageQuery = productPageQuery.extend({ cursor: z.string().regex(/^[A-Za-z0-9_-]{1,300}$/, "cursor tidak valid.").optional() });

/**
 * D-51 cursor of a sorted page: base64url of `<sort>.<collection slug, empty store-wide>.<sort key>.<catalog id>` of the last
 * row, and of a filtered list also `.<filter>`. No database id (D-8); a slug never contains a dot. Unsigned: the store comes from the scope, so a forged value only picks
 * a starting point in this store's list.
 */
const sortCursor = (sort: ProductSort, collection: string, key: string, catalogId: string, filter: ProductFilter) =>
  Buffer.from(`${sort}.${collection}.${key}.${catalogId}${filterTag(filter)}`).toString("base64url");
const filterTag = (f: ProductFilter) => (isFiltered(f) ? `.${f.min ?? ""}-${f.max ?? ""}-${f.available ? 1 : 0}` : "");
/** The row a sorted cursor resumes after; null when it is malformed or was issued for another sort, collection or filter. */
function readSortCursor(raw: string, sort: ProductSort, collection: string, filter: ProductFilter) {
  // Key: at most 18 digits, always inside bigint. Catalog id: the shape `isCatalogId` (catalog.ts) accepts.
  const m = /^([a-z_]+)\.([a-z0-9-]*)\.(-?[0-9]{1,18})\.([1-9][0-9]{4,17})(\.[0-9]*-[0-9]*-[01])?$/.exec(Buffer.from(raw, "base64url").toString());
  return m && m[1] === sort && m[2] === collection && (m[5] ?? "") === filterTag(filter) ? { key: m[3]!, tie: m[4]! } : null;
}

export async function listPublishedProductPage(scope: StorefrontScope, raw: unknown, sort?: ProductSort, filter: ProductFilter = {}) {
  const input = (sort ? sortedPageQuery : productPageQuery).parse(raw);
  return inStore(scope, async (scope) => {
    const c = input.collection ? await getPublishedCollection(scope, input.collection) : null;
    if (input.collection && !c) throw new DomainError("not_found", "Koleksi tidak ditemukan.");
    // Store-wide, the `default` sort falls back to the catalog id: the cursor key never carries a database id (D-8).
    const o = sort ? listOrder(sort, c ? sql`${collectionProduct.position}` : sql`${product.catalogId}`) : byId;
    const from = !input.cursor ? undefined : sort ? readSortCursor(input.cursor, sort, c?.slug ?? "", filter) : { key: input.cursor, tie: input.cursor };
    if (from === null) throw new z.ZodError([{ code: "custom", path: ["cursor"], message: "cursor tidak valid.", input: input.cursor }]);
    let rows = scope.exec
      .select({ ...card, sortKey: sql<string>`${o.key}`.mapWith(String) })
      .from(product)
      .innerJoin(variant, and(eq(variant.storeId, product.storeId), eq(variant.productId, product.id), eq(variant.hidden, false)))
      .$dynamic();
    if (c) rows = rows.innerJoin(collectionProduct, and(eq(collectionProduct.storeId, product.storeId), eq(collectionProduct.collectionId, c.id), eq(collectionProduct.productId, product.id)));
    const found = await rows
      .where(and(sellable(scope), input.q ? matchesText(input.q) : undefined))
      .groupBy(product.id, ...(c ? [collectionProduct.position] : []))
      .having(and(from && afterRow(o, from.key, from.tie), matchesFilter(filter)))
      .orderBy(...orderOf(o))
      .limit(input.limit + 1);
    const products = found.slice(0, input.limit);
    const last = found.length > input.limit ? products.at(-1)! : null;
    return { collection: c, products, nextCursor: last && (sort ? sortCursor(sort, c?.slug ?? "", last.sortKey, last.catalogId, filter) : String(last.id)) };
  });
}

// ---------------------------------------------------------------------------
// Super Admin store detail and creation (SA-03). Cross-store reads need an OperatorScope.
// ---------------------------------------------------------------------------
export const storeCreateInput = z.strictObject({
  slug: slug
    .max(63)
    .refine((s) => !isReservedHostLabel(s) && validClaimableLabel(s), "Slug toko ini dicadangkan oleh platform."),
  name: z.string().trim().min(1, "Nama toko wajib diisi.").max(200),
  ownerEmail: z.email("Email pemilik tidak valid.").trim().toLowerCase(),
});

/** To a person who already has an account: the store is theirs without an invitation, and its trial runs from now. */
const newStoreMail = (to: string, name: string) => {
  const app = surfaceOriginsFromEnv().appOrigin;
  return { to, subject: `Toko ${name} sudah dibuat untukmu`, text: `Kamu sekarang pemilik toko ${name} di Bukalaris. Masa cobanya sudah berjalan.\n\nMasuk dengan akun yang sudah kamu punya: ${app}/seller\nTanggal berakhirnya masa coba ada di halaman Langganan: ${app}/seller/billing` };
};

/**
 * Create a store for its first owner's e-mail. An existing account becomes the owner at once and gets a mail that says so; an address without an account gets an owner
 * invitation (T-160), committed together with the store. Without `acceptUrl` an unknown address is refused.
 */
export async function createStoreForOwnerEmail(op: OperatorScope, raw: unknown, acceptUrl?: (token: string) => string): Promise<number> {
  await requirePlatformCap(op, "tenants.manage");
  const input = storeCreateInput.parse(raw);
  const [owner] = await op.exec.select({ id: user.id }).from(user).where(eq(user.email, input.ownerEmail));
  if (!owner && !acceptUrl) throw new DomainError("owner_not_found", "Tidak ada pengguna dengan email itu.");
  try {
    return await op.exec.transaction(async (tx) => {
      const [s] = await tx.insert(store).values({ slug: input.slug, name: input.name }).returning({ id: store.id });
      if (owner) {
        await tx.insert(membership).values({ storeId: s!.id, userId: owner.id, role: "owner" });
        await dbMailer(tx).send(newStoreMail(input.ownerEmail, input.name));
      }
      else await inviteFirstOwner(tx, { storeId: s!.id, storeName: input.name, email: input.ownerEmail, operatorId: op.userId }, acceptUrl!);
      await tx.insert(auditLog).values({ actorUserId: op.userId, storeId: s!.id, action: "store.create", reason: `owner ${maskEmail(input.ownerEmail)}` }); // PRIV-9: an audit reason never carries a raw contact
      await tx.insert(accountStatusEvent).values({ subjectKind: "store", subjectId: String(s!.id), fromStatus: null, toStatus: "active", reasonCode: "store_created", actorUserId: op.userId });
      return s!.id;
    });
  } catch (err) {
    if (constraint(err) === "store_slug_unique") throw new DomainError("slug_taken", "Slug toko sudah dipakai.");
    throw err;
  }
}

/** T-160: send the owner invitation of a store without members again (it expired, or the address was wrong). `ownerEmail` null: to the address of the open one. */
export async function reinviteStoreOwner(op: OperatorScope, storeId: number, ownerEmail: string | null, acceptUrl: (token: string) => string): Promise<void> {
  await requirePlatformCap(op, "tenants.manage");
  await op.exec.transaction(async (tx) => {
    // `no key update`: two operators take turns, while an acceptance in progress can still add its member (a full lock deadlocks with it).
    const [s] = await tx.select({ name: store.name }).from(store).where(eq(store.id, storeId)).for("no key update");
    if (!s) throw new DomainError("not_found", "Toko tidak ditemukan.");
    const email = ownerEmail ?? (await openOwnerInvitation(tx, storeId))?.email;
    if (email === undefined) throw new DomainError("not_found", "Tidak ada undangan yang bisa dikirim ulang. Isi email pemiliknya.");
    await inviteFirstOwner(tx, { storeId, storeName: s.name, email, operatorId: op.userId }, acceptUrl);
  });
}

const oneLine = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const storeIdentityInput = storeCreateInput.pick({ name: true }).extend({
  slug: z.string().trim().toLowerCase(),
  /** What the form showed. A change made meanwhile (the seller renames the store too) is never overwritten unseen. */
  was: z.strictObject({ slug: z.string().max(80), name: z.string().max(200) }),
  reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(200),
});
/**
 * T-199: correct a store's name, and its address while it has no order at all. The address is read from the row everywhere (hosts, feeds, links, mails); the
 * affiliate catalog is the one copy and is written again here. The old address stops working at once and is free for another store: there is no redirect, which is
 * why a store with orders, whose buyers hold links, keeps its address.
 */
export async function updateStoreIdentity(op: OperatorScope, storeId: number, raw: unknown): Promise<void> {
  await requirePlatformCap(op, "tenants.manage");
  const i = storeIdentityInput.parse(raw);
  const moves = i.slug !== i.was.slug;
  if (moves) storeCreateInput.shape.slug.parse(i.slug); // only a new address: a store that got its address before the label was reserved can still be renamed
  if (!moves && i.name === i.was.name) throw new DomainError("invalid", "Tidak ada yang berubah.");
  const demo = DEMO_STORE_SLUGS.slice(0, -1);
  // The demo reset deletes every store of this prefix, and the figures over all stores leave them out.
  if (moves && (i.slug.startsWith(demo) || i.was.slug.startsWith(demo))) throw new DomainError("slug_reserved", `Alamat berawalan ${demo} khusus toko contoh.`);
  const changed = [i.name !== i.was.name && `nama: ${oneLine(i.was.name, 60)} → ${oneLine(i.name, 60)}`, moves && `alamat: ${i.was.slug} → ${i.slug}`].filter(Boolean).join("; ");
  try {
    await governed(op, { capability: "tenants.manage", action: "store.identity", subjectKind: "store", subjectId: String(storeId), storeId, reasonCode: moves ? "store_address_changed" : "store_renamed", reason: `${changed}. ${i.reason}` }, async (tx) => {
      // An order in flight holds the store row shared until it commits, so after this lock the count below sees it.
      const [s] = await lockProduct(tx, () => tx.select({ slug: store.slug, name: store.name }).from(store).where(eq(store.id, storeId)).for(moves ? "update" : "no key update"), STORE_BUSY);
      if (!s) throw new DomainError("not_found", "Toko tidak ditemukan.");
      if (s.slug !== i.was.slug || s.name !== i.was.name) throw new DomainError("conflict", "Nama atau alamat toko ini baru saja diubah. Muat ulang halaman, lalu coba lagi.");
      if (moves && (await tx.select({ id: order.id }).from(order).where(eq(order.storeId, storeId)).limit(1)).length) throw new DomainError("store_has_orders", "Toko ini sudah punya pesanan, jadi alamatnya tidak bisa diganti.");
      await tx.update(store).set({ name: i.name, slug: i.slug }).where(eq(store.id, storeId));
      // The projection writes newer revisions only, and this change has none: start its rows again.
      await tx.delete(affiliateCatalog).where(eq(affiliateCatalog.storeId, storeId));
      await projectOffers(tx, storeId);
    });
  } catch (err) {
    if (constraint(err) === "store_slug_unique") throw new DomainError("slug_taken", "Slug toko sudah dipakai.");
    throw err;
  }
}

const customThemeInput = z.strictObject({
  template: z.enum(CUSTOM_TEMPLATES).nullable(),
  /** What the form showed, so a change by another person is never overwritten unseen. */
  was: z.enum(CUSTOM_TEMPLATES).nullable(),
  reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(200),
});
/**
 * D-120: gives a store its custom theme, or takes it back (`null`). Giving only offers it: the seller puts it in use. Taking back a theme that is in use
 * returns the store to Etalase in the same step; its settings and content stay, so giving it again brings the same look back.
 */
export async function setStoreCustomTheme(op: OperatorScope, storeId: number, raw: unknown): Promise<void> {
  await requirePlatformCap(op, "tenants.manage");
  const i = customThemeInput.parse(raw);
  if (i.template === i.was) throw new DomainError("invalid", "Tidak ada yang berubah.");
  await governed(op, { capability: "tenants.manage", action: "store.custom_theme", subjectKind: "store", subjectId: String(storeId), storeId, reasonCode: i.template ? "custom_theme_given" : "custom_theme_taken", reason: `${i.was ?? "tanpa"} → ${i.template ?? "tanpa"}. ${i.reason}` }, async (tx) => {
    const [s] = await lockProduct(tx, () => tx.select({ template: store.template, custom: store.customTemplate }).from(store).where(eq(store.id, storeId)).for("no key update"), STORE_BUSY);
    if (!s) throw new DomainError("not_found", "Toko tidak ditemukan.");
    if (s.custom !== i.was) throw new DomainError("conflict", "Tema custom toko ini baru saja diubah. Muat ulang halaman, lalu coba lagi.");
    await tx.update(store).set({ customTemplate: i.template, ...(s.template === s.custom && { template: "etalase" as const }) }).where(eq(store.id, storeId));
  });
}

/** Needs `tenants.read`; the audit rows are included only for an operator who also holds `audit.read` (otherwise `audit` is null). */
export async function getStoreDetail(op: OperatorScope, storeId: number) {
  await requirePlatformCap(op, "tenants.read");
  const [s] = await op.exec.select({ ...getTableColumns(store), pausedUntil: pauseColumns.closedUntil }).from(store).where(eq(store.id, storeId));
  if (!s) return null;
  const n = async (table: typeof product | typeof order | typeof membership | typeof collection | typeof page | typeof media) => {
    const [{ c }] = (await op.exec.select({ c: count() }).from(table).where(eq(table.storeId, storeId))) as [{ c: number }];
    return c;
  };
  const [products, orders, members, collections, pages, images] = await Promise.all([n(product), n(order), n(membership), n(collection), n(page), n(media)]);
  // PRIV-9: the team summary carries masked contact only (masked in the data layer), and the read is recorded as a masked access event.
  const { members: team, invitation } = await withPersonalDataAccess(op, { capability: "tenants.read", targetKind: "store", targetId: String(storeId), fieldClass: "email", purposeCode: "support_case", reason: "ringkasan tim di detail toko", accessLevel: "masked" }, async (tx) => {
    const rows = await tx
      .select({ userId: user.id, email: user.email, name: user.name, role: membership.role })
      .from(membership)
      .innerJoin(user, eq(user.id, membership.userId))
      .where(eq(membership.storeId, storeId))
      .orderBy(asc(membership.role), asc(user.email));
    const open = rows.length === 0 ? await openOwnerInvitation(tx, storeId) : null;
    return { members: rows.map((r) => ({ userId: r.userId, email: maskEmail(r.email), name: maskName(r.name), role: r.role })), invitation: open && { ...open, email: maskEmail(open.email) } };
  });
  const audit = (await hasPlatformCap(op, "audit.read")) ? (await op.exec.select().from(auditLog).where(auditOfStore(storeId)).orderBy(desc(auditLog.id)).limit(20)).map(auditView) : null; // the same allowlist as /admin/audit
  return { ...s, counts: { products, orders, members, collections, pages, images }, members: team, invitation, audit };
}
