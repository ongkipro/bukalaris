import { expect, type Locator, type Page } from "@playwright/test";
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import postgres from "postgres";
import sharp from "sharp";
import { evidence, login, test } from "./helpers";

// T-25 / D-54: a phone-size photo is stored at fixed widths at upload and served through srcset/sizes;
// the uploaded original (EXIF with GPS) is neither stored nor sent to a buyer.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
const ALT = "T25 foto ponsel";
const MARK = "t25-gps-marker";
// The host-mode server of playwright.config.ts (same build, database and MEDIA_DIR; store hosts `<slug>.localhost`).
const HOST_PORT = Number(process.env.E2E_PORT ?? 3100) + 3;

test.afterAll(async () => {
  // Leave Totebag Kanvas as found even when a step failed (security-headers.spec deletes "the first" image there).
  await sql`delete from media where alt like ${`${ALT}%`}`;
  await sql.end();
});

/** A 12 MP (4032 × 3024) JPEG of about 4.6 MB with EXIF GPS, like a phone photo: deterministic gradient plus noise. */
async function phonePhoto(): Promise<Buffer> {
  const [w, h, amp] = [4032, 3024, 48];
  const raw = Buffer.alloc(w * h * 3);
  let s = 0x2545f491;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      const n = ((s >>> 0) % (2 * amp + 1)) - amp;
      raw[i++] = Math.max(0, Math.min(255, (x * 255) / w + n));
      raw[i++] = Math.max(0, Math.min(255, (y * 255) / h + n));
      raw[i++] = Math.max(0, Math.min(255, 140 + n));
    }
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } })
    .withExif({ IFD0: { Make: "Ponsel", Copyright: MARK }, IFD3: { GPSLatitudeRef: "S", GPSLatitude: "6/1 10/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "106/1 49/1 0/1" } })
    .jpeg({ quality: 80 })
    .toBuffer();
}

/** The loaded candidate: its `?w=` width, the CSS slot in device pixels, and what the server sent for it. */
async function picked(page: Page, img: Locator) {
  await img.scrollIntoViewIfNeeded();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  const { current, slot } = await img.evaluate((el: HTMLImageElement) => ({ current: el.currentSrc, slot: el.getBoundingClientRect().width * devicePixelRatio }));
  const w = Number(new URL(current).searchParams.get("w"));
  const res = await page.request.get(current);
  const body = await res.body();
  return { w, slot, type: res.headers()["content-type"], meta: await sharp(body).metadata(), body };
}

test("a 5 MB phone photo is stored at fixed widths without its metadata and served through srcset at bounded widths", async ({ page }, info) => {
  const alt = `${ALT} ${info.project.name}`;
  const photo = await phonePhoto();
  expect(photo.length).toBeGreaterThan(4_000_000);
  expect(photo.length).toBeLessThanOrEqual(5 * 1024 * 1024);
  expect((await sharp(photo).metadata()).exif).toBeDefined();

  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/products");
  await page.getByRole("link", { name: "Totebag Kanvas" }).click();
  await page.getByLabel("Berkas gambar").setInputFiles({ name: "IMG_20261215_101500.jpg", mimeType: "image/jpeg", buffer: photo });
  await page.getByLabel("Teks alternatif", { exact: true }).fill(alt);
  await page.getByRole("button", { name: "Unggah gambar" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  const thumb = page.getByTestId("product-images").getByRole("img", { name: alt });
  const thumbSrc = (await thumb.getAttribute("src")) ?? "";
  const id = /^\/seller\/products\/[0-9]+\/media\/([0-9]+)\?w=320$/.exec(thumbSrc)?.[1];
  expect(id, `seller preview asks for the smallest width: ${thumbSrc}`).toBeTruthy();
  await expect.poll(() => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(320);
  await evidence(page, info, "t25-01-seller-image");

  // Stored: five WebP widths and one JPEG; the original is not on disk.
  const [{ storeId }] = await sql<{ storeId: number }[]>`select store_id as "storeId" from media where id = ${id!}`;
  const dir = resolve("var/e2e-media", String(storeId));
  const own = async () => (await readdir(dir)).filter((f) => f.startsWith(`${id}-`) || f.startsWith(`${id}.`)).sort();
  expect(await own()).toEqual([`${id}-1280.webp`, `${id}-1920.jpg`, `${id}-1920.webp`, `${id}-320.webp`, `${id}-640.webp`, `${id}-960.webp`]);

  // The browser fetches only srcset candidates for this image, never the default JPEG, and never the upload's size.
  // Recorded when the response arrives; the body size is awaited only when summed, so no late body is left out.
  const fetched: { url: string; type: string; bytes: Promise<number> }[] = [];
  page.on("response", (r) => {
    if (new RegExp(`/media/${id}(\\?|$)`).test(r.url())) fetched.push({ url: r.url(), type: r.headers()["content-type"] ?? "", bytes: r.body().then((b) => b.length, () => 0) });
  });
  const src = `/s/toko-a/media/${id}`;
  const srcset = [320, 640, 960, 1280, 1920].map((w) => `${src}?w=${w} ${w}w`).join(", ");

  await page.goto("/s/toko-a");
  const card = page.getByTestId("product-grid").getByRole("img", { name: alt });
  await expect(card).toHaveAttribute("src", src);
  await expect(card).toHaveAttribute("srcset", srcset);
  await expect(card).toHaveAttribute("sizes", "(min-width: 1072px) 261px, (min-width: 704px) 33vw, 50vw");
  const grid = await picked(page, card);
  expect(grid.w, `grid slot ${grid.slot}px`).toBeGreaterThanOrEqual(grid.slot); // covers the card...
  expect(grid.w).toBeLessThanOrEqual(640); // ...without the large widths
  expect({ type: grid.type, format: grid.meta.format, width: grid.meta.width, exif: grid.meta.exif }).toEqual({ type: "image/webp", format: "webp", width: grid.w, exif: undefined });
  await evidence(page, info, "t25-02-storefront-home");

  await page.getByTestId("product-grid").getByRole("link", { name: /Totebag Kanvas/ }).click();
  const main = page.getByRole("img", { name: alt }).first();
  await expect(main).toHaveAttribute("srcset", srcset);
  await expect(main).toHaveAttribute("sizes", "(min-width: 1152px) 616px, (min-width: 816px) 54vw, 100vw");
  const pdp = await picked(page, main);
  expect(pdp.w, `product slot ${pdp.slot}px`).toBeGreaterThanOrEqual(pdp.slot);
  expect(pdp.w).toBeLessThanOrEqual(640);
  expect({ type: pdp.type, width: pdp.meta.width, exif: pdp.meta.exif }).toEqual({ type: "image/webp", width: pdp.w, exif: undefined });
  await evidence(page, info, "t25-03-product");

  await expect.poll(() => fetched.length).toBeGreaterThan(0);
  expect(fetched.every((f) => /\?w=[0-9]+$/.test(f.url) && f.type === "image/webp"), JSON.stringify(fetched)).toBe(true);
  const sent = (await Promise.all(fetched.map((f) => f.bytes))).reduce((n, b) => n + b, 0);
  expect(sent, `bytes sent for this image: ${sent}`).toBeLessThan(photo.length / 10);

  // The default URL (src, catalog feeds) is a JPEG at the top width, also without metadata; the store boundary holds.
  const jpeg = await page.request.get(src);
  expect(jpeg.headers()["content-type"]).toBe("image/jpeg");
  const jpegBody = await jpeg.body();
  const jm = await sharp(jpegBody).metadata();
  expect({ format: jm.format, width: jm.width, height: jm.height, exif: jm.exif, icc: jm.icc, xmp: jm.xmp }).toEqual({ format: "jpeg", width: 1920, height: 1440, exif: undefined, icc: undefined, xmp: undefined });
  expect(jpegBody.includes(MARK)).toBe(false);
  expect(jpegBody.length).toBeLessThan(photo.length / 4);
  for (const path of [`${src}?w=999`, `${src}?w=4032`, `/s/toko-b/media/${id}?w=320`, `/s/toko-b/media/${id}`]) expect((await page.request.get(path)).status(), path).toBe(404);

  // Host mode (DOM-5): the store's own host lists host-relative candidates, the rewrite keeps `?w=`, and another
  // store's host never serves the image.
  await page.goto(`http://toko-a.localhost:${HOST_PORT}/`);
  const hostCard = page.getByTestId("product-grid").getByRole("img", { name: alt });
  await expect(hostCard).toHaveAttribute("srcset", [320, 640, 960, 1280, 1920].map((w) => `/media/${id}?w=${w} ${w}w`).join(", "));
  await hostCard.scrollIntoViewIfNeeded();
  await expect.poll(() => hostCard.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
  const hostSrc = await hostCard.evaluate((el: HTMLImageElement) => el.currentSrc);
  expect(hostSrc).toMatch(new RegExp(`^http://toko-a\\.localhost:${HOST_PORT}/media/${id}\\?w=(320|640)$`));
  // naturalWidth is density-corrected for a `w` candidate, so read the served file itself (the browser resolves *.localhost).
  const hostRes = (await page.goto(hostSrc))!;
  const hostMeta = await sharp(await hostRes.body()).metadata();
  expect({ status: hostRes.status(), type: hostRes.headers()["content-type"], format: hostMeta.format, width: hostMeta.width }).toEqual({ status: 200, type: "image/webp", format: "webp", width: Number(hostSrc.split("?w=")[1]) });
  expect((await page.goto(`http://toko-b.localhost:${HOST_PORT}/media/${id}?w=320`))?.status()).toBe(404);

  // Removing the image removes every stored width.
  await page.goto("/seller/products");
  await page.getByRole("link", { name: "Totebag Kanvas" }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByTestId("product-images").getByRole("listitem").filter({ has: page.getByRole("img", { name: alt }) }).getByRole("button", { name: /Hapus gambar/ }).click();
  await expect(page.getByTestId("product-images").getByRole("img", { name: alt })).toHaveCount(0);
  expect(await own()).toEqual([]);
  expect((await page.request.get(src)).status()).toBe(404);
});

test("the Next.js image optimizer is off: /_next/image decodes nothing, for any local URL", async ({ request }) => {
  // Enabled, the route takes any local URL (it answered 421 for /api/health in mutation E1, D-54); off, it is a 404.
  for (const target of ["/api/health", "/s/toko-a"]) {
    const res = await request.get(`/_next/image?url=${encodeURIComponent(target)}&w=640&q=75`);
    expect(res.status(), target).toBe(404);
  }
});
