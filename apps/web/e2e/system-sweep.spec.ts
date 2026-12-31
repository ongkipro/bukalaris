import { expect } from "@playwright/test";
import { login, test } from "./helpers";

// Addresses and refusals that ended in a server error, a script error or an empty form.

test("an address no page can have is not found, not a server error", async ({ request }) => {
  for (const path of ["/s/toko-a/cari?q=%00", "/s/toko-a/produk/a%00b", "/s/toko-a/produk/%E0%A4%A", "/checkout?store=%00"]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
  expect((await request.get("/s/toko-a/cari?q=100%25")).status()).toBe(200);
});

test("a list opened with a cursor or a courier that cannot exist still opens", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  for (const path of ["/seller/finance/income?cursor=0", "/seller/orders/ship?courier=constructor"]) {
    expect((await page.goto(path))!.status(), path).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});

test("a form for a browser without JavaScript is never inside a noscript", async ({ page }) => {
  // A form that is streamed after the page is put in its place by a script, which finds nothing inside a <noscript>: "reading 'parentNode'".
  await login(page, "owner-a@bukalaris.local");
  const html = await (await page.goto("/seller/channels?panel=baru"))!.text();
  expect(html).toContain("Buat channel");
  for (const [, inside] of html.matchAll(/<noscript>([^]*?)<\/noscript>/g)) expect(inside).not.toMatch(/<form|<template/);
  // With JavaScript the plain copy is gone: every field of the panel exists once.
  await expect(page.locator('[name="name"]')).toHaveCount(1);
});

test("refused affiliate terms keep what was typed", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/affiliates?tab=program");
  const form = page.getByRole("form", { name: "Pengaturan program afiliasi" });
  const rate = form.getByLabel("Tarif komisi standar (%)");
  const auto = form.getByRole("checkbox");
  const was = await auto.isChecked();
  await rate.fill("99,5");
  await auto.click();
  await form.getByRole("button", { name: "Simpan pengaturan program" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(rate).toHaveValue("99,5");
  await expect(auto).toBeChecked({ checked: !was });
});

test("a character the database cannot hold is refused in the form", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/collections/new");
  const title = page.getByRole("textbox", { name: "Judul koleksi" });
  await title.evaluate((el: HTMLInputElement) => { el.value = "Uji\u0000coba"; el.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.getByRole("button", { name: "Simpan koleksi" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Ada karakter yang tidak bisa disimpan");
});

test("a title without a space does not widen the page", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/collections/new");
  await page.getByRole("textbox", { name: "Judul koleksi" }).fill(`Lebar${Date.now()}${"kebaya".repeat(15)}`);
  await page.getByRole("button", { name: "Simpan koleksi" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("kebayakebaya");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

test("a dead referral link says so instead of an empty answer", async ({ page }) => {
  const res = await page.goto("/r/tautan-yang-tidak-ada").catch(() => null);
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Tautan tidak berlaku" })).toBeVisible();
});
