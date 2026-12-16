import { eq } from "drizzle-orm";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { addProductMedia, getPublicMedia, listProductMedia, MEDIA_MAX_PER_PRODUCT, sniffImage } from "../src/storefront/content.ts";
import { MEDIA_INTERLACED_MESSAGE, MEDIA_WIDTHS, mediaFile, mediaFileKeys, mediaWidths, renderVariants } from "../src/storefront/media-variants.ts";
import { storefrontScope } from "../src/platform/scoped.ts";
import { media } from "../src/schema.ts";
import { makeStore, platform } from "./helpers.ts";
import { image, pngHeader } from "./images.ts";

// T-25 / D-54: uploads are resized once into fixed widths; the original is neither stored nor served.
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
type Store = Awaited<ReturnType<typeof makeStore>>;
/** Through the upload service the Server Action uses; `persist` receives exactly the files it would write. */
async function upload(s: Store, bytes: Uint8Array, alt = "") {
  const files: { key: string; bytes: Uint8Array }[] = [];
  const out = await addProductMedia(s.owner, s.productId, bytes, alt, async (f) => void files.push(...f));
  return { ...out, files };
}
const widthOf = (key: string) => Number(/-([0-9]+)\.(webp|jpg)$/.exec(key)![1]);
const MARK = "bukalaris-t25-metadata-marker";
const jpegHeader = (w: number, h: number) =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

describe("T-25 media variants (D-54)", () => {
  it("stores a phone-size photo as WebP at every bounded width plus one JPEG, with none of its EXIF/GPS, XMP or ICC data", async () => {
    const s = await makeStore("img-a");
    const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator><rdf:Seq><rdf:li>${MARK}</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>`;
    const phone = await sharp({ create: { width: 4032, height: 3024, channels: 3, background: { r: 200, g: 120, b: 40 } } })
      .withIccProfile("p3")
      .withExif({ IFD0: { Copyright: MARK, Make: "Bukalaris" }, IFD3: { GPSLatitudeRef: "S", GPSLatitude: "6/1 10/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "106/1 49/1 0/1" } })
      .withXmp(xmp)
      .jpeg({ quality: 90 })
      .toBuffer();
    const input = await sharp(phone).metadata();
    expect({ exif: !!input.exif, icc: !!input.icc, xmp: !!input.xmp, mark: phone.includes(MARK) }).toEqual({ exif: true, icc: true, xmp: true, mark: true }); // the fixture really carries it

    const up = await upload(s, phone, "Tampak depan");
    expect(up).toMatchObject({ width: 4032, height: 3024 });
    expect(up.files.map((f) => f.key)).toEqual([...MEDIA_WIDTHS.map((w) => `${s.storeId}/${up.id}-${w}.webp`), `${s.storeId}/${up.id}-1920.jpg`]);
    expect(up.keys).toEqual(mediaFileKeys({ storeId: s.storeId, id: up.id, width: 4032 }));
    for (const f of up.files) {
      const m = await sharp(f.bytes).metadata();
      const w = widthOf(f.key);
      expect({ format: m.format, width: m.width, height: m.height }, f.key).toEqual({ format: f.key.endsWith(".webp") ? "webp" : "jpeg", width: w, height: (w * 3) / 4 });
      expect({ exif: m.exif, icc: m.icc, xmp: m.xmp, iptc: m.iptc, orientation: m.orientation }, f.key).toEqual({ exif: undefined, icc: undefined, xmp: undefined, iptc: undefined, orientation: undefined });
      expect(Buffer.from(f.bytes).includes(MARK), f.key).toBe(false);
    }

    // The row keeps the upload's facts; the media route serves what mediaFile derives from it, nothing else.
    const [row] = await platform.select().from(media).where(eq(media.id, up.id));
    expect(row).toMatchObject({ mime: "image/jpeg", bytes: phone.length, width: 4032, height: 3024 });
    const pub = (await getPublicMedia(s.sf, up.id))!;
    expect(mediaFile(pub, null)).toEqual({ key: `${s.storeId}/${up.id}-1920.jpg`, mime: "image/jpeg" });
    expect(mediaFile(pub, "640")).toEqual({ key: `${s.storeId}/${up.id}-640.webp`, mime: "image/webp" });
    for (const w of ["641", "0640", "2560", "4032", "", "-1", "640.webp", "../1/2-640", "1e3", " 640"]) expect(mediaFile(pub, w), w).toBeNull();
    const b = await makeStore("img-b");
    expect(await getPublicMedia(b.sf, up.id)).toBeNull(); // another store's host or path never resolves the id
    // The store filter holds on its own: through the platform pool (BYPASSRLS) store B still cannot read A's image.
    expect(await getPublicMedia((await storefrontScope(platform, b.sf.storeSlug))!, up.id)).toBeNull();
    expect(await getPublicMedia((await storefrontScope(platform, s.sf.storeSlug))!, up.id)).toMatchObject({ id: up.id, storeId: s.storeId });
  });

  it("applies the EXIF orientation: the row and every width are upright", async () => {
    const s = await makeStore("img-rot");
    const sideways = await sharp({ create: { width: 4032, height: 3024, channels: 3, background: "#336699" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect((await sharp(sideways).metadata()).orientation).toBe(6);
    const up = await upload(s, sideways);
    expect(up).toMatchObject({ width: 3024, height: 4032 });
    for (const f of up.files) expect(await sharp(f.bytes).metadata(), f.key).toMatchObject({ width: widthOf(f.key), height: Math.round((widthOf(f.key) * 4) / 3) });
    expect((await listProductMedia(s.owner, s.productId))[0]).toMatchObject({ width: 3024, height: 4032 });
  });

  it("never enlarges: a small image keeps its own width; WebP keeps transparency, the JPEG is flattened on white", async () => {
    expect([1, 300, 320, 321, 1000, 1920, 1921, 10_000].map(mediaWidths)).toEqual([
      [1],
      [300],
      [320],
      [320, 321],
      [320, 640, 960, 1000],
      [...MEDIA_WIDTHS],
      [...MEDIA_WIDTHS],
      [...MEDIA_WIDTHS],
    ]);
    const s = await makeStore("img-small");
    const clear = await sharp({ create: { width: 300, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const up = await upload(s, clear);
    expect(up.files.map((f) => f.key)).toEqual([`${s.storeId}/${up.id}-300.webp`, `${s.storeId}/${up.id}-300.jpg`]);
    expect(await sharp(up.files[0]!.bytes).metadata()).toMatchObject({ format: "webp", width: 300, height: 200, hasAlpha: true });
    expect(await sharp(up.files[1]!.bytes).metadata()).toMatchObject({ format: "jpeg", width: 300, height: 200, hasAlpha: false });
    const { data } = await sharp(up.files[1]!.bytes).raw().toBuffer({ resolveWithObject: true });
    expect([...data.subarray(0, 3)]).toEqual([255, 255, 255]);
  });

  it("caps pixels at 2^26 (8192 × 8192): refused from the header before any decode, and by libvips itself; a 64 MP photo passes", async () => {
    const s = await makeStore("img-cap");
    // Header only (no scan data): refused by the sniffed dimensions; a decoder would have failed differently (bad_image).
    expect(await code(addProductMedia(s.owner, s.productId, jpegHeader(8193, 8192), ""))).toBe("too_many_pixels");
    const over = await sharp({ create: { width: 8193, height: 8192, channels: 3, background: "#777777" } }).jpeg({ quality: 50 }).toBuffer();
    expect(await code(renderVariants(over, s.storeId))).toBe("too_many_pixels"); // limitInputPixels, also for a caller that skipped the header check
    const mp64 = await sharp({ create: { width: 9248, height: 6936, channels: 3, background: "#777777" } }).jpeg({ quality: 50 }).toBuffer();
    const up = await upload(s, mp64);
    expect(up).toMatchObject({ width: 9248, height: 6936 });
    expect(up.files).toHaveLength(MEDIA_WIDTHS.length + 1);
    expect(await platform.select({ id: media.id }).from(media).where(eq(media.storeId, s.storeId))).toEqual([{ id: up.id }]);
  }, 60_000);

  it("caps progressive JPEG and interlaced PNG at 2^24 pixels before their whole-frame decode; a baseline JPEG that size passes", async () => {
    const s = await makeStore("img-interlaced");
    const flat = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#5a3cc8" } });
    const progressive = await flat(4097, 4096).jpeg({ progressive: true }).toBuffer();
    const interlaced = await flat(4097, 4096).png({ progressive: true }).toBuffer();
    for (const bytes of [progressive, interlaced]) {
      await expect(renderVariants(bytes, s.storeId)).rejects.toMatchObject({ code: "too_many_pixels", message: MEDIA_INTERLACED_MESSAGE });
    }
    expect(await code(addProductMedia(s.owner, s.productId, progressive, ""))).toBe("too_many_pixels");
    expect(await code(renderVariants(await flat(4096, 4096).jpeg({ progressive: true }).toBuffer(), s.storeId))).toBe("ok");
    expect(await code(renderVariants(await flat(4097, 4096).jpeg().toBuffer(), s.storeId))).toBe("ok"); // baseline: shrink-on-load
  }, 60_000);

  it("refuses a foreign product and an 11th image before the render (SEC-8: count before expensive processing)", async () => {
    const s = await makeStore("img-count");
    const b = await makeStore("img-count-b");
    // Header-only bytes pass sniffing but no decoder: a render would answer bad_image, so each code proves the order.
    expect(await code(addProductMedia(s.owner, b.productId, pngHeader(640, 480), ""))).toBe("not_found");
    for (let i = 0; i < MEDIA_MAX_PER_PRODUCT; i++) await addProductMedia(s.owner, s.productId, await image(8, 8), `${i}`);
    expect(await code(addProductMedia(s.owner, s.productId, pngHeader(640, 480), ""))).toBe("too_many");
    expect(await code(addProductMedia(s.owner, s.productId, await image(8, 8), ""))).toBe("too_many");
  });

  it("refuses a truncated file libvips could only half decode, and stores nothing", async () => {
    const s = await makeStore("img-cut");
    const full = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 50 } } }).jpeg({ quality: 90 }).toBuffer();
    const cut = full.subarray(0, Math.floor(full.length * 0.6));
    expect(sniffImage(cut)).toEqual({ mime: "image/jpeg", width: 640, height: 480 }); // the header still sniffs
    const files: unknown[] = [];
    expect(await code(addProductMedia(s.owner, s.productId, cut, "", async (f) => void files.push(...f)))).toBe("bad_image");
    expect(files).toEqual([]);
    expect(await listProductMedia(s.owner, s.productId)).toEqual([]);
  });

  it("sniffs first: a GIF or SVG never reaches a decoder, and sharp itself loads only JPEG, PNG and WebP", async () => {
    const s = await makeStore("img-sniff");
    const gif = await sharp({ create: { width: 16, height: 16, channels: 3, background: "#ff0000" } }).gif().toBuffer();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16"/></svg>');
    for (const bytes of [gif, svg]) expect(await code(addProductMedia(s.owner, s.productId, bytes, ""))).toBe("bad_type");
    expect(await code(renderVariants(gif, s.storeId))).toBe("bad_image"); // the loader allow-list, for a caller that skipped sniffing
    expect(await code(renderVariants(svg, s.storeId))).toBe("bad_image");
    expect(await code(renderVariants(await image(16, 16, "webp"), s.storeId))).toBe("ok");
  });

  it("renders one image at a time, on one libvips thread, without the operation cache", async () => {
    const photo = await image(1920, 1440, "jpeg");
    let busiest = 0;
    const sample = setInterval(() => (busiest = Math.max(busiest, sharp.counters().process)), 1);
    try {
      await Promise.all([renderVariants(photo, 1), renderVariants(photo, 2), renderVariants(photo, 3)]);
    } finally {
      clearInterval(sample);
    }
    expect(busiest).toBe(1);
    expect(sharp.concurrency()).toBe(1);
    expect(sharp.cache()).toMatchObject({ memory: { max: 0 }, items: { max: 0 } });
  });

  it("bounds the line: at most 2 renders per store and 8 in all; a burst beyond that is refused at once (busy)", async () => {
    const img = await image(64, 64, "jpeg");
    const first = [renderVariants(img, 1), renderVariants(img, 1)];
    expect(await code(renderVariants(img, 1))).toBe("busy"); // a third from one store
    const others = [2, 3, 4, 5, 5, 6].map((store) => renderVariants(img, store));
    expect(await code(renderVariants(img, 7))).toBe("busy"); // a ninth in all
    expect(await Promise.all([...first, ...others].map(code))).toEqual(Array(8).fill("ok"));
    expect(await code(renderVariants(img, 1))).toBe("ok"); // released again
  });
});
