import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { resolve } from "node:path";
import { evidence, login, seedFixtureStore, test } from "./helpers";

// T-162 (D-80): the seller ships on the store's own Mengantar account as its public documentation describes it, against the fake seller client (no
// origin is configured, so no request leaves the process). Every test has its own store with confirmed COD orders, made through the services;
// connecting the account on the screens is the subject of t105.spec.ts and t115.spec.ts.

const DB_CWD = resolve(process.cwd(), "../../packages/db");

/** A store on its own (sandbox) account that offers JNE, Anteraja and SPX with COD, and one confirmed COD order for each entry. */
function storeWithOrders(prefix: string, asked: { courier: string; address: string }[]) {
  const { email, slug } = seedFixtureStore(prefix);
  const script = `
    import { createDb } from "./src/client.ts";
    import { createProduct } from "./src/seller/commerce/catalog.ts";
    import { placeOrder, searchDestinationAreas } from "./src/seller/commerce/checkout.ts";
    import { transitionOrder } from "./src/seller/commerce/orders.ts";
    import { sellerContext, storefrontScope } from "./src/platform/scoped.ts";
    import { keyFingerprint, keyHint, sealCredential } from "./src/shipping/credentials.ts";
    import { formatShippingQuote, saveCourierRules } from "./src/shipping/rules.ts";
    import { setPickupAddress, setPickupArea, shippingOptions } from "./src/shipping/shipping.ts";
    import { confirmDedicatedAccount } from "./src/shipping/sync.ts";
    import { setCartLine } from "./src/storefront/storefront.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const [u] = await admin.$client.unsafe("select id from \\"user\\" where email = '${email}'");
    const { scope } = await sellerContext(app, u.id);
    const productId = await createProduct(scope, { title: "Kaos Uji Pengiriman", status: "active", variant: { title: "M", price: 100000, stock: 20, weightGrams: 1000 } });
    await setPickupArea(scope, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    const key = "T162-E2E-${slug}-key-0123456789abcdef";
    const [acc] = await admin.$client.unsafe("insert into store_shipping_account (store_id, kind, status, external_user_id, environment) values ($1, 'seller_owned', 'needs_key', $2, 'sandbox') returning id", [scope.storeId, "store:" + scope.storeId]);
    const sealed = sealCredential("shipping_credentials", key, scope.storeId, Number(acc.id), "seller_owned");
    await admin.$client.unsafe("update store_shipping_account set sealed_key = $1, key_id = $2, sealed_at = now(), key_fingerprint = $3, key_hint = $4, status = 'active', last_result = 'ready', last_checked_at = now() where id = $5",
      [sealed.sealedKey, sealed.keyId, keyFingerprint("shipping_credentials", key), keyHint(key), acc.id]);
    await confirmDedicatedAccount(scope, { confirmed: true });
    await setPickupAddress(scope, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    await saveCourierRules(scope, { couriers: ["JNE", "anteraja", "spx"].map((courierCode) => ({ courierCode, enabled: true, codEnabled: true })) });
    const [v] = await admin.$client.unsafe("select id from variant where product_id = $1", [productId]);
    const sf = await storefrontScope(app, "${slug}");
    await searchDestinationAreas("menteng", undefined, sf); // COD is offered only for a destination whose province the area search has read
    const ids = [];
    for (const { courier, address } of ${JSON.stringify(asked)}) {
      const cart = await setCartLine(sf, undefined, { variantId: Number(v.id), quantity: 1 }, "add");
      const quote = await shippingOptions(sf, "b1b1b1b1b1b1b1b1b1b1b1b1", { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100000 });
      const { orderId } = await placeOrder(app, cart, {
        idempotencyKey: crypto.randomUUID(), buyerName: "Siti Rahmawati Kusumaningrum", buyerPhone: "08129" + String(Date.now()).slice(-7), shippingAddress: address,
        destinationAreaId: "b1b1b1b1b1b1b1b1b1b1b1b1", destinationAreaLabel: "Menteng, Menteng, Jakarta Pusat, DKI Jakarta 10310", courier, paymentMethod: "cod", shippingQuote: formatShippingQuote(quote.options),
      });
      await transitionOrder(scope, orderId, "confirm");
      ids.push(orderId);
    }
    await admin.$client.end();
    await app.$client.end();
    console.log("@@" + JSON.stringify(ids));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return { email, key: `T162-E2E-${slug}-key-0123456789abcdef`, ids: JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as number[] };
}

/** The worker books; a page shows it after a reload. */
const reloadUntil = (page: Page, path: string, testId: string, text: string | RegExp, within: (page: Page) => ReturnType<Page["locator"]> = (p) => p.locator("body")) =>
  expect
    .poll(
      async () => {
        await page.goto(path);
        return (await within(page).getByTestId(testId).textContent({ timeout: 1_000 }).catch(() => ""))?.trim() ?? "";
      },
      { timeout: 30_000, intervals: [500, 1000] },
    )
    .toMatch(text);
const ADDRESS = "Jl. Merdeka No. 1, Jakarta";

test("a booking names a pickup time and a vehicle, a courier that only collects is not offered a drop-off, and the courier's own label opens", async ({ page }, info) => {
  test.setTimeout(180_000);
  const { email, key, ids } = storeWithOrders("t162a", [{ courier: "JNE", address: ADDRESS }, { courier: "anteraja", address: ADDRESS }]);
  const [jne, anteraja] = ids as [number, number];
  await login(page, email, "/seller");
  const book = page.getByRole("form", { name: "Booking pengiriman" });

  // Anteraja collects only: no drop-off to choose, and the form says why.
  await page.goto(`/seller/orders/${anteraja}`);
  await expect(book.getByLabel("Dijemput kurir di alamat pickup")).toBeChecked();
  await expect(book.getByLabel("Antar sendiri ke agen kurir")).toHaveCount(0);
  await expect(book).toContainText("Anteraja tidak menerima paket yang diantar sendiri");

  // JNE takes a drop-off only when the provider switched it on for the account, so the pickup is preselected; its fields hide with a drop-off.
  const order = `/seller/orders/${jne}`;
  await page.goto(order);
  await expect(book.getByLabel("Dijemput kurir di alamat pickup")).toBeChecked();
  await evidence(page, info, "t162-booking-form");
  await book.getByLabel("Antar sendiri ke agen kurir").check();
  await expect(book.getByLabel("Jadwal jemput (WIB)")).toBeHidden();
  await expect(book.getByText("JNE Express: antar sendiri hanya bisa kalau sudah diaktifkan Mengantar")).toBeVisible();
  await evidence(page, info, "t162-booking-drop-off");
  await book.getByLabel("Dijemput kurir di alamat pickup").check();
  const at = book.getByLabel("Jadwal jemput (WIB)");
  const chosen = (await at.locator("option").nth(3).textContent())!;
  await at.selectOption({ label: chosen });
  await book.getByLabel("Kendaraan jemput").selectOption({ label: "Mobil" });
  await book.getByRole("button", { name: "Booking sekarang" }).click();
  await page.waitForURL(/saved=booking/);
  await reloadUntil(page, order, "order-status", "Dikirim");
  await expect(page.getByTestId("shipment-hand-over")).toContainText(chosen.slice(-5));
  await expect(page.getByTestId("shipment-hand-over")).toContainText("mobil");

  // The label: asked for in one press, and the browser goes to the file. Its address is on no page of ours.
  await page.route("https://label.invalid/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Label uji</title>" }));
  const label = page.getByRole("form", { name: "Label resmi kurir" });
  await label.getByLabel("Label resmi kurir (PDF)").selectOption({ label: "Thermal 10x10" });
  await evidence(page, info, "t162-order-booked");
  expect(await page.content()).not.toContain("label.invalid");
  await label.getByRole("button", { name: "Cetak label" }).click();
  await page.waitForURL(/^https:\/\/label\.invalid\/label-[a-f0-9]{24}\.pdf$/, { timeout: 45_000 });

  // Not ready within one press: the page keeps the label that was asked for, and the next press only reads it.
  const asked = /label-([a-f0-9]{24})/.exec(page.url())![1]!;
  // The page carries the id signed for this order; an id nobody signed opens nothing.
  await page.goto(`${order}?saved=label&label=${asked}.${"0".repeat(32)}`);
  await label.getByRole("button", { name: "Buka label" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Label ini tidak dikenal.");
  const bound = `${asked}.${createHmac("sha256", key).update(`bukalaris:label\0${jne}\0${asked}`).digest("hex").slice(0, 32)}`;
  await page.goto(`${order}?saved=label&label=${bound}`);
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Label masih disiapkan akun Mengantar toko. Tunggu sebentar, lalu klik Buka label.");
  await expect(label.getByLabel("Label resmi kurir (PDF)")).toHaveCount(0);
  await evidence(page, info, "t162-label-waiting");
  await label.getByRole("button", { name: "Buka label" }).click();
  await page.waitForURL(`https://label.invalid/label-${asked}.pdf`);
});

test("one hand-over for a batch: the order whose courier cannot follow it is named, the list shows the waybill or where the booking stands, and the order tells why", async ({ page }, info) => {
  test.setTimeout(180_000);
  const { email, ids } = storeWithOrders("t162b", [
    { courier: "JNE", address: ADDRESS },
    { courier: "anteraja", address: ADDRESS },
    { courier: "JNE", address: `${ADDRESS} [simulasi ORDER_ERRORS]` },
    { courier: "JNE", address: `${ADDRESS} [simulasi IDEMPOTENCY_REQUEST_UNRESOLVED]` },
  ]);
  const [booked, collectOnly, refused, doubtful] = ids as [number, number, number, number];
  await login(page, email, "/seller");
  await page.goto("/seller/orders");
  await evidence(page, info, "t162-list-before");
  const all = page.getByTestId("bulk-bar").getByRole("button", { name: "Pilih semua pesanan di halaman ini" });
  await page.getByRole("checkbox", { name: `Pilih pesanan #${booked}`, exact: true }).check();
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    // The table head with its box is hidden here, so the bar ticks the rest; it still fits.
    await expect(all).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await evidence(page, info, "w4-pick-all");
    await all.click();
    await expect(all).toHaveCount(0);
  } else {
    await expect(all).toBeHidden();
    for (const id of ids) await page.getByRole("checkbox", { name: `Pilih pesanan #${id}`, exact: true }).check();
  }
  await expect(page.getByTestId("bulk-bar")).toContainText("4 dipilih");
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Booking" }).click();
  const bar = page.getByRole("dialog", { name: "Booking 4 pesanan" });
  await expect(bar.getByLabel("Dijemput kurir di alamat pickup")).toBeChecked();
  await bar.getByLabel("Antar sendiri ke agen kurir").check();
  await expect(bar.getByText("Anteraja: tidak menerima paket yang diantar sendiri, jadi tidak dibooking.")).toBeVisible();
  await bar.getByRole("button", { name: "Booking sekarang" }).click();
  await expect(bar.getByRole("status")).toContainText("3 dari 4 pesanan masuk antrean booking.");
  const result = (id: number) => page.getByTestId("bulk-results").getByRole("listitem").filter({ hasText: `#${id}` });
  await expect(result(collectOnly)).toContainText("Tidak dibooking");
  await expect(result(collectOnly)).toContainText("Anteraja");
  await expect(result(booked)).toContainText("Masuk antrean");
  await evidence(page, info, "t162-bulk-result");

  const row = (id: number) => (p: Page) => p.getByRole("row").filter({ has: p.getByRole("link", { name: new RegExp(`^#${id} `) }) });
  await reloadUntil(page, "/seller/orders", "booking-waybill", `FAKE-JNE-${booked}`, row(booked));
  // The list tells where a booking stands; its badge leads to the order, which tells why.
  await reloadUntil(page, "/seller/orders", "booking-state", /Booking gagal/, row(refused));
  await reloadUntil(page, "/seller/orders", "booking-state", /Hasil di kurir belum pasti/, row(doubtful));
  await expect(row(refused)(page).getByRole("link", { name: "Booking gagal" })).toHaveAttribute("href", `/seller/orders/${refused}#shipment`);
  await reloadUntil(page, `/seller/orders/${refused}`, "shipment-error", /Berat maksimal 50 kg.*Nomor HP Siti tidak valid/);
  await reloadUntil(page, `/seller/orders/${doubtful}`, "shipment-error", /Hasil booking tidak pasti/);
  await page.goto("/seller/orders");
  await expect(row(booked)(page)).toContainText("Dikirim");
  await expect(row(collectOnly)(page).getByTestId("booking-state")).toHaveCount(0);
  await expect(row(refused)(page).getByTestId("booking-state")).toHaveText("Booking gagal");
  // An unknown outcome never reads as a failed booking.
  await expect(row(doubtful)(page).getByTestId("booking-state")).not.toHaveText("Booking gagal");
  // Nothing of the table is cut off, at any width it changes its columns at; the phone layout keeps the table for assistive technology.
  const cutOff = () => page.locator("[data-slot=table-container]").evaluate((box) => box.scrollWidth - box.clientWidth);
  for (const width of info.project.name === "mobile-320" ? [320, 480] : [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await cutOff(), `columns cut off at ${width} px`).toBeLessThanOrEqual(0);
    await evidence(page, info, `t162-list-${width}`);
  }
  const { nodes } = await (await page.context().newCDPSession(page)).send("Accessibility.getFullAXTree");
  const roles = (role: string) => nodes.filter((n) => n.role?.value === role).length;
  expect([roles("table"), roles("row"), roles("columnheader") > 0, roles("cell") > 0]).toEqual([1, 6, true, true]); // the header, the day and four orders
});

test("an SPX booking offers only the hours the courier has open, alone and for ticked orders (C48)", async ({ page }) => {
  test.setTimeout(120_000);
  const { email, ids } = storeWithOrders("w4spx", [{ courier: "spx", address: ADDRESS }, { courier: "spx", address: ADDRESS }]);
  const onlyOpen = async (form: ReturnType<Page["locator"]>) => {
    const values = () => form.getByLabel("Jadwal jemput (WIB)").locator("option").evaluateAll((all) => all.map((o) => Number((o as HTMLOptionElement).value.slice(11, 13))));
    await expect.poll(async () => Math.min(...(await values()))).toBe(14); // the fake opens 14:00 to 22:00
    await expect(form.getByText("Mengecek jam yang dibuka kurir…")).toHaveCount(0);
  };
  await login(page, email, "/seller");
  await page.goto(`/seller/orders/${ids[0]}`);
  const book = page.getByRole("form", { name: "Booking pengiriman" });
  await onlyOpen(book);
  await book.getByRole("button", { name: "Booking sekarang" }).click();
  await page.waitForURL(/saved=booking/);
  await reloadUntil(page, `/seller/orders/${ids[0]}`, "order-status", "Dikirim");
  await page.goto("/seller/orders");
  await page.getByRole("checkbox", { name: `Pilih pesanan #${ids[1]}`, exact: true }).check();
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Booking" }).click();
  await onlyOpen(page.getByRole("dialog", { name: "Booking 1 pesanan" }));
});

test("a booking that is not picked up is cancelled once and booked again; tickets and proof are read on request (C45, C46)", async ({ page }, info) => {
  test.setTimeout(120_000);
  const { email, ids } = storeWithOrders("w3a", [{ courier: "JNE", address: ADDRESS }]);
  const order = `/seller/orders/${ids[0]}`;
  await login(page, email, "/seller");
  await page.goto(order);
  const book = page.getByRole("form", { name: "Booking pengiriman" });
  await book.getByLabel("Antar sendiri ke agen kurir").check();
  await book.getByRole("button", { name: "Booking sekarang" }).click();
  await page.waitForURL(/saved=booking/);
  await reloadUntil(page, order, "order-status", "Dikirim");

  await expect(page.getByRole("button", { name: "Salin resi" })).toBeVisible();
  const help = page.getByTestId("parcel-help");
  await help.getByRole("button", { name: "Lihat tiket dan bukti antar" }).click();
  await expect(help.getByTestId("parcel-tickets")).toContainText("Tidak ada tiket dalam 6 bulan terakhir.");
  await expect(help.getByTestId("parcel-proof")).toContainText("Kurir belum mengirim foto atau video");
  await evidence(page, info, "w3-parcel-help");

  await page.getByRole("button", { name: "Batalkan booking" }).click();
  await page.waitForURL(/saved=cancel/);
  await reloadUntil(page, order, "order-status", "Diproses");
  await expect(page.getByTestId("shipment-status")).toHaveText("Dibatalkan di Mengantar");
  await expect(page.getByRole("button", { name: "Batalkan booking" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Coba lagi" })).toBeVisible();
  await evidence(page, info, "w3-booking-cancelled");
});

test("labels of several parcels come one by one, from the pickup tab only (C47)", async ({ page }, info) => {
  test.setTimeout(180_000);
  const { email, ids } = storeWithOrders("w3b", [{ courier: "JNE", address: ADDRESS }, { courier: "JNE", address: ADDRESS }]);
  await login(page, email, "/seller");
  for (const id of ids) {
    await page.goto(`/seller/orders/${id}`);
    const book = page.getByRole("form", { name: "Booking pengiriman" });
    await book.getByLabel("Antar sendiri ke agen kurir").check();
    await book.getByRole("button", { name: "Booking sekarang" }).click();
    await page.waitForURL(/saved=booking/);
  }
  for (const id of ids) await reloadUntil(page, `/seller/orders/${id}`, "order-status", "Dikirim");
  const bar = page.getByTestId("bulk-bar");
  const pickAll = async () => { for (const id of ids) await page.locator(`input[data-row-pick][value="${id}"]`).check(); }; // cards on a phone have no "select all"
  await page.goto("/seller/orders/ship");
  await pickAll();
  await expect(bar.getByRole("button", { name: "Label kurir" })).toHaveCount(0);
  await page.goto("/seller/orders/ship?state=awaiting_pickup");
  await pickAll();
  await bar.getByRole("button", { name: "Label kurir" }).click();
  const panel = page.getByRole("dialog", { name: "Label kurir 2 pesanan" });
  await panel.getByLabel("Ukuran label").selectOption({ label: "Thermal 10x10" });
  await panel.getByRole("button", { name: "Siapkan label" }).click();
  await expect(panel.getByRole("status")).toContainText("2 dari 2 label siap.", { timeout: 60_000 });
  for (const id of ids) await expect(panel.getByRole("link", { name: `Buka label #${id}` })).toHaveAttribute("href", /^https:\/\/label\.invalid\/label-[a-f0-9]{24}\.pdf$/);
  await evidence(page, info, "w3-labels");
  await panel.getByRole("button", { name: "Selesai" }).click();
  await page.reload();
  expect(await page.content()).not.toContain("label.invalid"); // kept nowhere
});
