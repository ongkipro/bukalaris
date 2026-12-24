import { expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { answerDialog, evidence, login, test } from "./helpers";

// Owner console AutoLaris controls UI on SA-35 (/admin/settings/providers, T-106 follow-up):
// - providers.read-only operator sees health, locks, fee schedule and production status read-only (zero mutation forms)
// - providers.manage operator can lock/unlock a payment channel, publish append-only versioned fee rates,
//   record AutoLaris sandbox pass, complete four-eyes `providers.production_on` approval via SA-28 (/admin/approvals),
//   switch production ON then OFF; zero secrets ever rendered and zero horizontal scroll at 320 px.

const DB_CWD = resolve(process.cwd(), "../../packages/db");

function dbNode<T = unknown>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { randomUUID } from "node:crypto";
    import { hashPassword } from "better-auth/crypto";
    import { eq } from "drizzle-orm";
    import { account, platformOperator, user } from "./src/schema.ts";
    import { grantAsSystem } from "./src/ops/capabilities-grants.ts";
    const db = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const out = await (async () => { ${body} })();
    await db.$client.end();
    await admin.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], {
    cwd: DB_CWD,
    env: process.env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}

function seedStaff(email: string, caps: string[]) {
  dbNode(`
    if (!(await db.select().from(user).where(eq(user.email, ${JSON.stringify(email)}))).length) {
      const id = randomUUID();
      await db.insert(user).values({ id, email: ${JSON.stringify(email)}, name: ${JSON.stringify(email.split("@")[0])}, emailVerified: true });
      await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword("bukalaris-dev-123") });
      await db.insert(platformOperator).values({ userId: id });
      await grantAsSystem(db, { userId: id, capabilities: ${JSON.stringify(caps)}, source: "system_bootstrap", reason: "e2e fixture t106-console" });
    }
  `);
}

function resetAutoLarisPlatformState() {
  dbNode(`
    await admin.$client.unsafe("delete from payment_channel_lock where channel_code = 'OVO'");
    await admin.$client.unsafe("alter table payment_fee_rate disable trigger payment_fee_rate_append_only; delete from payment_fee_rate where version > 1; alter table payment_fee_rate enable trigger payment_fee_rate_append_only");
    await admin.$client.unsafe("delete from approval_request where action_key = 'providers.production_on' and target_id = 'autolaris'");
    await admin.$client.unsafe("update payment_production_switch set enabled = false, sandbox_pass_at = null, sandbox_pass_evidence = null where provider = 'autolaris'");
    await admin.$client.unsafe("alter table seller_terms_review disable trigger seller_terms_review_append_only; delete from seller_terms_review; alter table seller_terms_review enable trigger seller_terms_review_append_only");
  `);
}

function seedSellerTermsReview() {
  dbNode(`
    const { operatorScope } = await import("./src/platform/scoped.ts");
    const { recordSellerTermsReview } = await import("./src/platform/terms.ts");
    const [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, "admin@bukalaris.local"));
    const op = await operatorScope(db, u.id);
    await recordSellerTermsReview(op, { version: 1, adviserName: "Penasihat Hukum Uji", reviewedOn: "2026-12-01", note: "Ditinjau untuk uji E2E SA-35" });
  `);
}

test.describe("Owner console AutoLaris controls (SA-35, T-106)", () => {
  test.afterEach(() => {
    resetAutoLarisPlatformState();
  });

  test("providers.read-only operator sees AutoLaris status read-only with zero mutation forms", async ({ page }, info) => {
    const tag = randomBytes(3).toString("hex");
    const readerEmail = `prov-reader-${tag}@bukalaris.local`;
    seedStaff(readerEmail, ["dashboard.read", "providers.read"]);

    await login(page, readerEmail, "/admin");
    await page.goto("/admin/settings/providers");
    await expect(page.getByRole("heading", { name: "Kesehatan provider", level: 1 })).toBeVisible();
    await expect(page.getByTestId("autolaris-production-state")).toHaveText("Tertutup");
    await expect(page.getByTestId("fee-schedule-version")).toContainText("Versi");
    await expect(page.getByTestId("providers-readonly-note")).toBeVisible();
    await expect(page.getByRole("main").locator("form")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Kunci kanal|Terbitkan versi|Catat uji sandbox|Ajukan pembukaan/ })).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("link", { name: /Kunci kanal|Ubah tarif/ })).toHaveCount(0); // the panels that hold two of those forms
    const html = await page.getByRole("main").innerHTML();
    expect(html).not.toMatch(/api[_-]?key|secret|token|password/i);
    await evidence(page, info, "t106-console-readonly");
  });

  test("providers.manage locks/unlocks channels, publishes versioned fee rates, records sandbox pass, and switches production ON via four-eyes then OFF", async ({ page, browser }, info) => {
    test.setTimeout(180_000);
    resetAutoLarisPlatformState();
    const tag = randomBytes(3).toString("hex");
    const approverEmail = `prov-approver-${tag}@bukalaris.local`;
    seedStaff(approverEmail, ["dashboard.read", "providers.read", "providers.manage"]);
    // Not admin@: a host-mode spec of the same run may have enrolled that account on the owner host, whose key the gateway server does not have.
    const managerEmail = `prov-manager-${tag}@bukalaris.local`;
    seedStaff(managerEmail, ["dashboard.read", "providers.read", "providers.manage"]);

    await login(page, managerEmail, "/admin");
    await page.goto("/admin/settings/providers");
    await expect(page.getByTestId("autolaris-production-state")).toHaveText("Tertutup");

    // 1. Lock and unlock channel OVO.
    await page.getByRole("link", { name: "Kunci kanal", exact: true }).click();
    const lockForm = page.getByRole("form", { name: "Kunci kanal pembayaran" });
    await lockForm.getByLabel("Kode kanal").fill("ovo");
    await lockForm.getByLabel("Alasan penguncian").fill("Pemeliharaan kanal OVO sementara");
    await lockForm.getByRole("button", { name: "Kunci kanal" }).click();
    await expect(page.getByTestId("locked-channel-OVO")).toBeVisible();
    await expect(page.getByTestId("locked-channel-OVO")).toContainText("Pemeliharaan kanal OVO sementara");

    await page.getByRole("button", { name: "Aksi untuk kanal OVO" }).click();
    await page.getByRole("menuitem", { name: "Buka kunci" }).click();
    await answerDialog(page, "Alasan buka kunci OVO", "Kanal OVO kembali normal");
    await expect(page.getByTestId("locked-channel-OVO")).toHaveCount(0);

    // 2. Publish a new append-only fee-rate version for VABNI while preserving other channels.
    const beforeVer = Number(((await page.getByTestId("fee-schedule-version").textContent()) ?? "").replace(/\D/g, ""));
    await page.getByRole("link", { name: "Ubah tarif" }).click();
    const feeForm = page.getByRole("form", { name: "Terbitkan versi tarif biaya pembayaran" });
    await feeForm.getByLabel("Kode kanal").fill("VABNI");
    await feeForm.getByLabel("Dasar perhitungan").selectOption("flat");
    await feeForm.getByLabel("Persen (%)").fill("0");
    await feeForm.getByLabel("Biaya tetap (Rp)").fill("3500");
    await feeForm.getByLabel("Alasan penerbitan versi baru").fill("Penyesuaian tarif VA BNI uji E2E");
    await feeForm.getByRole("button", { name: "Terbitkan versi tarif baru" }).click();
    await expect(page.getByTestId("fee-schedule-version")).toHaveText(`Versi ${beforeVer + 1}`);
    await expect(page.getByTestId("fee-rate-VABNI")).toContainText("Rp");
    await expect(page.getByTestId("fee-rate-VABNI")).toContainText("3.500");
    await expect(page.getByTestId("fee-rate-QRIS")).toBeVisible(); // carried forward automatically

    // 3. Requesting production ON before sandbox pass is refused server-side.
    const reqForm = page.getByRole("form", { name: "Ajukan pembukaan produksi AutoLaris" });
    await reqForm.getByLabel("Alasan pembukaan").fill("Coba buka sebelum uji sandbox");
    await reqForm.getByRole("button", { name: "Ajukan pembukaan" }).click();
    await expect(page.locator("p[role=alert]")).toContainText("uji sandbox AutoLaris");

    // 4. Record AutoLaris sandbox pass + seller terms adviser review, then request four-eyes production ON.
    const sandboxForm = page.getByRole("form", { name: "Catat uji sandbox AutoLaris" });
    await sandboxForm.getByLabel("Bukti uji sandbox").fill("docs/tracks/t106-console-autolaris.md run E2E");
    await sandboxForm.getByLabel("Alasan pencatatan").fill("Semua jalur sandbox AutoLaris terverifikasi");
    await sandboxForm.getByRole("button", { name: "Catat uji sandbox" }).click();
    await expect(page.getByTestId("autolaris-sandbox-pass")).toContainText("docs/tracks/t106-console-autolaris.md run E2E");

    seedSellerTermsReview();
    await page.getByRole("form", { name: "Ajukan pembukaan produksi AutoLaris" }).getByLabel("Alasan pembukaan").fill("Sandbox lolos dan syarat penjual ditinjau");
    await page.getByRole("form", { name: "Ajukan pembukaan produksi AutoLaris" }).getByRole("button", { name: "Ajukan pembukaan" }).click();
    await expect(page).toHaveURL(/saved=production_requested&approval=\d+/);
    const approvalId = new URL(page.url()).searchParams.get("approval")!;
    expect(Number(approvalId)).toBeGreaterThan(0);
    await evidence(page, info, "t106-console-providers");

    // 5. Second operator with providers.manage approves the four-eyes request on SA-28 (/admin/approvals).
    const secondCtx = await browser.newContext({ baseURL: info.project.use.baseURL!, viewport: page.viewportSize()! });
    const sp = await secondCtx.newPage();
    try {
      await login(sp, approverEmail, "/admin");
      await sp.goto("/admin/approvals");
      const item = sp.getByTestId(`approval-${approvalId}`);
      await expect(item).toBeVisible();
      await expect(item).toContainText("autolaris");
      await item.getByLabel("Alasan keputusan").fill("Terverifikasi oleh operator kedua");
      await item.getByRole("button", { name: "Setujui" }).click();
      await expect(sp.getByRole("status")).toContainText("Keputusan tersimpan");
    } finally {
      await secondCtx.close();
    }

    // 6. Requester applies the approved production ON switch, then closes it immediately with one operator.
    const applyForm = page.getByRole("form", { name: "Terapkan pembukaan produksi AutoLaris" });
    await applyForm.getByLabel("ID persetujuan").fill(approvalId);
    await applyForm.getByLabel("Alasan penerapan").fill("Aktifkan panggilan produksi uji");
    await applyForm.getByRole("button", { name: "Buka panggilan produksi" }).click();
    await expect(page.getByTestId("autolaris-production-state")).toHaveText("Terbuka");
    await evidence(page, info, "t106-console-production-on");

    // Zero secrets anywhere on main.
    const html = await page.getByRole("main").innerHTML();
    expect(html).not.toMatch(/api[_-]?key|secret|token|password/i);

    // Close production switch (single operator safe direction, confirmed via dialog).
    const offForm = page.getByRole("form", { name: "Tutup panggilan produksi AutoLaris" });
    await offForm.getByLabel("Alasan penutupan").fill("Tutup kembali setelah verifikasi");
    await offForm.getByRole("button", { name: "Tutup panggilan produksi" }).click();
    await expect(page.getByTestId("autolaris-production-state")).toHaveText("Tertutup");
  });
});
