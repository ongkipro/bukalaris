// Easy logins for people who look at a demo (owner, 2026-12-31): `demo@` owns every demo store, `demo1@`, `demo2@` and so on own one each in the order the
// stores were made, `owner@` is the operator of the Owner console. Runs after `seed-demo.ts` on a staging or a local database, also on one that was filled
// earlier: `node src/demo/demo-login.ts`. It changes nothing without demo stores and refuses the same places as the demo seed. The password is public; what
// keeps strangers out of the Owner console is the secret link of the staging host.
import { hashPassword } from "better-auth/crypto";
import { and, eq, like } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { platformDb, type Db } from "../client.ts";
import { LOCAL_SEED_OPERATOR_CAPABILITIES } from "../ops/capabilities-bootstrap.ts";
import { grantAsSystem } from "../ops/capabilities-grants.ts";
import { account, membership, platformOperator, store, user } from "../schema.ts";
import { DEMO_SLUG_PREFIX } from "./data.ts";

export const EASY_PASSWORD = "bukalaris123";
const at = (name: string) => `${name}@bukalaris.com`;

/** Makes what is missing and answers with every address and the slugs it opens; `console` for the operator. */
export async function ensureDemoLogins(db: Db): Promise<Record<string, string[]>> {
  if (process.env.NODE_ENV === "production") throw new Error("demo-login: refused, NODE_ENV=production");
  const remote = [db.$client.options.host].flat().filter((h) => h && !h.startsWith("/") && !["localhost", "127.0.0.1", "::1", "[::1]"].includes(h));
  if (remote.length > 0) throw new Error("demo-login: refused, the database is not local");
  const stores = await db.select({ id: store.id, slug: store.slug }).from(store).where(like(store.slug, `${DEMO_SLUG_PREFIX}%`)).orderBy(store.id);
  if (stores.length === 0) return {};
  const hash = await hashPassword(EASY_PASSWORD);
  const logins = [{ email: at("demo"), name: "Demo Bukalaris", stores }, ...stores.map((s, i) => ({ email: at(`demo${i + 1}`), name: `Demo ${i + 1}`, stores: [s] })), { email: at("owner"), name: "Owner Bukalaris", stores: [] }];
  await db.transaction(async (tx) => {
    for (const l of logins) {
      let [who] = await tx.select({ id: user.id }).from(user).where(eq(user.email, l.email));
      if (!who) {
        who = { id: randomUUID() };
        await tx.insert(user).values({ id: who.id, email: l.email, name: l.name, emailVerified: true });
        await tx.insert(account).values({ id: randomUUID(), accountId: who.id, providerId: "credential", userId: who.id, password: hash });
        if (l.stores.length === 0) {
          await tx.insert(platformOperator).values({ userId: who.id });
          await grantAsSystem(tx, { userId: who.id, capabilities: LOCAL_SEED_OPERATOR_CAPABILITIES, source: "system_bootstrap", reason: "demo login for staging" });
        }
      }
      for (const s of l.stores) {
        const [has] = await tx.select({ storeId: membership.storeId }).from(membership).where(and(eq(membership.storeId, s.id), eq(membership.userId, who.id)));
        if (!has) await tx.insert(membership).values({ storeId: s.id, userId: who.id, role: "owner" });
      }
    }
  });
  return Object.fromEntries(logins.map((l) => [l.email, l.stores.length ? l.stores.map((s) => s.slug) : ["console"]]));
}

if (process.argv[1] && /demo-login\.ts$/.test(process.argv[1])) {
  const db = platformDb();
  try { for (const [email, opens] of Object.entries(await ensureDemoLogins(db))) console.log(`demo-login: ${email} ${opens.join(", ")}`); } finally { await db.$client.end(); }
}
