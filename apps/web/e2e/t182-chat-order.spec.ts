import { expect, type Locator, type Page } from "@playwright/test";
import { activateNoJs, evidence, login, test, testPhone } from "./helpers";

// T-182, C49 and C50: an order taken by chat, entered in Seller Admin, and the state of the buyer's mail on the order.

async function toForm(page: Page, act: (target: Locator) => Promise<void>) {
  await page.goto("/seller/orders");
  await act(page.getByRole("link", { name: "Catat pesanan chat" }));
  await expect(page.getByRole("heading", { name: "Catat pesanan chat", level: 1 })).toBeVisible();
  await page.goto("/seller/orders/new?cari=Kaos+Katun+Basic"); // other specs add newer products
  await act(page.getByRole("link", { name: /^Tambah Kaos Katun Basic/ }).first());
  await expect(page.getByTestId("chat-order-lines").getByRole("listitem")).toHaveCount(1);
}

test("a member enters a chat order: items, destination, courier and total; what was typed survives a change of the items; the order names the member", async ({ page }, info) => {
  await login(page, "staff-a@bukalaris.local");
  await toForm(page, (t) => t.click());
  await page.getByRole("textbox", { name: "Cari kelurahan atau kecamatan" }).fill("menteng");
  await page.getByRole("link", { name: /^Pilih Menteng/ }).click();
  await expect(page.getByTestId("chat-order-area")).toContainText("Menteng");

  const total = page.getByTestId("total-cod-JNE");
  const one = await total.textContent();
  await page.getByLabel("Nama", { exact: true }).fill("Pembeli Chat");
  const quantity = page.getByRole("spinbutton", { name: /^Jumlah Kaos Katun Basic/ });
  await quantity.fill("2");
  await expect(page.getByRole("button", { name: "Perbarui jumlah" })).toBeHidden();
  await quantity.blur(); // leaving the field is enough
  await expect(total).not.toHaveText(one!);
  await expect(page.getByLabel("Nama", { exact: true })).toHaveValue("Pembeli Chat");
  // A number as a chat app copies it.
  const phone = testPhone();
  await page.getByLabel("Nomor HP").fill(`\u202a+62 ${phone.slice(1, 4)}-${phone.slice(4, 8)}-${phone.slice(8)}\u202c`);
  await page.getByLabel("Nomor HP").blur();
  await expect(page.getByLabel("Nomor HP")).toHaveValue(`+62${phone.slice(1)}`);
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 12 RT 01 RW 02, Jakarta 10310");
  await page.getByLabel("Email (opsional)").fill("pembeli-chat@example.test");
  // A courier that takes no COD switches it off; the total above the button follows the choice.
  const noCod = page.getByRole("radio", { name: /Tidak melayani COD/ }).first();
  if (await noCod.count()) {
    await noCod.check();
    await expect(page.getByRole("radio", { name: "Bayar di tempat (COD)" })).toBeDisabled();
  }
  await page.getByRole("radio", { name: /JNE/ }).check();
  await page.getByRole("radio", { name: "Bayar di tempat (COD)" }).check();
  await expect(page.getByTestId("chat-order-total")).toHaveText((await total.textContent())!);
  await evidence(page, info, "t182-chat-order");
  const shown = (await total.textContent())!;
  // A quantity typed but not updated is never dropped silently.
  await quantity.fill("3");
  await page.getByRole("button", { name: "Catat pesanan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Jumlah barang berubah" })).toBeVisible();
  await expect(total).not.toHaveText(shown);
  await quantity.fill("2");
  await quantity.blur();
  await expect(total).toHaveText(shown);
  // A voucher is judged when the order is made; a refused code stays in its field with everything else.
  const voucher = page.getByLabel("Kode voucher (opsional)");
  await voucher.fill("TIDAKADA1");
  await expect(page.getByText("Total COD sebelum voucher")).toBeVisible();
  await page.getByRole("button", { name: "Catat pesanan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /voucher/i })).toBeVisible();
  await expect(voucher).toHaveValue("TIDAKADA1");
  await expect(page.getByLabel("Nama", { exact: true })).toHaveValue("Pembeli Chat");
  await voucher.fill("");
  await page.getByRole("button", { name: "Catat pesanan" }).click();

  await expect(page).toHaveURL(/\/seller\/orders\/\d+\?saved=chat$/);
  await expect(page.getByTestId("order-status")).toHaveText("Menunggu konfirmasi");
  await expect(page.getByText(shown).first()).toBeVisible();
  await expect(page.getByText(/^Pesanan chat dicatat oleh .+ · /)).toBeVisible();
  // The worker writes the mail; its state follows from the mail server.
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("order-mail").first()).toContainText(/Menunggu dikirim|Diterima server email/, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByTestId("order-mail").first()).not.toContainText("pembeli-chat@example.test");
});

test("without JavaScript the steps and the form work, and a refusal keeps what was typed", async ({ browser, page: signIn, baseURL }) => {
  await login(signIn, "owner-a@bukalaris.local");
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: signIn.viewportSize() ?? undefined, storageState: await signIn.context().storageState() });
  const page = await context.newPage();
  await toForm(page, activateNoJs);
  const url = new URL(page.url());
  const item = [...url.searchParams.keys()].find((k) => /^i\d+$/.test(k))!;
  await page.goto(`/seller/orders/new?${item}=1&q=menteng`);
  await activateNoJs(page.getByRole("link", { name: /^Pilih Menteng/ }));
  await page.getByLabel("Nama", { exact: true }).fill("Tanpa Skrip");
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 12 RT 01 RW 02, Jakarta 10310");
  // Accepted by the browser, refused by the server.
  await page.getByLabel("Email (opsional)").fill("salah@localhost");
  await activateNoJs(page.getByRole("button", { name: "Catat pesanan" }));
  await expect(page.getByRole("alert").filter({ hasText: "email" })).toBeVisible();
  await expect(page.getByLabel("Nama", { exact: true })).toHaveValue("Tanpa Skrip");
  await page.getByLabel("Email (opsional)").fill("");
  await activateNoJs(page.getByRole("button", { name: "Catat pesanan" }));
  await expect(page).toHaveURL(/\/seller\/orders\/\d+\?saved=chat(#tujuan)?$/); // without script the browser carries the fragment of the form page through the redirect
  // What the header's menu holds stands there as links and closed forms.
  const refuse = page.locator("details").filter({ has: page.locator("summary", { hasText: /^(Tolak|Batalkan) pesanan$/ }) });
  await activateNoJs(refuse.locator("summary"));
  await refuse.getByLabel(/^Alasan/).fill("Pembeli berubah pikiran");
  await activateNoJs(refuse.getByRole("button"));
  await expect(page.getByTestId("order-status")).toHaveText("Dibatalkan");
  await context.close();
});
