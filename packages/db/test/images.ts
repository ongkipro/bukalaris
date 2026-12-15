import sharp from "sharp";

/** A decodable solid-colour image. Uploads are rendered since D-54, so header-only bytes no longer pass. */
export const image = (w: number, h: number, format: "png" | "jpeg" | "webp" = "png") =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 40, g: 90, b: 160 } } })[format]().toBuffer();

/** Header-only PNG: sniffing reads the dimensions from the first bytes, never the extension. */
export const pngHeader = (w: number, h: number) => {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
};
