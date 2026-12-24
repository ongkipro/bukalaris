import { randomInt } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { login, test } from "./helpers";

// T-16/T-19: Idempotency-Key replay on Storefront API mutations and RL-STOREFRONT-API (429 + Retry-After), over HTTP.
const API = "/api/storefront/v1";

async function newChannel(page: Page, name: string): Promise<string> {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/channels");
  await page.getByRole("link", { name: "Tambah channel" }).click();
  await page.getByLabel("Nama").fill(name);
  await page.getByLabel("Alamat website").fill("https://toko-ayu.example");
  await page.getByLabel("Halaman setelah checkout").fill("/thanks");
  await page.getByRole("button", { name: "Buat channel" }).click();
  return (await page.getByTestId("channel-token").textContent())!.trim();
}

test("Storefront API: a retried add-to-cart replays once, a reused key with another body is 409, and budgets answer 429 with Retry-After", async ({ page, request }, info) => {
  const token = await newChannel(page, `API guard ${info.project.name} ${Date.now()}`);
  const tag = `${info.project.name}-${Date.now()}`;
  const net = [randomInt(1, 255), randomInt(1, 255)]; // fresh client IPs per run and project: the shared counter never carries over
  const ip = (n: number) => ({ "x-forwarded-for": `10.${net[0]}.${net[1]}.${n}` });
  const auth = { Authorization: `Bearer ${token}`, ...ip(1) };

  const variants = ((await (await request.get(`${API}/products/kaos-katun-basic`, { headers: auth })).json()) as { variants: { id: string; title: string }[] }).variants;
  const m = variants.find((v) => v.title === "M")!;
  const cartId = ((await (await request.post(`${API}/carts`, { headers: { ...auth, "Idempotency-Key": `cart-${tag}` }, data: { items: [] } })).json()) as { cart: { id: string } }).cart.id;

  const key = { ...auth, "Idempotency-Key": `add-${tag}` };
  const first = await request.post(`${API}/carts/${cartId}/items`, { headers: key, data: { variant_id: m.id, quantity: 2 } });
  const retry = await request.post(`${API}/carts/${cartId}/items`, { headers: key, data: { variant_id: m.id, quantity: 2 } });
  expect(first.status()).toBe(200);
  expect(first.headers()["idempotent-replayed"]).toBeUndefined();
  expect(retry.status()).toBe(200);
  expect(retry.headers()["idempotent-replayed"]).toBe("true");
  expect(await retry.json()).toEqual(await first.json());
  const cart = (await (await request.get(`${API}/carts/${cartId}`, { headers: auth })).json()) as { lines: { quantity: number }[] };
  expect(cart.lines.map((l) => l.quantity)).toEqual([2]); // the retry did not add again

  const reused = await request.post(`${API}/carts/${cartId}/items`, { headers: key, data: { variant_id: m.id, quantity: 5 } });
  expect(reused.status()).toBe(409);
  expect(await reused.json()).toMatchObject({ code: "idempotency_conflict" });
  const short = await request.post(`${API}/carts/${cartId}/items`, { headers: { ...auth, "Idempotency-Key": "too-short" }, data: { variant_id: m.id, quantity: 1 } });
  expect(short.status()).toBe(400);

  // Failed tokens from one IP: after 20 the IP is refused before any token check, even with a valid token; another IP is unaffected.
  for (let i = 0; i < 20; i++) expect((await request.get(`${API}/products`, { headers: { Authorization: "Bearer blsk_wrongwro_x", ...ip(2) } })).status()).toBe(401);
  const blocked = await request.get(`${API}/products`, { headers: { Authorization: "Bearer blsk_wrongwro_x", ...ip(2) } });
  expect(blocked.status()).toBe(429); // a further guess gets no answer
  expect(Number(blocked.headers()["retry-after"])).toBeGreaterThanOrEqual(1);
  expect(await blocked.json()).toMatchObject({ code: "rate_limited" });
  // A valid token still passes from that IP (a channel may share a NAT egress with whoever guessed), and other IPs are unaffected.
  expect((await request.get(`${API}/products`, { headers: { Authorization: `Bearer ${token}`, ...ip(2) } })).status()).toBe(200);
  expect((await request.get(`${API}/products`, { headers: auth })).status()).toBe(200);
  const badCart = await request.post(`${API}/carts/not-a-uuid/items`, { headers: auth, data: { variant_id: m.id, quantity: 1 } });
  expect(badCart.status()).toBe(404);

  // The channel's own budget: 300 requests a minute (a window may end mid-loop, so up to two windows are tried), then 429 with Retry-After.
  let last = await request.get(`${API}/products/kaos-katun-basic`, { headers: auth });
  for (let i = 0; i < 620 && last.status() === 200; i++) last = await request.get(`${API}/products/kaos-katun-basic`, { headers: auth });
  expect(last.status()).toBe(429);
  expect(Number(last.headers()["retry-after"])).toBeGreaterThanOrEqual(1);
});
