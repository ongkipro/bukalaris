import { expect, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import { createHmac } from "node:crypto";
import postgres from "postgres";
import sharp from "sharp";
import { chooseDestination, DEV_PASSWORD, evidence, expectCheckout, joinAsNewAccount, login, openStep, saveTotpSecret, seedFixtureUser, showInStore, submitTotp, test, testPhone, totp, uploadPhoto } from "./helpers";

// T-164: a brand-new invited store, from nothing to its first delivered COD order, using only the screens. The operator creates the store, the
// seller follows the setup checklist link by link, a buyer without an account orders, the seller confirms and ships, the parcel arrives. Then the
// trial ends and the operator keeps the store selling with a free period, which a second person has to approve; that person first gets the
// permission to do so.
//
// Outside the screens, only what happens outside the product: the mailbox (`mail_outbox`), the courier's signed status notice, console staff
// (no screen creates them, the bootstrap command of docs/RUNBOOK.md does) and the passing of time (the trial days, a sign-in code that is ten
// minutes old). The courier is the simulated Mengantar account of the loopback harness: the first reading says "on delivery", the next one
// "delivered".
//
// It runs at both widths on one host, and in the project `host-mode` with every surface on its own host, as in production.

test.describe.configure({ mode: "serial" }); // the last test continues with the store of the first and the operator of the second

const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());

const tag = Date.now().toString(36);
const shop = { id: 0, name: "Toko Perdana", slug: `perdana-${tag}`, email: `penjual-${tag}@example.com`, about: "Kaos katun jahitan sendiri, dikirim setiap hari kerja." };
const shirt = "Kaos Katun Perdana";
const webhookSecret = `first-store-${tag}-webhook-secret-0123`;
// JNE on the simulated account asks Rp 12.000 up to 1 kg. The buyer bears the COD fee unless the seller changes it: 3% of goods and postage.
const bill = { goods: 89_000, postage: 12_000, total: 101_000, codFee: 3_030, courierCollects: 104_030 };
const rp = (n: number) => new RegExp(`Rp\\s?${n.toLocaleString("id-ID").replaceAll(".", "\\.")}(?!\\d)`);

const main = (page: Page) => page.getByRole("main");
const status = (page: Page) => main(page).getByRole("status");
const alert = (page: Page) => page.locator("p[role=alert]");

const splitHosts = () => test.info().project.name === "host-mode";
/** A person with their own browser, on the kind of screen of the project; `host` is the label their pages have on split hosts. */
const people: BrowserContext[] = [];
async function person(browser: Browser, host: string): Promise<Page> {
  const use = test.info().project.use;
  const base = new URL(use.baseURL!);
  if (splitHosts()) base.hostname = `${host}.localhost`;
  const context = await browser.newContext({ baseURL: base.origin, viewport: use.viewport!, isMobile: use.isMobile, hasTouch: use.hasTouch });
  people.push(context);
  const page = await context.newPage();
  return page;
}
test.afterEach(async () => {
  for (const context of people.splice(0)) await context.close();
});

/** A picture of the page itself: streamed content already counts as text while the browser still shows the loading state. */
const shoot = async (page: Page, info: TestInfo, step: string) => {
  await expect(page.locator("h1").first()).toBeVisible(); // by element: beside an open panel the page itself has no accessible name
  await evidence(page, info, step);
};

/** A page the worker changes in the background: load it again until it shows the expected text. */
const shows = (page: Page, path: string, testId: string, text: string) =>
  expect
    .poll(
      async () => {
        await page.goto(path);
        return (await page.getByTestId(testId).first().textContent().catch(() => ""))?.trim() ?? "";
      },
      { timeout: 30_000, intervals: [500, 1000] },
    )
    .toBe(text);

/** The seller's newest mail with this subject, once it has been written, and the link in it. */
async function sellerMail(subject: string): Promise<{ text: string; link: string }> {
  const read = async () => (await sql<{ text_body: string }[]>`select text_body from mail_outbox where to_email = ${shop.email} and subject = ${subject} order by id desc limit 1`)[0]?.text_body ?? "";
  await expect.poll(read, { message: `a mail "${subject}"`, timeout: 30_000 }).toContain("http");
  const text = await read();
  return { text, link: /https?:\/\/\S+/.exec(text)![0] };
}

/** Hydration puts the saved value back into a select once: choose until the choice stays. */
const choose = (select: Locator, value: string) =>
  expect(async () => {
    await select.selectOption(value);
    await select.page().waitForTimeout(300);
    expect(await select.inputValue()).toBe(value);
  }).toPass();

/** Console staff as the bootstrap command leaves them: they may manage staff, and nothing else yet. */
async function consoleStaff(name: string): Promise<string> {
  const email = seedFixtureUser(name);
  await sql`insert into platform_operator (user_id) select id from "user" where email = ${email}`;
  await sql`insert into operator_grant (user_id, capability) select id, c from "user", unnest(array['staff.manage', 'break_glass.approve']) as c where email = ${email}`;
  return email;
}
let secondOperator = "";

/** The next code of the seller's authenticator app that was not used yet (a code works once), waiting for it when needed. */
let usedStep = 0;
async function nextCode(page: Page, secret: string): Promise<string> {
  const step = () => Math.floor(Date.now() / 30_000) + 1;
  while (step() <= usedStep) await page.waitForTimeout(1_000);
  usedStep = step();
  return totp(secret, usedStep * 30_000);
}

/** A buyer without an account finds the shirt in the store and orders it, to be paid to the courier. */
async function orderByCod(buyer: Page, onCheckout?: () => Promise<void>): Promise<{ id: number; statusPath: string }> {
  await buyer.goto(splitHosts() ? "/" : `/s/${shop.slug}`);
  await expect(buyer.getByRole("contentinfo")).toContainText(shop.about); // the store's own words stand in the footer (D-95)
  await buyer.getByRole("link", { name: new RegExp(shirt) }).first().click();
  await expect(buyer.getByRole("heading", { name: shirt, level: 1 })).toBeVisible();
  await expect(main(buyer)).toContainText(rp(bill.goods));
  const photo = buyer.getByRole("img", { name: "Kaos katun warna hijau" }).first();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth), "the product photo loads").toBeGreaterThan(0);
  await buyer.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await expect(buyer.getByTestId("cart-subtotal")).toHaveText(rp(bill.goods));
  await buyer.getByRole("link", { name: "Checkout" }).click();
  await expectCheckout(buyer, shop.name);
  await chooseDestination(buyer);
  // Only the courier the seller switched on; the exact amount to hand over is known before ordering.
  await expect(buyer.locator('input[name="courier"]')).toHaveCount(1);
  await expect(main(buyer)).toContainText("JNE Express");
  await expect(buyer.getByTestId("cod-due")).toContainText(rp(bill.courierCollects));
  await buyer.locator('input[name="paymentMethod"][value="cod"]').check();
  const estimate = buyer.getByTestId("checkout-estimate");
  await expect(estimate).toContainText("Bayar ke kurir (COD)");
  await expect(estimate).toContainText(rp(bill.courierCollects));
  await buyer.getByLabel("Nama", { exact: true }).fill("Pembeli Contoh");
  await buyer.getByLabel("Nomor HP").fill(testPhone());
  await buyer.getByLabel("Alamat lengkap").fill("Jl. Menteng Raya No. 5, Jakarta Pusat");
  await onCheckout?.();
  await buyer.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(buyer.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  await expect(buyer.getByTestId("order-shipping")).toHaveText(rp(bill.postage));
  await expect(buyer.getByTestId("order-total")).toHaveText(rp(bill.total));
  await expect(buyer.getByTestId("cod-fee")).toHaveText(rp(bill.codFee));
  await expect(buyer.getByTestId("cod-bill")).toHaveText(rp(bill.courierCollects));
  await expect(main(buyer)).toContainText("Kamu membayar ke kurir saat barang tiba.");
  const id = Number((await buyer.getByTestId("order-id").textContent())!.replace("#", ""));
  return { id, statusPath: (await buyer.getByTestId("order-status-link").getAttribute("href"))! };
}

test("an invited seller sets the store up from the checklist, sells by COD and sees the parcel delivered", async ({ browser }, info) => {
  test.setTimeout(420_000);
  const operator = await person(browser, "owner");
  const seller = await person(browser, "app");
  const buyer = await person(browser, shop.slug);
  let secret = "";
  /** Every setup step starts on the seller's overview, by following the checklist's own link. */
  const follow = async (step: string) => {
    await seller.goto("/seller");
    const row = seller.getByTestId(`setup-step-${step}`);
    if (!(await seller.getByTestId(`setup-step-${step}-link`).isVisible())) await row.locator("summary").click(); // only the next step stands open
    await seller.getByTestId(`setup-step-${step}-link`).click();
  };
  const checklist = async (states: Record<string, string>) => {
    await seller.goto("/seller");
    for (const [step, state] of Object.entries(states)) await expect(seller.getByTestId(`setup-step-${step}-status`), step).toHaveText(state);
  };

  await test.step("the operator creates the store for an address without an account", async () => {
    await login(operator, "admin@bukalaris.local", "/admin");
    await operator.goto("/admin/stores");
    await operator.getByRole("link", { name: "Buat toko", exact: true }).click();
    await operator.getByLabel("Nama toko").fill(shop.name);
    await operator.getByLabel("Alamat link").fill(shop.slug);
    await operator.getByLabel("Email pemilik").fill(shop.email);
    await operator.getByRole("button", { name: "Buat toko" }).click();
    await expect(status(operator)).toHaveText("Toko dibuat. Undangan dikirim ke email pemilik.");
    await expect(operator.getByText(`Toko ini belum punya anggota. Undangan ke p***@e***.com menunggu sampai`)).toBeVisible();
    shop.id = Number(/\/admin\/stores\/(\d+)/.exec(operator.url())![1]);
    await expect(main(operator)).toContainText(`ID ${shop.id} ·`); // the number the free-period form asks for later
    await shoot(operator, info, "first-store-01-operator-created");
  });

  await test.step("the seller opens the invitation, chooses a password and lands on the checklist", async () => {
    await seller.goto((await sellerMail(`Undangan bergabung ke ${shop.name} di Bukalaris`)).link);
    await expect(main(seller)).toContainText(`Kamu diundang menjadi pemilik toko ${shop.name} untuk alamat ${shop.email}.`);
    await seller.getByLabel("Nama", { exact: true }).fill("Penjual Perdana");
    await seller.getByLabel("Kata sandi", { exact: true }).fill(DEV_PASSWORD);
    await seller.getByLabel("Ulangi kata sandi").fill(DEV_PASSWORD);
    await shoot(seller, info, "first-store-02-invitation");
    await joinAsNewAccount(seller, shop.email);
    await expect(seller.getByRole("heading", { name: "Ringkasan", level: 1 })).toBeVisible();
    await checklist({ terms: "Belum", mengantar_account: "Belum", pickup: "Belum", couriers: "Belum", webhook: "Disarankan", bank_account: "Belum" });
    const card = seller.getByTestId("setup-checklist");
    await expect(card).toContainText("0 dari 5 langkah wajib beres");
    await expect(card).not.toContainText(/AutoLaris|QRIS|virtual account/i); // D-79: no gateway, so nothing asks for one
    await shoot(seller, info, "first-store-03-checklist");
  });

  await test.step("the shipping page says what is missing instead of offering a search that cannot work", async () => {
    await seller.goto("/seller/shipping");
    await expect(seller.getByTestId("shipping-account-kind")).toHaveText("Akun Mengantar belum terhubung");
    await expect(seller.getByLabel(/Cari area/)).toHaveCount(0);
    await shoot(seller, info, "first-store-04-shipping-unconnected");
    await seller.getByRole("link", { name: "Hubungkan Akun Mengantar" }).click();
    await expect(seller).toHaveURL(/\/seller\/payments#mengantar$/);
  });

  await test.step("terms", async () => {
    await follow("terms");
    const terms = seller.getByRole("form", { name: "Setujui syarat penjual" });
    await terms.getByRole("checkbox").check();
    await terms.getByRole("button", { name: "Setujui syarat penjual" }).click();
    await expect(status(seller)).toContainText("Persetujuan syarat penjual tercatat");
  });

  await test.step("courier account: two-factor codes are switched on first, then the key is saved and the account confirmed", async () => {
    await follow("mengantar_account");
    const enrol = seller.getByTestId("mfa-needed").getByRole("link", { name: "Aktifkan di Keamanan akun" });
    await expect(enrol).toBeVisible();
    await shoot(seller, info, "first-store-05-two-factor-needed");
    await enrol.click();
    await expect(seller.getByRole("heading", { name: "Keamanan akun" })).toBeVisible();
    await seller.getByLabel("Kata sandi", { exact: true }).fill(DEV_PASSWORD);
    await seller.getByRole("button", { name: "Mulai aktivasi" }).click();
    secret = (await seller.getByTestId("totp-secret").textContent())!.trim();
    saveTotpSecret(shop.email, secret);
    await submitTotp(seller, secret);
    await expect(seller.getByRole("list", { name: "Kode cadangan" }).getByRole("listitem").first()).toBeVisible();
    await seller.getByRole("link", { name: "Lanjut ke Seller Admin" }).click();
    await expect(seller).toHaveURL(/\/seller\/payments$/); // back at the form that asked for the code
    await expect(seller.getByTestId("mfa-needed")).toHaveCount(0);

    await openStep(seller, "mengantar");
    const key = seller.getByRole("form", { name: "Simpan kunci Mengantar" });
    await expect(key.getByLabel("Lingkungan")).toHaveValue("production"); // "Produksi" without being asked: a sandbox account makes test orders no figure counts
    await key.getByLabel("Kunci API").fill(`first-store-${tag}-key-0123456789abcdef`);
    await key.getByLabel(/Kode verifikasi/).fill(await nextCode(seller, secret));
    await key.getByRole("button", { name: "Simpan dan cek" }).click();
    await expect(status(seller)).toContainText("Kunci lolos pengecekan");
    await expect(seller.getByTestId("mengantar-status")).toHaveText("Terhubung");

    await follow("mengantar_account");
    const dedicated = seller.getByRole("form", { name: "Konfirmasi akun khusus" });
    await dedicated.getByRole("checkbox").check();
    await dedicated.getByRole("button", { name: "Konfirmasi akun khusus" }).click();
    await expect(seller.getByTestId("dedicated-state")).toHaveText("Terkonfirmasi");
  });

  await test.step("pickup address", async () => {
    await follow("pickup");
    await seller.getByLabel(/Cari area/).fill("braga");
    await seller.getByRole("button", { name: "Cari", exact: true }).click();
    await seller.getByRole("link", { name: /^Pilih Braga/ }).click();
    const pickup = seller.getByRole("form", { name: "Alamat jemput" });
    await expect(pickup).toContainText("Braga, Sumur Bandung, Bandung");
    await pickup.getByLabel("Alamat jemput lengkap").fill("Jl. Braga No. 10, samping toko roti");
    await pickup.getByLabel("Nama penanggung jawab").fill("Penjual Perdana");
    await pickup.getByLabel("Nomor HP penanggung jawab").fill("081234567890");
    await pickup.getByRole("button", { name: "Simpan dan daftarkan alamat" }).click();
    await expect(seller.getByTestId("pickup-area")).toContainText("Braga, Sumur Bandung, Bandung");
    await expect(seller.getByTestId("shipping-ready")).toHaveText("Belum ada kurir"); // a new store starts with every courier off
    await shoot(seller, info, "first-store-06-shipping-ready");
  });

  await test.step("store profile, from the checklist while its last step is still open", async () => {
    // Every new store starts with all couriers off: ready to ship, yet a buyer would be offered none.
    await checklist({ terms: "Selesai", mengantar_account: "Selesai", pickup: "Selesai", couriers: "Belum", bank_account: "Belum" });
    await expect(seller.getByTestId("setup-checklist")).toContainText("3 dari 5 langkah wajib beres");
    await shoot(seller, info, "first-store-07-checklist-couriers-open");
    await seller.getByTestId("setup-also").getByRole("link", { name: "Profil toko" }).click();
    await seller.getByLabel("Deskripsi singkat").fill(shop.about);
    await seller.getByLabel("Nomor WhatsApp (opsional)").fill("081234567890");
    await seller.getByRole("button", { name: "Simpan", exact: true }).click();
    await expect(status(seller)).toBeVisible();
  });

  await test.step("one courier with COD completes the setup: no bank account, no gateway", async () => {
    await follow("couriers");
    const couriers = seller.getByRole("form", { name: "Kurir dan COD" });
    await couriers.getByLabel("Aktifkan JNE Express").check();
    await couriers.getByLabel("COD JNE Express").check();
    await couriers.getByRole("button", { name: "Simpan" }).click();
    await expect(couriers).toContainText("1 kurir nyala, COD di 1");
    await seller.goto("/seller");
    await expect(seller.getByTestId("setup-product-note")).toContainText("Toko sudah siap, tinggal pasang produk.");
    await expect(seller.getByTestId("setup-checklist")).toHaveCount(0);
    await shoot(seller, info, "first-store-08-setup-complete");
  });

  await test.step("the courier's status notices, from the note the checklist leaves behind", async () => {
    await seller.getByTestId("setup-webhook-note").getByRole("link", { name: "Aktifkan pembaruan" }).click();
    const form = seller.getByRole("form", { name: "Simpan Webhook Secret" });
    await form.getByLabel("Webhook Secret").fill(webhookSecret);
    await form.getByLabel(/Kode verifikasi/).fill(await nextCode(seller, secret));
    await form.getByRole("button", { name: "Simpan secret" }).click();
    await expect(seller.getByTestId("webhook-state")).toHaveText("Secret tersimpan");
  });
  const webhookUrl = (await seller.getByTestId("webhook-url").textContent())!.trim();

  await test.step("the first product: price, weight, stock, photo, then on sale", async () => {
    await seller.goto("/seller");
    await expect(seller.getByTestId("setup-webhook-note")).toHaveCount(0);
    await seller.getByTestId("setup-product-note").getByRole("link", { name: "Buka Produk" }).click();
    await seller.getByRole("link", { name: "Tambah produk", exact: true }).click();
    await seller.getByLabel("Judul produk").fill(shirt);
    await seller.getByLabel("Deskripsi").fill("Katun combed 30s, jahitan rapi, nyaman dipakai harian.");
    await seller.getByLabel("Harga (Rp)").fill(String(bill.goods));
    await seller.getByLabel("Stok", { exact: true }).fill("10");
    await seller.getByLabel("Berat (gram)").fill("250");
    await seller.getByRole("button", { name: "Simpan produk" }).click();
    await seller.waitForURL(/\/seller\/products\/\d+/);
    const photo = await sharp({ create: { width: 900, height: 900, channels: 3, background: "#2f6f5e" } }).jpeg().toBuffer();
    await uploadPhoto(seller, { name: "kaos.jpg", mimeType: "image/jpeg", buffer: photo }, "Kaos katun warna hijau");
    await expect(seller.getByTestId("product-images").getByRole("img", { name: "Kaos katun warna hijau" })).toBeVisible();
    await expect(seller.getByTestId("product-url")).toContainText("belum aktif");
    await showInStore(seller);
    await expect(seller.getByTestId("product-url")).not.toContainText("belum aktif");
    await shoot(seller, info, "first-store-09-product-active");
    await seller.goto("/seller");
    await expect(seller.getByRole("heading", { name: "Ringkasan", level: 1 })).toBeVisible();
    await expect(seller.getByTestId("setup-product-note")).toHaveCount(0); // nothing left to set up
  });

  const order = await test.step("a buyer without an account orders by COD", async () => {
    const placed = await orderByCod(buyer, () => shoot(buyer, info, "first-store-10-checkout"));
    await shoot(buyer, info, "first-store-11-confirmation");
    await buyer.goto(placed.statusPath);
    await expect(buyer.getByTestId("order-status")).toHaveText("Menunggu konfirmasi penjual");
    return placed;
  });
  const orderPath = `/seller/orders/${order.id}`;

  await test.step("a mail tells the seller about the order; the seller confirms it, books the courier and gets the waybill", async () => {
    const mail = await sellerMail(`[${shop.name}] Pesanan COD #${order.id} menunggu konfirmasi`);
    expect(mail.text).toMatch(rp(bill.courierCollects));
    await seller.goto(new URL(mail.link).pathname); // only the path: one worker serves every server of this harness and names the default one
    await expect(seller.getByTestId("order-status")).toHaveText("Menunggu konfirmasi");
    await seller.goto("/seller");
    await expect(seller.getByTestId("flow-confirm")).toHaveText(/^1/);
    await seller.getByTestId("flow-order").getByRole("heading").getByRole("link").click();
    await expect(seller).toHaveURL(new RegExp(`${orderPath}(\\?|$)`));
    await expect(main(seller)).toContainText("Pembeli Contoh");
    await expect(main(seller)).toContainText("Jl. Menteng Raya No. 5, Jakarta Pusat");
    await seller.getByRole("button", { name: "Konfirmasi pesanan" }).click();
    await expect(seller.getByTestId("order-status")).toHaveText("Baru");
    await shoot(seller, info, "first-store-12-order-confirmed");
    await seller.getByRole("form", { name: "Booking pengiriman" }).getByRole("button", { name: "Booking sekarang" }).click();
    await seller.waitForURL(/saved=booking/);
    await shows(seller, orderPath, "order-status", "Dikirim");
    await expect(seller.getByTestId("shipment-status")).toHaveText("Resi terbit, menunggu pickup");
    await expect(seller.getByTestId("shipment-resi")).toHaveText(`FAKE-JNE-${order.id}`);
    await seller.getByRole("button", { name: "Lainnya", exact: true }).click();
    await expect(seller.getByRole("menuitem", { name: "Cetak slip" })).toBeVisible();
    await seller.keyboard.press("Escape");
    await shoot(seller, info, "first-store-13-waybill");
    await buyer.goto(order.statusPath);
    await expect(buyer.getByTestId("order-status")).toHaveText("Dikirim");
    await expect(buyer.getByTestId("tracking")).toContainText(`FAKE-JNE-${order.id}`);
    await expect(buyer.getByTestId("tracking-timeline")).toContainText("Resi terbit dari JNE Express");
  });

  await test.step("the parcel travels: the seller asks once, then the courier reports the delivery", async () => {
    await seller.getByRole("button", { name: "Perbarui status" }).click();
    await seller.waitForURL(/saved=tracking/);
    await shows(seller, orderPath, "shipment-status", "Dalam pengiriman");
    const notice = JSON.stringify({ cnote_no: `FAKE-JNE-${order.id}`, order_id: `MGT-FAKE-${order.id}`, courier: "JNE", status_category: "DELIVERED" });
    const sentAt = String(Date.now());
    const received = await buyer.request.post(webhookUrl, {
      headers: { "content-type": "application/json", "x-timestamp": sentAt, "x-signature": createHmac("sha256", webhookSecret).update(`${sentAt}.${notice}`).digest("hex") },
      data: notice,
    });
    expect(await received.json()).toEqual({ ok: true, outcome: "read_enqueued" });
    await shows(seller, orderPath, "order-status", "Selesai");
    await expect(seller.getByTestId("shipment-status")).toHaveText("Terkirim ke pembeli");
    await shoot(seller, info, "first-store-14-delivered");
  });

  await test.step("the buyer's status page and the seller's overview both show the delivered order", async () => {
    await buyer.goto(order.statusPath);
    await expect(buyer.getByTestId("order-status")).toHaveText("Selesai");
    await expect(buyer.getByTestId("tracking-status")).toHaveText("Terkirim ke pembeli");
    await expect(buyer.getByTestId("cod-bill")).toHaveText(rp(bill.courierCollects));
    await shoot(buyer, info, "first-store-15-buyer-delivered");

    await seller.goto("/seller");
    await expect(seller.getByTestId("flow-confirm")).toHaveText(/^0/);
    await expect(seller.getByTestId("kpi-orders")).toContainText(/(^|\D)1(\D|$)/);
    await expect(seller.getByTestId("kpi-goods")).toContainText(rp(bill.goods));
    await expect(seller.getByTestId("collected-period-courier")).toContainText(rp(bill.courierCollects)); // T-204 S-01: delivered, so the courier holds the cash
    await expect(seller.getByTestId("collected-period-total")).toHaveText(/^Rp\s?0$/);
    await expect(seller.getByTestId("money-states")).toContainText(rp(bill.courierCollects));
    await shoot(seller, info, "first-store-16-seller-overview");
  });
});

test("the console's first three people: one asks for the billing permission, the second approves, the third receives it", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const asker = await person(browser, "owner");
  const decider = await person(browser, "owner");
  const [askerEmail, deciderEmail] = [await consoleStaff("pemohon"), await consoleStaff("pemutus")];
  secondOperator = await consoleStaff("penyetuju");
  await login(asker, askerEmail, "/admin");
  // They start without `dashboard.read`: the page every sign-in leads to names what they can open.
  await expect(main(asker)).toContainText("Yang bisa kamu buka");
  await main(asker).getByRole("link", { name: "Staf dan izin" }).click();
  await expect(main(asker).getByRole("heading", { level: 1 })).toHaveText(/^Staf/);
  await asker.getByTestId(`staf-${secondOperator}`).getByRole("link").click();
  await asker.getByRole("link", { name: "Beri izin" }).click();
  const form = asker.getByRole("form", { name: "Beri izin" });
  await choose(form.getByLabel("Izin", { exact: true }), "billing.manage");
  await form.getByLabel("Alasan").fill("Ikut memutuskan masa aktif gratis");
  await form.getByRole("button", { name: "Beri izin" }).click();
  // A sensitive permission becomes a request by itself; nothing is given on one person's word.
  const step = main(asker).getByTestId("approval-step");
  await expect(step).toContainText("Menunggu orang kedua");
  await expect(main(asker).getByTestId("izin-billing.manage")).toHaveCount(0);
  await expect(step.getByRole("button")).toHaveCount(0);
  const approval = /#(\d+)/.exec(await step.innerText())![1]!;
  const staffPage = asker.url();
  await shoot(asker, info, "first-store-17-permission-requested");
  await asker.goto("/admin/approvals?tab=mine");
  await expect(asker.getByTestId(`approval-${approval}`).getByTestId("approval-id")).toHaveText(approval);

  await login(decider, deciderEmail, "/admin");
  await decider.goto("/admin/approvals");
  const request = decider.getByTestId(`approval-${approval}`);
  await expect(request).toContainText("billing.manage");
  await request.getByLabel("Alasan keputusan").fill("Disepakati bersama");
  await request.getByRole("button", { name: "Setujui" }).click();
  await expect(status(decider)).toContainText("Keputusan tersimpan. Pemohon yang menjalankannya.");

  await asker.goto(staffPage);
  await step.getByRole("button", { name: "Berikan izin" }).click();
  await expect(main(asker).getByTestId("izin-billing.manage")).toBeVisible();
  await shoot(asker, info, "first-store-18-permission-given");
});

test("after the trial the operator gives a free period, a second person approves it, and the store sells on", async ({ browser }, info) => {
  test.setTimeout(300_000);
  const operator = await person(browser, "owner");
  const seller = await person(browser, "app");
  const buyer = await person(browser, shop.slug);
  const approver = await person(browser, "owner");
  // The trial and its 3-day grace are over (time travel as in t50.spec: the write-once guard is lifted for this one update).
  await sql.begin(async (tx) => {
    await tx`alter table store_subscription disable trigger store_subscription_guard`;
    await tx`update store_subscription set trial_ends_at = now() - interval '5 days', billing_anchor_date = ((now() - interval '5 days') at time zone 'Asia/Jakarta')::date, status = 'trial', past_due_at = null, grace_ends_at = null, current_period_start = null, current_period_end = null where store_id = ${shop.id}`;
    await tx`alter table store_subscription enable trigger store_subscription_guard`;
  });

  // The storefront stays open, so an order still arrives, but the seller can no longer act on it.
  const order = await orderByCod(buyer);
  const orderPath = `/seller/orders/${order.id}`;
  await login(seller, shop.email, "/seller");
  await seller.goto(orderPath);
  await expect(seller.getByTestId("billing-banner")).toContainText("Seller Admin hanya bisa dibaca");
  await seller.getByRole("button", { name: "Konfirmasi pesanan" }).click();
  await expect(alert(seller)).toContainText("Langganan belum aktif, sehingga Seller Admin hanya bisa dibaca.");
  await expect(seller.getByTestId("order-status")).toHaveText("Menunggu konfirmasi");
  await shoot(seller, info, "first-store-19-trial-over");
  await seller.getByTestId("billing-banner").getByRole("link").click();
  await expect(seller.getByTestId("billing-state")).toHaveText("Langganan habis");

  // First person: ask for it.
  await login(operator, "admin@bukalaris.local", "/admin");
  const billingRow = async () => {
    await operator.goto(`/admin/billing?tab=toko&q=${shop.id}`);
    return operator.getByTestId("billing-store-row").filter({ hasText: new RegExp(`#${shop.id}(?!\\d)`) });
  };
  await expect(await billingRow()).toContainText("Langganan habis");
  const reason = "Toko undangan, bulan pertama gratis";
  // C-10: the store is chosen by name; its period and Rp 0 stand there before anything is asked, and no number is typed.
  const openComp = async () => {
    await operator.goto("/admin/billing");
    await operator.getByRole("link", { name: "Beri masa gratis" }).click();
    const panel = operator.getByRole("dialog", { name: "Beri masa gratis" });
    await panel.getByLabel("Cari toko").fill(shop.slug);
    await panel.getByLabel("Cari toko").press("Enter");
    await panel.getByRole("link", { name: shop.slug }).click(); // the name alone may be on two stores
    await expect(panel.getByTestId("store-chosen")).toContainText(shop.name);
    return panel;
  };
  // An address that opens the panel at once: the server page and the browser must agree on what stands in it.
  const broken: string[] = [];
  operator.on("pageerror", (e) => broken.push(String(e)));
  await operator.goto("/admin/cases?panel=baru");
  await expect(operator.getByRole("dialog", { name: "Buka kasus baru" }).getByLabel("Cari toko")).toBeVisible();
  expect(broken).toEqual([]);
  const panel = await openComp();
  const ask = panel.getByRole("form", { name: "Ajukan masa gratis" });
  await expect(ask).toContainText(shop.name);
  await expect(ask).toContainText(/\d{4} sampai \d/);
  await expect(ask).toContainText("Rp 0");
  await ask.getByLabel("Alasan masa gratis").fill(reason);
  await ask.getByRole("button", { name: "Ajukan masa gratis" }).click();
  await expect(status(operator)).toContainText("Orang kedua memutuskannya di Persetujuan");
  const step = (await openComp()).getByTestId("approval-step");
  await expect(step).toContainText("Menunggu orang kedua");
  const approval = /#(\d+)/.exec(await step.innerText())![1]!;
  await shoot(operator, info, "first-store-20-comp-requested");

  // Nothing happens on one person's word: there is nothing to run yet (the service refuses it: w2-owner-console.test.ts), and one's own request cannot be approved.
  await expect(step.getByRole("button", { name: "Jalankan masa gratis" })).toHaveCount(0);
  await operator.goto("/admin/approvals?tab=mine");
  const own = operator.getByTestId(`approval-${approval}`);
  await expect(own).toContainText("Kamu tidak bisa menyetujui permintaanmu sendiri.");
  await expect(own.getByRole("button", { name: "Setujui" })).toHaveCount(0);

  // Second person: decide. Somebody who signed in longer than five minutes ago is told to sign in again, with a link that leads back here.
  await login(approver, secondOperator, "/admin");
  await sql`update session_mfa set verified_at = now() - interval '10 minutes' where user_id = (select id from "user" where email = ${secondOperator})`;
  const request = approver.getByTestId(`approval-${approval}`);
  const approve = async () => {
    await approver.goto("/admin/approvals");
    await expect(request).toContainText(reason);
    await request.getByLabel("Alasan keputusan").fill("Sesuai daftar toko undangan");
    await request.getByRole("button", { name: "Setujui" }).click();
  };
  await approve();
  await expect(alert(approver)).toContainText("Masuk lagi dengan kode baru, lalu ulangi.");
  await shoot(approver, info, "first-store-21-approver");
  await main(approver).getByRole("link", { name: "Masuk lagi" }).click();
  await expect(approver).toHaveURL(/\/login\?next=\/admin\/approvals$/);
  await login(approver, secondOperator, "/admin");
  await approve();
  await expect(status(approver)).toContainText("Keputusan tersimpan. Pemohon yang menjalankannya.");

  // First person again: run it. The store is active for one month and the seller can work on.
  await (await openComp()).getByRole("button", { name: "Jalankan masa gratis" }).click();
  await expect(status(operator)).toContainText("Masa gratis berjalan.");
  const row = await billingRow();
  await expect(row).toContainText("Berlangganan");
  await shoot(operator, info, "first-store-22-comp-granted");
  await seller.goto("/seller/billing");
  await expect(seller.getByTestId("billing-state")).toHaveText("Aktif");
  await expect(main(seller)).toContainText("Masa gratis (Rp 0)");
  await expect(seller.getByTestId("billing-banner")).toHaveCount(0);
  await shoot(seller, info, "first-store-23-seller-billing");
  await seller.goto(orderPath);
  await seller.getByRole("button", { name: "Konfirmasi pesanan" }).click();
  await expect(seller.getByTestId("order-status")).toHaveText("Baru");
});
