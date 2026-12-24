import { expect } from "@playwright/test";
import { deflateSync } from "node:zlib";
import postgres from "postgres";
import { evidence, login, test, uploadPhoto } from "./helpers";

// T-3 SC-03 remainder: "Duplikat produk" and the revision-conflict refusal on the product editor.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
function png(w: number, h: number, rgb: [number, number, number]): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => ~b.reduce((c, x) => table[(c ^ x) & 0xff]! ^ (c >>> 8), 0xffffffff) >>> 0;
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test.afterAll(async () => {
  // Leave Toko B's catalog as other specs expect it: copies made here are archived.
  await sql`update product set status = 'archived' where title like '%(salinan)%' and store_id = (select id from store where slug = 'toko-b')`;
  await sql.end();
});

test("a seller duplicates a product as a draft, and a stale edit from another tab is refused", async ({ page, context }, info) => {
  await login(page, "owner-b@bukalaris.local");
  await page.getByRole("link", { name: "Kopi Arabika 250g", exact: true }).click();
  // One image on the source, so the copy proves the file is copied too (not just the row).
  if ((await page.getByTestId("product-images").getByRole("img").count()) === 0) {
    await uploadPhoto(page, { name: "kopi.png", mimeType: "image/png", buffer: png(300, 300, [120, 70, 30]) }, "Kopi arabika dalam kemasan");
  }
  await page.getByRole("button", { name: "Aksi untuk Kopi Arabika 250g" }).click();
  await page.getByRole("menuitem", { name: "Duplikat produk" }).click();
  await page.waitForURL((u) => u.searchParams.get("saved") === "duplicate");
  await expect(page.getByRole("heading", { name: "Kopi Arabika 250g (salinan)" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Salinan dibuat sebagai draf");
  await expect(page.getByLabel("Judul produk")).toHaveValue("Kopi Arabika 250g (salinan)");
  const img = page.getByTestId("product-images").getByRole("img", { name: "Kopi arabika dalam kemasan" }).first();
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(300);
  await evidence(page, info, "t3-01-duplicated");

  // Two tabs on the same copy: the first save wins, the second is refused instead of overwriting it.
  const copy = page.url().split("?")[0]!;
  const other = await context.newPage();
  await other.goto(copy);
  await page.getByLabel("Judul produk").fill("Kopi Arabika 250g (salinan) tab satu");
  await page.getByRole("button", { name: "Simpan produk" }).click();
  await page.waitForURL((u) => u.searchParams.get("saved") === "1");
  await other.getByLabel("Judul produk").fill("Kopi Arabika 250g (salinan) tab dua");
  await other.getByRole("button", { name: "Simpan produk" }).click();
  await expect(other.getByRole("alert").filter({ hasText: "sudah diubah di tempat lain" })).toBeVisible();
  await evidence(other, info, "t3-02-stale-edit");
  await other.reload();
  await expect(other.getByRole("heading", { name: "Kopi Arabika 250g (salinan) tab satu" })).toBeVisible();
  await other.close();
});

test("F-15: an archived product comes back by \"Urungkan\", also without JavaScript; a changed token shows and does nothing", async ({ page, browser }, info) => {
  const title = `Urungkan ${info.project.name} ${Date.now()}`;
  const [p] = await sql<{ id: number }[]>`insert into product (store_id, title, slug, status) select id, ${title}, ${`urungkan-${info.project.name}-${Date.now()}`}, 'draft' from store where slug = 'toko-b' returning id`;
  const status = async () => (await sql<{ status: string }[]>`select status from product where id = ${p!.id}`)[0]!.status;
  await login(page, "owner-b@bukalaris.local");
  await page.goto(`/seller/products/${p!.id}`);
  await page.getByRole("button", { name: "Draf, ubah tampilan di toko" }).click();
  await page.getByRole("menuitem", { name: "Arsipkan" }).click(); // the confirmation is accepted by the shared fixture
  await expect(page.getByRole("status")).toHaveText(`${title} diarsipkan.`);
  await expect(page.getByRole("button", { name: "Urungkan", exact: true })).toBeVisible();
  expect(await status()).toBe("archived");
  await evidence(page, info, "f15-undo");

  const plain = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: page.viewportSize() });
  try {
    const still = await plain.newPage();
    const changed = new URL(page.url());
    const saved = changed.searchParams.get("saved")!;
    changed.searchParams.set("saved", saved.slice(0, -1) + (saved.endsWith("A") ? "B" : "A"));
    await still.goto(changed.href);
    await expect(still.getByRole("button", { name: "Urungkan", exact: true })).toHaveCount(0);
    await still.goto(page.url());
    await still.getByRole("button", { name: "Urungkan", exact: true }).press("Enter");
    await expect(still.getByRole("status")).toHaveText("Perubahan diurungkan.");
    expect(await status()).toBe("draft");
    // The status menu cannot open here; its items stand as plain buttons.
    await still.getByRole("button", { name: "Arsipkan", exact: true }).press("Enter");
    await expect(still.getByRole("status")).toHaveText(`${title} diarsipkan.`);
    expect(await status()).toBe("archived");
  } finally {
    await plain.close();
    await sql`update product set status = 'archived' where id = ${p!.id}`;
  }
});
