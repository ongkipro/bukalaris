import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { RESERVED_HOST_LABEL_LIST } from "../src/platform/host.ts";
import { admin, makeStore } from "./helpers.ts";

// T-70 Slice 1 follow-up: the database itself refuses a reserved host label as a store slug, so the migration that added the check is the
// automated pre-activation check for existing stores, and no path (seed, script, raw SQL) can create one later.
describe("T-70 store slugs never hold a reserved host label (store_slug_not_reserved_chk)", () => {
  it("the check lists exactly RESERVED_HOST_LABEL_LIST", async () => {
    const [row] = await admin.execute(sql`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'store_slug_not_reserved_chk'`);
    const listed = [...String(row!.def).matchAll(/'([a-z0-9-]+)'::text/g)].map((m) => m[1]).sort();
    expect(listed).toEqual([...RESERVED_HOST_LABEL_LIST].sort());
  });

  it("refuses every reserved label on insert and on update, even for the table owner; an ordinary slug passes", async () => {
    const s = await makeStore("toko-a");
    for (const label of RESERVED_HOST_LABEL_LIST) {
      const code = await admin.execute(sql`update store set slug = ${label} where id = ${s.storeId}`).then(() => "allowed", (e: { cause?: { code?: string; constraint_name?: string } }) => `${e.cause?.code}:${e.cause?.constraint_name}`);
      expect(code, label).toBe("23514:store_slug_not_reserved_chk");
    }
    const inserted = await admin.execute(sql`insert into store (slug, name) select 'www', 'X' from store where id = ${s.storeId}`).then(() => "allowed", (e: { cause?: { code?: string; constraint_name?: string } }) => `${e.cause?.code}:${e.cause?.constraint_name}`);
    expect(inserted).toBe("23514:store_slug_not_reserved_chk");
    await expect(admin.execute(sql`update store set slug = 'toko-a-baru' where id = ${s.storeId}`)).resolves.toBeDefined();
  });
});
