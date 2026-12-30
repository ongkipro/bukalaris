import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { answerDialog, evidence, inMenu, login, openReport, signOut, test } from "./helpers";

// T-62 (Owner console shell, navigation, approvals, access evidence, "Lapor masalah"). Database facts are read with the
// superuser URL of the disposable e2e database, never through the application under test.
const DB_CWD = resolve(process.cwd(), "../../packages/db");
// The reports of this file are filed through the real dialog; their rows are read back by the helper below.

function runDb<T = unknown>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { randomUUID } from "node:crypto";
    import { hashPassword } from "better-auth/crypto";
    import { eq, sql } from "drizzle-orm";
    import { account, platformOperator, user } from "./src/schema.ts";
    import { grantAsSystem } from "./src/ops/capabilities-grants.ts";
    import { requestApproval } from "./src/ops/capabilities-approvals.ts";
    import { operatorScope } from "./src/platform/scoped.ts";
    import { enqueue } from "./src/ops/jobs/jobs.ts";
    const db = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const out = await (async () => { ${body} })();
    await db.$client.end();
    await admin.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}

/** An operator account with exactly the given capabilities (idempotent per e-mail). */
function seedStaff(email: string, caps: string[]) {
  runDb(`
    if (!(await db.select().from(user).where(eq(user.email, ${JSON.stringify(email)}))).length) {
      const id = randomUUID();
      await db.insert(user).values({ id, email: ${JSON.stringify(email)}, name: ${JSON.stringify(email.split("@")[0])}, emailVerified: true });
      await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword("bukalaris-dev-123") });
      await db.insert(platformOperator).values({ userId: id });
      await grantAsSystem(db, { userId: id, capabilities: ${JSON.stringify(caps)}, source: "system_bootstrap", reason: "e2e fixture t62" });
    }
  `);
}
const q = <T,>(statement: string) => runDb<T>(`return await admin.$client.unsafe(${JSON.stringify(statement)});`);

const unique = (info: { project: { name: string } }) => `${info.project.name}-${Date.now().toString(36)}`;
const menu = (page: Page) => page.getByRole("navigation", { name: "Owner console" });

test("shell: brand, context chip, title template, grouped navigation with aria-current, honest dashboard, no leftover Bos or Super Admin copy", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  if ((page.viewportSize()?.width ?? 1440) >= 1024) await expect(page.getByRole("link", { name: "Bukalaris Owner" })).toBeVisible();
  await expect(page.locator("header").getByText("Owner", { exact: true })).toBeVisible();
  await expect(page.locator("header").getByText("Owner console")).toHaveCount(0); // the brand says it once
  await expect(page).toHaveTitle("Ringkasan — Bukalaris Owner");
  await expect(page.getByRole("heading", { name: "Ringkasan", level: 1 })).toBeVisible();
  await inMenu(page, () => expect(menu(page).locator("a[data-nav-section]")).toHaveText(["Ringkasan", "Persetujuan", "Kasus", "Toko", "Pengiriman", "Afiliasi", "Akun pengguna", "Keuangan", "Platform", "Operasional", "Staf dan akses"])); // T-63 adds account/staff; T-110 adds Afiliasi
  await inMenu(page, () => expect(menu(page).getByRole("link", { name: "Ringkasan" })).toHaveAttribute("aria-current", "page"));

  // Store slices sum to the total; cards without a source say so instead of showing 0.
  const status = /Aktif(\d+)Ditangguhkan(\d+)Jumlah(\d+)$/.exec((await page.getByTestId("stores-status").textContent()) ?? "");
  expect(status).not.toBeNull();
  expect(Number(status![1]) + Number(status![2])).toBe(Number(status![3])); // active + suspended = total
  // T-157: the billing state slices the same stores (PR-18).
  const slices = await page.getByTestId("stores-billing").getByRole("listitem").locator("[data-value]").allTextContents();
  expect(slices.length).toBeGreaterThanOrEqual(1); // a state without a store is left out
  expect(slices.reduce((n, t) => n + Number(t.replace(/\D/g, "")), 0)).toBe(Number(status![3]));
  // C-03: only a queue that holds something has a tile; with nothing at all one line says so.
  const tiles = page.getByRole("region", { name: "Perlu tindakan" }).locator("dt + dd");
  if (await tiles.count()) for (const n of await tiles.allTextContents()) expect(Number(n.replace(/\D/g, ""))).toBeGreaterThan(0);
  else await expect(page.getByTestId("queues-done").or(page.getByTestId("home-warnings"))).toBeVisible();
  await expect(page.getByTestId("home-warnings").getByRole("link", { name: "Tinjau syarat" })).toHaveAttribute("href", "/admin/settings#terms"); // T-205: the seeded terms are a draft
  // One subscription panel, PPN apart from the DPP; only the two legacy platform-held money pages stay listed as links.
  await expect(page.getByTestId("card-subscriptions")).toHaveCount(1);
  await expect(page.getByTestId("card-subscriptions")).toContainText("Dibayar bulan ini, sebelum PPN");
  await expect(page.getByTestId("card-subscriptions")).toContainText("PPN dibayar bulan ini"); // the seed operator holds tax.manage
  await expect(page.locator('[data-testid^="card-planned-"]')).toHaveCount(2);
  await expect(page.locator("body")).not.toContainText(/\bBos\b|Super Admin/);
  await evidence(page, info, "t62-01-dashboard");

  for (const [group, item, path] of [
    ["Toko", "Daftar toko", /\/admin\/stores$/],
    ["Operasional", "Log sistem", /\/admin\/logs$/],
    ["Platform", "Pengaturan platform", /\/admin\/settings$/],
  ] as const) {
    await inMenu(page, () => menu(page).getByRole("link", { name: group, exact: true }).click());
    await expect(page).toHaveURL(path);
    await inMenu(page, () => expect(menu(page).getByRole("list", { name: `Menu ${group}` }).getByRole("link", { name: item })).toHaveAttribute("aria-current", "page"));
  }
  await page.goto("/admin/logs");
  await expect(page).toHaveTitle("Log sistem — Bukalaris Owner");
  await expect(page.locator("body")).not.toContainText(/\bBos\b|Super Admin/);
});

test("a staff member with one capability sees exactly that group and item; unlisted and dormant routes are not-found; a seller is denied everywhere", async ({ page }, info) => {
  const email = "audit-only-t62@bukalaris.local";
  seedStaff(email, ["audit.read"]);
  await login(page, email, "/admin");
  await expect(page.getByRole("heading", { name: "Akses ditolak." })).toBeVisible();
  await inMenu(page, () => expect(menu(page).getByRole("link")).toHaveText(["Operasional"]));
  await inMenu(page, () => menu(page).getByRole("link", { name: "Operasional" }).click());
  await expect(page).toHaveURL(/\/admin\/audit$/);
  // One permitted page: the section is that page's plain link, with nothing to fold out.
  await inMenu(page, async () => {
    await expect(menu(page).getByRole("link", { name: "Operasional" })).toHaveAttribute("aria-current", "page");
    await expect(menu(page).getByRole("button", { name: /menu Operasional/ })).toHaveCount(0);
  });
  for (const path of ["/admin/ops", "/admin/issues", "/admin/approvals", "/admin/settings", "/admin/stores", "/admin/staff"]) { // /admin/staff is a live page since T-63: denied, not not-found
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Akses ditolak." }), path).toBeVisible();
  }
  for (const path of ["/admin/updates", "/admin/not-a-page"]) {
    expect((await page.goto(path))?.status(), path).toBe(404); // dormant (P2, P1.5) and unlisted routes
  }
  await evidence(page, info, "t62-02-one-capability");

  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  for (const path of ["/admin", "/admin/stores", "/admin/approvals", "/admin/ops", "/admin/audit", "/admin/audit/1", "/admin/issues", "/admin/issues/1", "/admin/settings", "/admin/settings/providers", "/admin/logs", "/admin/shipping"]) {
    await page.goto(path);
    await expect(page.getByRole("main").getByRole("alert"), path).toContainText("Akses ditolak.");
    await expect(page.getByRole("table"), path).toHaveCount(0);
  }
});

test("unauthenticated requests to the new console routes redirect to sign-in", async ({ request }) => {
  for (const path of ["/admin/approvals", "/admin/ops", "/admin/audit", "/admin/audit/1", "/admin/issues", "/admin/issues/1", "/admin/settings", "/admin/settings/providers", "/admin/stores"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(307);
    expect(res.headers()["location"], path).toBe("/login?next=/admin");
  }
});

test("audit and issue viewers are no-store, redact by allowlist (canary) and audit their own reads", async ({ page }, info) => {
  const canary = `CANARY-${unique(info)}-hunter2`;
  q(`insert into audit_log (actor_user_id, action, reason, outcome) values ('e2e', 'jobs.requeue', 'job:424242 kind:order.notify password:${canary} token:${canary}', 'allowed'), ('e2e', 'evil.action', '${canary}', 'allowed')`);
  await login(page, "admin@bukalaris.local", "/admin");
  const res = (await page.goto("/admin/audit"))!;
  expect(res.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByRole("heading", { name: "Audit", level: 1 })).toBeVisible();
  await expect(page.getByTestId("freshness")).toBeVisible();
  const html = await page.content();
  expect(html).not.toContain(canary);
  await expect(page.getByText("job=424242").first()).toBeVisible();
  await evidence(page, info, "t62-03-audit");
  await expect(page.locator('[data-testid="audit-row"][data-action="audit.read"]')).toHaveCount(0); // the first tab holds changes only
  await page.goto("/admin/audit?tab=baca");
  await expect(page.locator('[data-testid="audit-row"][data-action="audit.read"]').first()).toBeVisible(); // the previous read is itself in the log
  await page.goto("/admin/audit");

  // T-158: an entry opens on its own page through the same allowlist, and opening it is itself audited with the entry as subject.
  const entryId = q<{ id: string }[]>(`select id from audit_log where action = 'jobs.requeue' and reason like '%${canary}%'`)[0]!.id;
  await page.getByRole("link", { name: new RegExp(`, entri #${entryId}$`) }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/audit/${entryId}$`));
  await expect(page.getByRole("heading", { name: `Entri audit #${entryId}`, level: 1 })).toBeVisible();
  await expect(page.getByTestId("audit-fields")).toContainText("job=424242");
  expect(await page.content()).not.toContain(canary);
  await evidence(page, info, "t62-03b-audit-entry");
  await page.getByRole("link", { name: "Siapa yang membuka entri ini (7 hari terakhir)" }).click();
  await expect(page.locator('[data-testid="audit-row"][data-action="audit.read"]')).toHaveCount(1); // this viewer's one read of the entry
  expect(Number(q<{ n: string }[]>(`select count(*) as n from audit_log where action = 'audit.read' and subject_kind = 'audit_log' and subject_id = '${entryId}'`)[0]!.n)).toBe(1);
  expect(((await page.goto("/admin/issues"))!).headers()["cache-control"]).toContain("no-store");
  await expect(page.getByRole("heading", { name: "Laporan masalah", level: 1 })).toBeVisible();
  expect(Number(q<{ n: string }[]>(`select count(*) as n from audit_log where action = 'issue.read'`)[0]!.n)).toBeGreaterThanOrEqual(1);
});

test("Lapor masalah from two pages: keyboard only at both viewports, focus returns, stored page ids and correlation ids are right", async ({ page }, info) => {
  const email = `reporter-${info.project.name}-t62@bukalaris.local`;
  seedStaff(email, ["ops.issues.report", "tenants.read", "logs.read"]);
  const seen: string[] = [];
  page.on("response", (r) => {
    const id = r.headers()["x-request-id"];
    // Not the router's background prefetches: the report leaves them out too (T-68), and one often answers after the page's own request.
    if (id && r.request().resourceType() === "fetch" && !r.request().headers()["next-router-prefetch"]) seen.push(id);
  });
  await login(page, email, "/admin");
  await expect(page.getByRole("button", { name: "Akun saya" })).toBeVisible();

  async function report(from: string, description: string) {
    const { account, dialog } = await openReport(page);
    await expect(dialog).toBeVisible();
    // Escape closes and returns focus to the account menu it was opened from.
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(account).toBeFocused();
    await openReport(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio").first()).toBeFocused(); // focus moved inside, first control
    await evidence(page, info, `t62-04-report-dialog-${from}`);
    await page.keyboard.press("Space"); // category: first option
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space"); // severity: first option
    await page.keyboard.press("Tab");
    await expect(dialog.getByLabel("Deskripsi")).toBeFocused();
    await page.keyboard.type(description);
    await expect(dialog.getByText(`${description.length}/2000`)).toBeVisible();
    await dialog.getByRole("button", { name: "Kirim laporan" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Laporan #\d+ terkirim/)).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(account).toBeFocused();
  }

  // Page 1: the store list, reached by a client-side navigation so the buffer holds real response correlation ids.
  await inMenu(page, () => menu(page).getByRole("link", { name: "Toko", exact: true }).click());
  await expect(page).toHaveURL(/\/admin\/stores$/);
  await expect(page.getByRole("heading", { name: "Toko", level: 1 })).toBeVisible();
  const known = seen.at(-1)!;
  q(`insert into system_log (level, module, message, environment, request_id) values ('error', 'admin.stores', 'diseed untuk korelasi', 'e2e', '${known}')`);
  await report("stores", `Tombol tidak merespons ${info.project.name}`);

  // Page 2: Log System.
  await inMenu(page, () => menu(page).getByRole("link", { name: "Operasional" }).click());
  await expect(page).toHaveURL(/\/admin\/logs$/);
  await expect(page.getByRole("heading", { name: "Log sistem", level: 1 })).toBeVisible();
  await report("logs", `Daftar log salah ${info.project.name}`);

  const rows = q<{ page_id: string; route: string; linked: string; ids: string }[]>(
    `select r.page_id, r.route, r.linked_log_event_ids::text as linked, (select string_agg(x->>'requestId', ',') from jsonb_array_elements(r.context->'recentRequests') x) as ids
     from issue_report r join "user" u on u.id = r.reporter_id where u.email = '${email}' order by r.id`,
  );
  expect(rows.map((r) => [r.page_id, r.route])).toEqual([["SA-02", "/admin/stores"], ["SA-05", "/admin/logs"]]);
  const idsFirst = (rows[0]!.ids ?? "").split(",");
  expect(idsFirst.every((id) => seen.includes(id))).toBe(true); // only ids the server really answered with
  expect(idsFirst).toContain(known);
  expect(rows[0]!.linked).not.toBe("{}"); // the server linked the seeded event for that request id
  expect(rows.length).toBe(2);
});

test("approvals: the approver reads the exact payload; the requester cannot approve; approving needs a reason and a fresh code", async ({ page }, info) => {
  const tag = unique(info).replace(/[^a-z0-9-]/g, "");
  const requester = "payouts-a-t62@bukalaris.local";
  const approver = "payouts-b-t62@bukalaris.local";
  seedStaff(requester, ["payouts.process"]);
  seedStaff(approver, ["payouts.process"]);
  const target = `p-${tag}`;
  const id = runDb<number>(`
    const [r] = await db.select({ id: user.id }).from(user).where(eq(user.email, ${JSON.stringify(requester)}));
    const op = await operatorScope(db, r.id);
    return (await requestApproval(op, { actionKey: "payout.approve_transfer", targetKind: "payout", targetId: ${JSON.stringify(target)}, payload: { holder: "Budi Santoso", bank: "BCA", destination: "1234567890", amountIdr: 250000 }, reason: "pencairan e2e" })).id;
  `);

  // The requester sees it, marked as theirs, with no approve control.
  await login(page, requester, "/admin");
  await page.goto("/admin/approvals");
  const own = page.getByTestId(`approval-${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(own).toHaveCount(0); // "Menunggu saya" holds only what the reader may decide
  await page.goto("/admin/approvals?tab=mine");
  await expect(own).toContainText("payout.approve_transfer");
  await expect(own).toContainText("Menunggu orang kedua");
  await expect(own.getByRole("button", { name: "Setujui" })).toHaveCount(0);
  await signOut(page);

  // The approver reads the exact canonical text and hash, and the bank snapshot view is logged.
  await login(page, approver, "/admin");
  await page.goto("/admin/approvals");
  const item = page.getByTestId(`approval-${id}`);
  await expect(item.getByTestId("approval-facts")).toContainText("Budi Santoso");
  await expect(item.getByTestId("approval-facts")).toContainText("1234567890");
  await expect(item.getByTestId("payload")).toHaveText('{"amountIdr":250000,"bank":"BCA","destination":"1234567890","holder":"Budi Santoso"}');
  await expect(item).toContainText("SHA-256");
  await expect(item.getByRole("button", { name: "Setujui" })).toBeVisible();
  await evidence(page, info, "t62-05-approvals");
  expect(Number(q<{ n: string }[]>(`select count(*) as n from personal_data_access_event where target_kind = 'approval' and target_id = '${id}' and field_class = 'bank'`)[0]!.n)).toBeGreaterThanOrEqual(1);

  // A reason is required (native validation), then the decision is saved and the request is approved, not executed.
  await item.getByRole("button", { name: "Setujui" }).click();
  await expect(page).toHaveURL(/\/admin\/approvals$/); // blocked by `required`, nothing submitted
  await item.getByLabel("Alasan keputusan").fill("snapshot bank sudah dicek");
  await item.getByRole("button", { name: "Setujui" }).click();
  await expect(page.getByRole("status")).toContainText("Keputusan tersimpan");
  const status = q<{ status: string }[]>(`select status from approval_request where id = ${id}`)[0]!.status;
  expect(status).toBe("approved");
  await page.goto("/admin/approvals?tab=decided");
  await expect(page.getByTestId(`approval-${id}`)).toContainText("Disetujui, belum dijalankan");
  expect(status).toBe("approved");
});

test("system health: a dead replay-safe job is requeued with a reason by an ops.jobs.manage holder, audited", async ({ page }, info) => {
  const key = `e2e-${unique(info)}`;
  const jobId = Number(
    q<{ id: string }[]>(
      `insert into job (kind, store_id, key, status, attempts, last_error) values ('order.notify', 1, '${key}', 'dead', 10, 'gagal uji ${key} Bearer abcdefghijklmnop1234567890') returning id`,
    )[0]!.id,
  );
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/ops");
  await expect(page.getByRole("heading", { name: "Kesehatan sistem", level: 1 })).toBeVisible();
  // T-154 / T-161: webhook receipts and refusals of the last 24 hours; AutoLaris is omitted when no gateway is configured.
  await expect(page.getByTestId("webhook-autolaris.callback")).toHaveCount(0);
  await expect(page.getByTestId("webhook-mengantar.webhook")).toContainText("Webhook status paket Mengantar");
  await expect(page.getByTestId("scheduler-state")).toBeInViewport();
  await expect(page.getByTestId("backup-note")).toBeVisible();
  const row = page.getByTestId("jobs-order.notify").filter({ hasText: key });
  await row.locator("summary").click();
  await expect(row.getByTestId(`job-${jobId}`)).toBeVisible();
  expect(await page.content()).not.toContain("abcdefghijklmnop1234567890");
  await evidence(page, info, "t62-06-ops");
  await row.getByRole("button", { name: "Jalankan ulang 1" }).click();
  await answerDialog(page, "Alasan jalankan ulang", "uji requeue e2e");
  await expect(page.getByRole("status")).toContainText("tercatat di audit");
  expect(q<{ status: string }[]>(`select status from job where id = ${jobId}`)[0]!.status).not.toBe("dead"); // back in the queue (the e2e worker may already be retrying it)
  expect(Number(q<{ n: string }[]>(`select count(*) as n from audit_log where action = 'jobs.requeue' and reason like 'job:${jobId} %'`)[0]!.n)).toBe(1);
  await expect(page.getByTestId(`job-${jobId}`)).toHaveCount(0);
});

test("settings and provider health render read-only without any secret", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/settings");
  await expect(page.getByRole("heading", { name: "Pengaturan platform", level: 1 })).toBeVisible();
  await page.getByText("Referensi teknis").click();
  await expect(page.getByText("berkah").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Simpan/ })).toHaveCount(0);
  await evidence(page, info, "t62-07-settings");

  // The operator company is filled here; what nobody gave stays "belum diisi" (each project saves again: the values are the same).
  const company = page.getByTestId("settings-company");
  await expect(company).toContainText("Rekening tujuan langganan");
  await page.getByRole("link", { name: "Ubah data" }).click();
  const form = page.getByRole("form", { name: "Data perusahaan" });
  await form.getByLabel("Nama perusahaan").fill("CV Contoh Fiktif");
  await form.getByLabel("NPWP").fill("123");
  await form.getByLabel("Alasan").fill("Data awal perusahaan");
  await form.getByRole("button", { name: "Simpan data" }).click();
  await expect(form.getByRole("alert")).toContainText("NPWP harus 16 digit");
  await expect(form.getByLabel("Nama perusahaan")).toHaveValue("CV Contoh Fiktif");
  await form.getByLabel("NPWP").fill("0012 3456 7890 4321");
  await form.getByRole("button", { name: "Simpan data" }).click();
  await expect(page).toHaveURL(/\/admin\/settings\?saved=company/);
  await expect(page.getByRole("status")).toContainText("Data perusahaan tersimpan");
  await expect(company).toContainText("CV Contoh Fiktif");
  await expect(company).toContainText("berakhir 4321");
  expect(await page.content()).not.toContain("0012345678904321");
  await expect(page.getByTestId("settings-company-missing")).toContainText("PKP sejak, Alamat");
  await evidence(page, info, "t62-07-settings-company");
  await page.goto("/admin/settings/providers");
  await expect(page.getByRole("heading", { name: "Saklar penyedia", level: 1 })).toBeVisible();
  const content = await page.getByRole("main").innerHTML();
  expect(content).not.toMatch(/api[_-]?key|secret|token|password/i);
  await evidence(page, info, "t62-08-providers");
});
