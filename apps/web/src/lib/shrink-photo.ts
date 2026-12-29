/** The server decides (MEDIA_MAX_BYTES); this only spares a long upload, and a request over 11 MB would never reach it. */
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_SIDE = 1920; // the largest width the server keeps (media-variants.ts)
export const PHOTO_HINT = "JPG, PNG, atau WebP. JPG besar dikecilkan otomatis, lainnya maks. 5 MB.";

/**
 * A photo as it may be sent (SELLUI-3): a JPEG over the limit, as phones make them, is made smaller here. Only a JPEG, because a transparent PNG would turn
 * black. What the browser cannot read stays as it is; anything still too large is refused before it is sent.
 */
export async function photoToSend(file: File): Promise<{ file: File; error?: undefined } | { error: string }> {
  const small = file.type === "image/jpeg" && file.size > MAX_BYTES ? await shrink(file).catch(() => null) : null;
  const send = small ?? file;
  return send.size > MAX_BYTES ? { error: "Ukuran gambar maksimal 5 MB." } : { file: send };
}

async function shrink(file: File): Promise<File | null> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.9));
  return blob && new File([blob], file.name, { type: "image/jpeg" });
}
