import { z } from "zod";
import { type CustomTemplate, type Template, TEMPLATES } from "../schema.ts";

// D-116: how a store's theme looks. Rules only, no database: the storefront, the seller's editor and the save read the same table.
// Every theme keeps its own look while another one is in use; the content (announcement, chosen collection, story) belongs to the store and shows in each.

/** The parts of a home page. A theme offers some of them (`THEMES`); the seller orders and hides those. `produk`, the list of every product, always stays. */
export const HOME_PARTS = ["banner", "voucher", "flash", "koleksi", "pilihan", "cerita", "ulasan", "produk"] as const;
export type HomePart = (typeof HOME_PARTS)[number];

const LOOK = {
  heading: z.enum(["sans", "serif"]),
  /** Corners of photos, buttons and fields. */
  corner: z.enum(["siku", "halus", "bulat"]),
  /** Ground of the page; its tokens are in globals.css (`data-ground`) and measured by scripts/token-contrast.mjs. */
  ground: z.enum(["putih", "hangat", "abu"]),
  /** Shape of the photo on a product card. */
  photo: z.enum(["kotak", "tegak", "asli"]),
  /** Product cards beside each other on a wide page, and on a phone. */
  wide: z.enum(["3", "4", "5"]),
  phone: z.enum(["1", "2"]),
  logo: z.enum(["kiri", "tengah"]),
  /** Rating of shown reviews on a product card. */
  rating: z.boolean(),
  /** Bar at the bottom of a phone (D-114). */
  bar: z.boolean(),
};
type Choices = { [K in keyof typeof LOOK]: z.output<(typeof LOOK)[K]> };
export type LookChoice = keyof Choices;
export type Look = Choices & { /** The shown parts, in order. */ parts: HomePart[] };

type Theme = { look: Look; /** What the seller may choose; a choice that is not listed stays as `look` has it. */ offers: { [K in LookChoice]?: readonly Choices[K][] }; parts: readonly HomePart[] };
const SHAPE = { heading: ["sans", "serif"], corner: ["siku", "halus", "bulat"], ground: ["putih", "hangat", "abu"] } as const;
const YES_NO = [true, false] as const;

// Many products: offers first, a dense grid, search at hand.
const ETALASE: Theme = {
  look: { heading: "sans", corner: "halus", ground: "putih", photo: "kotak", wide: "4", phone: "2", logo: "kiri", rating: true, bar: true, parts: ["banner", "voucher", "flash", "produk"] },
  offers: { ...SHAPE, photo: ["kotak", "tegak"], wide: ["3", "4", "5"], phone: ["2", "1"], rating: YES_NO, bar: YES_NO },
  parts: ["banner", "voucher", "flash", "pilihan", "cerita", "ulasan", "produk"], // the collections are tabs over the product list
};

export const THEMES: Record<Template, Theme> = {
  etalase: ETALASE,
  // A calm shop window: one large picture, few words, much air.
  minimalis: {
    look: { heading: "sans", corner: "siku", ground: "putih", photo: "tegak", wide: "4", phone: "2", logo: "tengah", rating: false, bar: false, parts: ["banner", "pilihan", "koleksi", "cerita", "produk"] },
    offers: { ...SHAPE, photo: ["tegak", "kotak"], wide: ["3", "4"], phone: ["2", "1"], logo: ["tengah", "kiri"], rating: YES_NO, bar: YES_NO },
    parts: ["banner", "voucher", "flash", "koleksi", "pilihan", "cerita", "ulasan", "produk"],
  },
  // A wall of photos in their own height.
  galeri: {
    look: { heading: "sans", corner: "bulat", ground: "putih", photo: "asli", wide: "5", phone: "2", logo: "kiri", rating: false, bar: true, parts: ["flash", "produk"] },
    offers: { ...SHAPE, photo: ["asli", "tegak"], wide: ["5", "4", "3"], rating: YES_NO, bar: YES_NO },
    parts: ["banner", "voucher", "flash", "pilihan", "cerita", "ulasan", "produk"], // the collections are chips over the wall
  },
  // D-120: like Etalase until a store orders its own design.
  "custom-a": ETALASE,
  "custom-b": ETALASE,
};

/** D-120: the themes a store may choose from. */
export const templatesOf = (custom: CustomTemplate | null): Template[] => (custom ? [...TEMPLATES, custom] : [...TEMPLATES]);

const line = (max: number, message: string) => z.string().transform((s) => s.trim().replace(/\s+/g, " ")).refine((s) => s.length <= max, message);
const themeContent = z.strictObject({
  /** One line above the header; empty = none. */
  announcement: line(100, "Pengumuman maksimal 100 karakter."),
  /** Collection of the part "pilihan". */
  featured: z.number().int().positive().nullable(),
  /** The part "cerita": a picture of the store's library beside a few words. */
  story: z.strictObject({ mediaId: z.number().int().positive().nullable(), title: line(80, "Judul cerita maksimal 80 karakter."), text: z.string().trim().max(600, "Cerita maksimal 600 karakter.") }),
});
export type ThemeContent = z.output<typeof themeContent>;
export const NO_CONTENT: ThemeContent = { announcement: "", featured: null, story: { mediaId: null, title: "", text: "" } };

/** `store.theme_config` as the save writes it. */
export type ThemeConfig = { looks?: Partial<Record<Template, Look>>; content?: ThemeContent };

const known = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** One look as `raw` gives it; what is missing, unknown or not offered by the theme takes the theme's own value, so a stored look never breaks a page. */
export function lookOf(template: Template, raw: unknown): Look {
  const { look, offers, parts } = THEMES[template];
  const from = known(raw);
  const chosen = Object.fromEntries((Object.keys(offers) as LookChoice[]).filter((k) => (offers[k] as readonly unknown[]).includes(from[k])).map((k) => [k, from[k]]));
  const shown = Array.isArray(from.parts) ? [...new Set(from.parts)].filter((p): p is HomePart => (parts as readonly unknown[]).includes(p)) : look.parts;
  return { ...look, ...chosen, parts: shown.includes("produk") ? shown : [...shown, "produk"] };
}

/** The look of `template` and the store's content, from the stored config or from the seller's unsaved draft. */
export function themeOf(template: Template, config: unknown): { look: Look; content: ThemeContent } {
  const { looks, content } = known(config);
  const parsed = themeContent.safeParse(content);
  return { look: lookOf(template, known(looks)[template]), content: parsed.success ? parsed.data : NO_CONTENT };
}

/** What a theme's own form sends of a look, and `parseLook` takes: the choices it offers and the parts. */
export const offeredLook = (template: Template, look: Look): Partial<Look> => Object.fromEntries(Object.entries(look).filter(([k]) => k === "parts" || k in THEMES[template].offers));

/** For the save: every offered choice has to be there with an offered value. */
export function parseLook(template: Template, raw: unknown): Look {
  const { look, offers, parts } = THEMES[template];
  const shape = Object.fromEntries((Object.keys(offers) as LookChoice[]).map((k) => [k, z.custom((v) => (offers[k] as readonly unknown[]).includes(v), "Pilihan tema tidak dikenal.")]));
  const shown = z.array(z.enum(parts)).max(parts.length).refine((l) => new Set(l).size === l.length && l.includes("produk"), "Susunan beranda tidak dikenal.");
  return { ...look, ...(z.strictObject({ ...shape, parts: shown }).parse(raw) as Partial<Look>) } as Look;
}
export const parseContent = (raw: unknown): ThemeContent => themeContent.parse(raw);
