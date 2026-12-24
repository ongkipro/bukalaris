// Thin entry point: `pnpm --filter @bukalaris/db bootstrap:console -- --holder a@x --holder b@x --runbook "<entry>" [--create] [--recovery]`.
// `--create` (T-160) makes the account of a holder who has none; they set a password through "Lupa kata sandi" on the Owner host.
// Runs as the owner/DBA role (MIGRATION_DATABASE_URL), never through the web app (IAM-15).
import { parseArgs } from "node:util";
import { sql } from "drizzle-orm";
import { createDb } from "./client.ts";
import { bootstrapConsole } from "./ops/capabilities-bootstrap.ts";

const { values } = parseArgs({
  options: { holder: { type: "string", multiple: true }, runbook: { type: "string" }, recovery: { type: "boolean" }, create: { type: "boolean" } },
});
const db = createDb(process.env.MIGRATION_DATABASE_URL, "MIGRATION_DATABASE_URL");
try {
  const done = await bootstrapConsole(db, { emails: values.holder ?? [], runbook: values.runbook ?? "", recovery: values.recovery, create: values.create });
  for (const h of done) console.log(`${h.email}: ${h.granted.length ? `granted ${h.granted.join(", ")}` : "already held every bootstrap capability"}`);
  // T-164: two holders can never give each other a sensitive capability, no screen adds a third, and this command refuses while two exist.
  const [{ n }] = (await db.execute(sql`select count(*)::int as n from operator_grant where capability = 'staff.manage' and (expires_at is null or expires_at > now())`)) as unknown as [{ n: number }];
  if (n < 3)
    console.log(
      `WARNING: ${n} of 3 needed people hold staff.manage. A sensitive capability (billing.manage, providers.manage, shipping.manage, ...) takes three: one asks, one approves, one receives. ` +
        "Run this again and name the missing people. With two holders, first revoke staff.manage from one of them on /admin/staff, then name that person and the third.",
    );
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
