import "server-only";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve, sep } from "node:path";
import { mediaWidths, type StoreLogo } from "@bukalaris/db";

/**
 * Local-disk media store. `MEDIA_DIR` (default `./var/media`, git-ignored) must be a
 * persistent volume in Docker. Keys come from packages/db (`<storeId>/<id>-<width>.<ext>`
 * per stored width, D-54; `<storeId>/<id>.<ext>` for a pre-D-54 original; `<storeId>/logo-<version>-<width>.<ext>`
 * for a store logo, T-136), never from a request.
 */
// lazy: single-host disk store; upgrade path is an S3/R2 adapter with the same key.
// turbopackIgnore: the directory is runtime configuration, not a build-time asset.
const root = resolve(/*turbopackIgnore: true*/ process.env.MEDIA_DIR ?? "var/media");

function pathOf(key: string): string {
  if (!/^[0-9]+\/(logo-)?[0-9]+(-[0-9]{1,4})?\.(jpg|png|webp)$/.test(key)) throw new Error(`bad media key: ${key}`);
  const p = join(/*turbopackIgnore: true*/ root, key);
  if (!isAbsolute(p) || !p.startsWith(root + sep)) throw new Error("media path escaped MEDIA_DIR");
  return p;
}

export async function writeMedia(key: string, bytes: Uint8Array): Promise<void> {
  const p = pathOf(key);
  await mkdir(/*turbopackIgnore: true*/ join(p, ".."), { recursive: true });
  await writeFile(/*turbopackIgnore: true*/ p, bytes, { flag: "wx" });
}

export async function readMedia(key: string): Promise<Uint8Array | null> {
  try {
    return await readFile(/*turbopackIgnore: true*/ pathOf(key));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function unlinkMedia(key: string): Promise<void> {
  await unlink(/*turbopackIgnore: true*/ pathOf(key)).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== "ENOENT") throw err;
  });
}

/**
 * Inline-only image response. A stored image never changes under its id, so the default is immutable; 0 keeps nothing; any other `maxAge` (seconds) stays
 * in the visitor's own browser only, for an image that stops being public while its address stays the same (C56).
 */
export function imageResponse(bytes: Uint8Array, mime: string, maxAge = 31536000): Response {
  return new Response(bytes as BodyInit, {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": maxAge === 31536000 ? `public, max-age=${maxAge}, immutable` : maxAge ? `private, max-age=${maxAge}` : "private, no-store",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

/** Public URL of a store image, relative to the storefront base (host or /s/<slug>): the JPEG at its top width. */
export const mediaUrl = (base: string, id: number) => `${base}/media/${id}`;

/** `srcset` of an image URL: one WebP candidate per stored width (`mediaWidths`, D-54). */
export const mediaSrcSet = (url: string, width: number) => mediaWidths(width).map((w) => `${url}?w=${w} ${w}w`).join(", ");

/** T-136: the logo's URL carries its version, so a replaced logo is a new URL and the old one may stay cached as immutable. */
export const logoUrl = (base: string, logo: StoreLogo) => `${base}/logo/${logo.version}`;

/**
 * Logo `<img>` attributes (D-69). The CSS draws a logo at most 40 CSS px high and 240 px wide (`LOGO_CLASS`); the intrinsic width and
 * height keep its shape and reserve its space, and `sizes` names the drawn width, so the browser picks the smallest stored width
 * that covers it at the screen's density.
 */
export type LogoImage = ReturnType<typeof logoImage>;
export function logoImage(base: string, logo: StoreLogo) {
  const src = logoUrl(base, logo);
  const shown = Math.min(240, Math.max(1, Math.round((40 * logo.width) / logo.height)));
  return { src, srcSet: mediaSrcSet(src, logo.width), sizes: `${shown}px`, width: logo.width, height: logo.height };
}
/** 32 px high on a phone, 40 px from 40rem, never wider than 160 or 240 px; a wider logo is scaled down inside that box. */
export const LOGO_CLASS = "block h-8 w-auto max-w-[min(10rem,100%)] object-contain object-left sm:h-10 sm:max-w-[min(15rem,100%)]";

/**
 * T-136: write a logo's files. Its version is taken under the store row inside the transaction, so no other upload writes the same
 * keys meanwhile; a file left by an attempt whose COMMIT failed (same version) is replaced rather than refused. A failed write is
 * cleaned up by `setStoreLogo` under the same lock (review finding 1).
 */
export async function writeLogo(files: { key: string; bytes: Uint8Array }[]): Promise<void> {
  for (const file of files) {
    await unlinkMedia(file.key);
    await writeMedia(file.key, file.bytes);
  }
}
