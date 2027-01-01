import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { DEV_PASSWORD, evidence, joinAsNewAccount, login, saveTotpSecret, signOut, submitTotp, test, totp, totpSecrets } from "./helpers";

// The dev Mailer stores mail in `mail_outbox`; the spec reads the links back from the e2e database
// (the /dev/outbox viewer is hidden in production builds, which this suite runs against).
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());

async function lastMailTo(email: string) {
  const [row] = await sql<{ text_body: string }[]>`select text_body from mail_outbox where to_email = ${email} order by id desc limit 1`;
  return row?.text_body ?? null;
}
const linkIn = (body: string) => /https?:\/\/\S+/.exec(body)![0];

/** /request-password-reset allows 3 requests per minute per IP in production; wait a 429 out instead of disabling it. */
async function requestReset(page: Page, email: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto("/account/recovery");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Kirim tautan" }).click();
    const outcome = await Promise.race([
      page.getByRole("status").waitFor().then(() => "ok" as const),
      page.getByText("Terlalu banyak permintaan").waitFor().then(() => "429" as const),
    ]);
    if (outcome === "ok") return (await page.getByRole("status").textContent())!;
    await page.waitForTimeout(61_000);
  }
  throw new Error("password reset kept being rate limited");
}

test("password recovery never reveals whether an account exists and resets through the e-mailed link", async ({ page }, info) => {
  test.setTimeout(240_000);
  const unknown = `nobody-${info.project.name}@example.com`;
  // Dedicated seed user: this test changes its password, so shared users (staff-a) stay intact for other specs.
  const known = "recovery-a@bukalaris.local";
  const newPassword = `Sandi-${info.project.name}-${Date.now()}`;

  const first = await requestReset(page, unknown);
  await evidence(page, info, "30-recovery-sent");
  const second = await requestReset(page, known);
  expect(first).toBe(second);
  expect(await lastMailTo(unknown)).toBeNull();
  const mail = await lastMailTo(known);
  expect(mail).toContain("/api/auth/reset-password/");

  await page.goto(linkIn(mail!));
  await page.waitForURL((u) => u.pathname === "/account/recovery/reset" && u.searchParams.has("token"));
  await page.getByLabel("Kata sandi baru", { exact: true }).fill(newPassword);
  await page.getByLabel("Ulangi kata sandi baru").fill("beda-sekali-12");
  await page.getByRole("button", { name: "Simpan kata sandi" }).click();
  await expect(page.getByText("Konfirmasi kata sandi tidak sama.")).toBeVisible();
  await page.getByLabel("Ulangi kata sandi baru").fill(newPassword);
  await page.getByRole("button", { name: "Simpan kata sandi" }).click();
  await expect(page.getByRole("status")).toContainText("berhasil diubah");
  await evidence(page, info, "31-recovery-done");
  // C12: the account holder is told, without a link to follow.
  const notice = (await lastMailTo(known))!;
  expect(notice).toContain("diganti pada");
  expect(notice).not.toMatch(/https?:/);

  // Single use: the same link is now rejected by Better Auth's callback.
  await page.goto(linkIn(mail!));
  await expect(page.getByText(/tidak valid atau sudah kedaluwarsa/)).toBeVisible();

  await login(page, known, "/seller", newPassword);
  await expect(page.getByRole("heading", { name: "Produk" })).toBeVisible();
});

// T-160: public sign-up is closed, so these two are how the first operator and every new seller get in.
test("an account created without a password sets its first one through recovery", async ({ page }, info) => {
  test.setTimeout(240_000);
  const email = `pertama-${info.project.name}-${Date.now()}@example.com`;
  await sql`insert into "user" (id, name, email, email_verified) values (${`first-${email}`}, 'Pertama', ${email}, false)`;
  await requestReset(page, email);
  await page.goto(linkIn((await lastMailTo(email))!));
  await page.getByLabel("Kata sandi baru", { exact: true }).fill(DEV_PASSWORD);
  await page.getByLabel("Ulangi kata sandi baru").fill(DEV_PASSWORD);
  await page.getByRole("button", { name: "Simpan kata sandi" }).click();
  await expect(page.getByRole("status")).toContainText("berhasil diubah");
  const [row] = await sql<{ n: number }[]>`select count(*)::int as n from account where user_id = ${`first-${email}`} and provider_id = 'credential' and password is not null`;
  expect(row!.n).toBe(1);
});

test("the operator creates a store for a new seller, corrects the address, and the seller joins as owner", async ({ page, browser }, info) => {
  const stamp = `${info.project.name}-${Date.now().toString(36)}`;
  const wrong = `salah-${stamp}@example.com`;
  const seller = `penjual-${stamp}@example.com`;
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/stores/new");
  await page.getByLabel("Nama toko").fill("Toko Undangan");
  await page.getByLabel("Alamat link").fill(`undangan-${stamp}`);
  await page.getByLabel("Email pemilik").fill(wrong);
  await page.getByRole("button", { name: "Buat toko" }).click();
  await expect(page.getByTestId("owner-invitation")).toContainText("Toko ini belum punya anggota.");
  await expect(page.getByTestId("owner-invitation")).toContainText("menunggu sampai");
  await expect(page.getByTestId("owner-invitation").getByRole("button", { name: "Kirim ulang" })).toBeVisible();
  await page.getByText("Kirim ke email lain").click();
  await page.getByLabel("Email pemilik").fill(seller);
  await evidence(page, info, "t160-reinvite-owner");
  await page.getByRole("button", { name: "Kirim undangan pemilik" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");

  const other = await browser.newContext({ baseURL: info.project.use.baseURL! });
  const guest = await other.newPage();
  await guest.goto(linkIn((await lastMailTo(wrong))!));
  await expect(guest.getByLabel(/Kata sandi/).first(), "the address typed wrong has no way in").toHaveCount(0);
  await guest.goto(linkIn((await lastMailTo(seller))!));
  await guest.getByLabel("Nama", { exact: true }).fill("Penjual Baru");
  await guest.getByLabel("Kata sandi", { exact: true }).fill(DEV_PASSWORD);
  await guest.getByLabel("Ulangi kata sandi").fill(DEV_PASSWORD);
  await joinAsNewAccount(guest, seller); // the overview with the setup checklist (T-164)
  await expect(guest.getByText(/Toko Undangan/).first()).toBeVisible();
  await other.close();
});

test("owner invites by e-mail; a new user accepts once, gets the invited role, and revoked links are dead", async ({ page }, info) => {
  const stamp = `${info.project.name}-${Date.now()}`;
  const invitee = `baru-${stamp}@example.com`;
  const revoked = `batal-${stamp}@example.com`;

  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/members");
  // At 320 px every member's row menu stays inside the viewport.
  const width = page.viewportSize()!.width;
  const rowMenus = page.getByRole("button", { name: /^Ubah peran / });
  await expect(rowMenus.first()).toBeVisible(); // past the route skeleton: the streamed rows are revealed after the load event
  const menus = await rowMenus.all();
  expect(menus.length, "member row menus found").toBeGreaterThanOrEqual(1);
  for (const menu of menus) {
    await expect(menu).toBeVisible();
    const box = (await menu.boundingBox())!;
    expect(box.x + box.width, "row menu inside the viewport").toBeLessThanOrEqual(width);
  }
  for (const [email, role] of [[invitee, "staff"], [revoked, "owner"]] as const) {
    await page.getByRole("link", { name: "Undang anggota" }).click();
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Peran", { exact: true }).selectOption(role);
    await page.getByRole("button", { name: "Kirim undangan" }).click();
    await expect(page.getByRole("status")).toHaveText("Tersimpan.");
    await expect(page.getByRole("cell", { name: email, exact: true })).toBeVisible();
  }
  await evidence(page, info, "40-members-invites");
  const revokes = await page.getByRole("button", { name: /^Batalkan undangan / }).all();
  expect(revokes.length, "both new invitations listed").toBeGreaterThanOrEqual(2);
  for (const revoke of revokes) {
    const box = (await revoke.boundingBox())!;
    expect(box.x + box.width, "revoke button inside the viewport").toBeLessThanOrEqual(width);
  }
  await page.getByRole("button", { name: `Batalkan undangan ${revoked}` }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  await expect(page.getByRole("cell", { name: revoked, exact: true })).toHaveCount(0);

  // Sent again: a new link goes out and the first one stops working.
  const firstLink = linkIn((await lastMailTo(invitee))!);
  await expect(page.getByRole("row").filter({ hasText: invitee }).getByTestId("invitation-mail")).toHaveText(/^Undangan (menunggu dikirim|diterima server email)$/);
  await page.getByRole("button", { name: `Kirim ulang undangan ${invitee}` }).click();
  await expect(async () => expect(linkIn((await lastMailTo(invitee))!)).not.toBe(firstLink)).toPass({ timeout: 10_000 });
  const inviteLink = linkIn((await lastMailTo(invitee))!);
  const revokedLink = linkIn((await lastMailTo(revoked))!);
  await page.context().clearCookies();

  await page.goto(revokedLink);
  await expect(page.getByText(/sudah dibatalkan/)).toBeVisible();

  await page.goto(inviteLink);
  await expect(page.getByText("Toko Ayu")).toBeVisible();
  await page.getByLabel("Nama").fill("Nadia Baru");
  await page.getByLabel("Kata sandi", { exact: true }).fill("Sandi-undangan-1");
  await page.getByLabel("Ulangi kata sandi").fill("Sandi-undangan-1");
  await evidence(page, info, "41-invite-accept");
  // The account is created atomically with the invitation; sign-in goes through the rate-limited route.
  await joinAsNewAccount(page, invitee, "Sandi-undangan-1");
  await expect(page.getByText("Toko Ayu · Staf")).toBeVisible();
  await evidence(page, info, "42-invite-landed");

  // Staff has no member management; the owner's pending list no longer shows the accepted invite.
  await page.goto("/seller/members");
  await expect(page.getByRole("link", { name: "Undang anggota" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Kirim undangan" })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: invitee })).toBeVisible(); // the member cell holds the name over the e-mail

  await page.goto(inviteLink);
  await expect(page.getByText(/sudah dipakai/)).toBeVisible();
});

/** Submit the operator's credentials and report where the form went (waits out a sign-in 429). */
async function startAdminSignIn(page: Page, email: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto("/login?next=/admin");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Kata sandi").fill(DEV_PASSWORD);
    await page.getByRole("button", { name: "Masuk" }).click();
    const outcome = await Promise.race([
      page.waitForURL((u) => u.pathname === "/account/security").then(() => "enrol" as const),
      page.getByLabel("Kode autentikator").waitFor().then(() => "totp" as const),
      page.getByText("Terlalu banyak percobaan").waitFor().then(() => "429" as const),
    ]);
    if (outcome !== "429") return outcome;
    await page.waitForTimeout(11_000);
  }
  throw new Error("sign-in kept being rate limited");
}

test("operator must enrol TOTP before the Owner console opens, then signs in with a code", async ({ page, browser }, info) => {
  const email = "admin@bukalaris.local";
  const outcome = await startAdminSignIn(page, email);
  if (outcome === "enrol") {
    // T-128: 150 stale session rows from long ago. Better Auth lists at most 100 sessions, so ending the others must not go
    // through that list. They are written before the second device signs in, as older rows would be.
    const oldRows = await sql`insert into session (id, token, user_id, expires_at, created_at, updated_at)
      select 't128-old-' || md5(random()::text || g), md5(random()::text || g) || md5(random()::text), u.id,
        now() - interval '20 days', now() - interval '50 days', now() - interval '50 days'
      from generate_series(1, 150) g, "user" u where u.email = ${email}`;
    expect(oldRows.count, "150 stale session rows written for the operator").toBe(150);
    // D-21 needs a second device: a session signed in before enrolment must not open the Owner console after it.
    const early = await browser.newContext();
    const earlyPage = await early.newPage();
    expect(await startAdminSignIn(earlyPage, email)).toBe("enrol");

    // Not enrolled yet (first project of the run): /admin is gated server-side.
    await page.goto("/admin");
    await page.waitForURL((u) => u.pathname === "/account/security");
    await expect(page.getByText("wajib mengaktifkan")).toBeVisible();
    await evidence(page, info, "50-mfa-required");

    await page.getByLabel("Kata sandi", { exact: true }).fill(DEV_PASSWORD);
    await page.getByRole("button", { name: "Mulai aktivasi" }).click();
    const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
    expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
    await evidence(page, info, "51-mfa-secret");
    const sessionCookie = async () => (await page.context().cookies()).find((c) => /(^|__Host-)bl_owner$|session_token$/.test(c.name));
    const sessionIdOf = async (p: Page) =>
      ((await (await p.goto("/api/auth/get-session"))!.json()) as { session?: { id?: string } } | null)?.session?.id ?? null;
    const before = await sessionCookie();
    expect(before?.value, "session cookie before enrolment").toBeTruthy();
    // Positive controls: a browser holding only that cookie is signed in, and so is the second device.
    const stale = await browser.newContext();
    await stale.addCookies([before!]);
    const stalePage = await stale.newPage();
    expect(await sessionIdOf(stalePage), "the captured cookie authenticates before enrolment").toBeTruthy();
    const earlyId = await sessionIdOf(earlyPage);
    expect(earlyId, "the second device is signed in before enrolment").toBeTruthy();
    // Once the code is accepted the page drops every other session (security-enrol.tsx). The test lets that request be sent and
    // then stops it, as a tab closed too early would, so that each server-side guarantee shows on its own.
    const revoke = page.waitForRequest((r) => new URL(r.url()).pathname === "/api/auth/revoke-other-sessions" && r.method() === "POST", { timeout: 60_000 });
    await page.route("**/api/auth/revoke-other-sessions", (route) => route.abort());
    await submitTotp(page, secret);
    await revoke;
    await page.unroute("**/api/auth/revoke-other-sessions");
    await expect(page.getByRole("status")).toContainText("aktif");
    // Enrolment replaces the session (Better Auth `replaceSession`): a new cookie, and the old one no longer authenticates.
    const after = await sessionCookie();
    expect(after?.value, "session cookie after enrolment").toBeTruthy();
    expect(after!.value).not.toBe(before!.value);
    expect(await sessionIdOf(stalePage), "the replaced session no longer authenticates").toBeNull();
    await stalePage.goto("/admin");
    await stalePage.waitForURL((u) => u.pathname === "/login", { timeout: 15_000 });
    await stale.close();
    // T-128 (D-60): the second device's session predates enrolment and never verified a code. The page's revoke did not run, but
    // the server ended every other session at enrolment. (D-21 for a live session without a code record: capabilities.spec.ts.)
    expect(await sessionIdOf(earlyPage), "the server ended the second device's session at enrolment").toBeNull();
    const [left] = await sql<{ n: number }[]>`select count(*)::int as n from session where id like 't128-old-%'`;
    expect(left!.n, "no stale session row of the user is left").toBe(0);
    await earlyPage.goto("/admin");
    await earlyPage.waitForURL((u) => u.pathname === "/login", { timeout: 15_000 });
    await early.close();
    await expect(page.getByRole("list", { name: "Kode cadangan" }).getByRole("listitem")).toHaveCount(10);
    saveTotpSecret(email, secret);
    await evidence(page, info, "52-mfa-backup-codes");
    await page.getByRole("link", { name: "Lanjut ke Owner console" }).click();
    await expect(page.getByRole("heading", { name: "Ringkasan" })).toBeVisible();

    // From now on sign-in needs the code.
    await signOut(page);
    await login(page, email, "/admin");
  } else {
    const secret = totpSecrets()[email];
    expect(secret, "secret recorded by the first project").toBeTruthy();
    await evidence(page, info, "53-mfa-login-code");
    await submitTotp(page, secret!);
    await page.waitForURL((u) => u.pathname === "/admin");
  }
  await expect(page.getByRole("heading", { name: "Ringkasan" })).toBeVisible();
  await page.goto("/admin/stores?sort=id");
  await expect(page.getByRole("heading", { name: "Toko", level: 1 })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Toko Ayu", exact: true })).toBeVisible();

  // A wrong code is rejected without a session.
  await signOut(page);
  expect(await startAdminSignIn(page, email)).toBe("totp");
  await page.getByLabel("Kode autentikator").fill(totp(totpSecrets()[email]!) === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "Verifikasi" }).click();
  await expect(page.getByText(/Kode tidak valid|Terlalu banyak/)).toBeVisible();
  expect((await page.request.get("/admin")).url()).toContain("/login");
});

test("a seller cannot reach Super Admin and the dev outbox is hidden in production", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/admin");
  await expect(page.getByText("Akses ditolak.")).toBeVisible();
  expect((await page.request.get("/dev/outbox")).status()).toBe(404);
});
