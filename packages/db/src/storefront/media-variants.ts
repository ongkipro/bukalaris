// D-54: product images are resized once, at upload, into a few fixed widths; the uploaded original
// is neither stored nor served. Every stored file is decoded and re-encoded by libvips (sharp), so
// no EXIF (GPS), XMP, IPTC or ICC data survives and colours are converted to sRGB.
import type { SharpOptions } from "sharp";
import { DomainError } from "../platform/scoped.ts";

/** Widths stored per image, as WebP (`srcset`); the widest also as JPEG (default URL, feeds). */
export const MEDIA_WIDTHS = [320, 640, 960, 1280, 1920] as const;
const TOP = MEDIA_WIDTHS[MEDIA_WIDTHS.length - 1];
/**
 * Pixel cap per upload: 2^26 px, an 8192 × 8192 square. A 12 MP (4032 × 3024), 48 MP (8064 × 6048),
 * 50 MP (8160 × 6120) or 64 MP (9248 × 6936) phone photo fits; a 108 MP one (12000 × 9000) does not.
 */
export const MEDIA_MAX_PIXELS = 2 ** 26;
export const MEDIA_PIXELS_MESSAGE = "Resolusi gambar maksimal 67 megapiksel (mis. 8192 × 8192 px). Perkecil fotonya, lalu unggah lagi.";
/**
 * Lower cap for progressive or multi-scan JPEG and interlaced PNG (libvips `interlaced`): they are decoded as a
 * whole frame before any shrink, up to 8 bytes per pixel (measured at 2^26 px: +413 MB for a 4:4:4 JPEG, +618 MB
 * for a 16-bit RGBA PNG; at 2^24 px at most +178 MB, D-54). Phone cameras write baseline JPEG.
 */
export const MEDIA_MAX_PIXELS_INTERLACED = 2 ** 24;
export const MEDIA_INTERLACED_MESSAGE = "Gambar progresif atau interlaced maksimal 16 megapiksel (mis. 4096 × 4096 px). Simpan ulang sebagai JPEG biasa atau perkecil fotonya, lalu unggah lagi.";

/** The widths an image `width` px wide is stored at: every step below it, then its own width up to the top step (never enlarged). */
export function mediaWidths(width: number): number[] {
  const top = Math.min(width, TOP);
  return [...MEDIA_WIDTHS.filter((w) => w < top), top];
}

/** A stored image: a product image (`id` = media row) or, with `logo`, a store logo (`id` = `store.logo_version`, T-136). */
type MediaRef = { storeId: number; id: number; width: number; logo?: boolean };
const variantKey = (m: MediaRef, w: number, ext: "webp" | "jpg") => `${m.storeId}/${m.logo ? "logo-" : ""}${m.id}-${w}.${ext}`;

/** Every stored file of one image (the JPEG last: it is written last at upload). */
export const mediaFileKeys = (m: MediaRef): string[] => [...mediaWidths(m.width).map((w) => variantKey(m, w, "webp")), variantKey(m, Math.min(m.width, TOP), "jpg")];

/**
 * The file a media URL serves. `?w=<width>` is one of the image's WebP widths (what `srcset` lists); no
 * `w` is the JPEG at the top width (`src`, catalog feeds, which take JPEG or PNG only). Anything else: null.
 */
export function mediaFile(m: MediaRef, w: string | null): { key: string; mime: "image/webp" | "image/jpeg" } | null {
  if (w === null) return { key: variantKey(m, Math.min(m.width, TOP), "jpg"), mime: "image/jpeg" };
  const n = /^[1-9][0-9]{0,3}$/.test(w) ? Number(w) : 0;
  return mediaWidths(m.width).includes(n) ? { key: variantKey(m, n, "webp"), mime: "image/webp" } : null;
}

export type RenderedImage = {
  /** Upright source dimensions (EXIF orientation applied): the row's width/height. */
  width: number;
  height: number;
  files: { width: number; ext: "webp" | "jpg"; bytes: Buffer }[];
};

let lib: Promise<(typeof import("sharp"))["default"]> | undefined;
/** sharp loads with the first upload: the worker, cleanup and migrations import this module but never render. */
function loadSharp() {
  return (lib ??= import("sharp").then(({ default: sharp }) => {
    sharp.cache(false); // one-shot renders: the libvips operation cache would only hold memory
    sharp.concurrency(1); // one libvips thread per render; the other cores keep serving requests
    // Only the three sniffed formats can reach a decoder, even if a caller skipped validateImage (SEC-8).
    sharp.block({ operation: ["VipsForeignLoad"] });
    sharp.unblock({ operation: ["VipsForeignLoadJpegBuffer", "VipsForeignLoadPngBuffer", "VipsForeignLoadWebpBuffer"] });
    return sharp;
  }));
}

// lazy: one render at a time per process bounds decode memory (at most about 180 MB, D-54). At most RENDERS_IN_FLIGHT
// uploads hold their bytes in line, RENDERS_PER_STORE of them from one store; a burst beyond that is refused ("busy")
// instead of queueing without end. Upgrade path: a render worker with its own memory limit.
const RENDERS_IN_FLIGHT = 8;
const RENDERS_PER_STORE = 2;
let line: Promise<unknown> = Promise.resolve();
let inFlight = 0;
const perStore = new Map<number, number>();
function oneAtATime<T>(storeId: number, fn: () => Promise<T>): Promise<T> {
  const mine = perStore.get(storeId) ?? 0;
  if (inFlight >= RENDERS_IN_FLIGHT || mine >= RENDERS_PER_STORE) {
    return Promise.reject(new DomainError("busy", "Gambar lain masih diproses. Tunggu sebentar, lalu unggah lagi."));
  }
  inFlight++;
  perStore.set(storeId, mine + 1);
  const run = line.then(fn).finally(() => {
    inFlight--;
    const left = perStore.get(storeId)! - 1;
    if (left > 0) perStore.set(storeId, left);
    else perStore.delete(storeId);
  });
  line = run.catch(() => undefined);
  return run;
}

// failOn keeps sharp's default "warning", the level its documentation advises for untrusted input.
const INPUT: SharpOptions = { limitInputPixels: MEDIA_MAX_PIXELS, autoOrient: true };
const TIMEOUT = { seconds: 30 };

/** A libvips error while reading the seller's file, in the seller's words. */
function readError(err: unknown): DomainError {
  if (err instanceof DomainError) return err;
  if (err instanceof Error && /pixel limit/i.test(err.message)) return new DomainError("too_many_pixels", MEDIA_PIXELS_MESSAGE);
  return new DomainError("bad_image", "Gambar tidak bisa dibaca (rusak atau terpotong). Simpan ulang atau ekspor lagi fotonya, lalu unggah.");
}

/**
 * Renders the stored files of a validated upload for `storeId`: one decode (orientation applied, sRGB, at most
 * the top width), then each width encoded from those pixels. A file libvips cannot read throws a DomainError;
 * an encoder failure is not the seller's file and propagates unchanged (logged as an internal error).
 */
export function renderVariants(bytes: Uint8Array, storeId: number): Promise<RenderedImage> {
  return oneAtATime(storeId, async () => {
    const sharp = await loadSharp();
    const { width, height, widths, data, info } = await (async () => {
      const source = sharp(bytes, INPUT);
      const meta = await source.metadata();
      const { width, height } = meta.autoOrient;
      if (meta.isProgressive && width * height > MEDIA_MAX_PIXELS_INTERLACED) throw new DomainError("too_many_pixels", MEDIA_INTERLACED_MESSAGE);
      const widths = mediaWidths(width);
      const { data, info } = await source.resize({ width: widths[widths.length - 1] }).raw().timeout(TIMEOUT).toBuffer({ resolveWithObject: true });
      return { width, height, widths, data, info };
    })().catch((err: unknown) => {
      throw readError(err);
    });
    const top = widths[widths.length - 1]!;
    const pixels = () => sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
    const files: RenderedImage["files"] = [];
    for (const w of widths) files.push({ width: w, ext: "webp", bytes: await pixels().resize({ width: w }).webp({ quality: 80 }).timeout(TIMEOUT).toBuffer() });
    files.push({ width: top, ext: "jpg", bytes: await pixels().flatten({ background: "#ffffff" }).jpeg({ quality: 80 }).timeout(TIMEOUT).toBuffer() });
    return { width, height, files };
  });
}

/** Stored keys of a rendered upload, aligned with `mediaFileKeys` of its row. */
export const renderedKeys = (m: { storeId: number; id: number; logo?: boolean }, out: RenderedImage) =>
  out.files.map((f) => ({ key: variantKey({ ...m, width: out.width }, f.width, f.ext), bytes: f.bytes }));
