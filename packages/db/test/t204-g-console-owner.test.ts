import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { openCase } from "../src/ops/accounts-governance-cases.ts";
import { activeRevealedFields, openOwnerEmails, revealStoreOwner } from "../src/ops/accounts-governance-reveal.ts";
import type { OperatorScope } from "../src/platform/scoped.ts";
import { auditLog, membership, operatorGrant, user } from "../src/schema.ts";
import { getStoreDetail } from "../src/storefront/content.ts";
import { admin, makeOperator, makeStore, makeUser } from "./helpers.ts";

// T-204 G-11: "Hubungi pemilik" on a store's page. Every name and address is a synthetic test value.

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? String(e));
const RIGHTS = ["tenants.read", "accounts.reveal", "cases.read", "cases.write"] as const;
type Access = { target_id: string; field_class: string; access_level: string; case_id: string; purpose_code: string; reason: string };
const fullReads = async () => (await admin.execute(sql`select target_id, field_class, access_level, case_id, purpose_code, reason from personal_data_access_event where access_level = 'full' order by id`)) as unknown as Access[];
const emailOf = async (id: string) => (await admin.select({ e: user.email }).from(user).where(eq(user.id, id)))[0]!.e;
const storeCase = (op: OperatorScope, storeId: number) => openCase(op, { subjectKind: "store", subjectId: String(storeId), title: "bantu toko baru", reason: "toko belum jalan" });
const reason = "bantu pemilik mulai jualan";

beforeEach(async () => {
  await admin.execute(sql`truncate support_case, support_case_note, personal_data_access_event restart identity cascade`);
});

describe("T-204 G-11: the owner's e-mail comes only through the audited reveal", () => {
  it("shows nothing before; then the e-mail of the asked owner only, with one full access event that names case and reason", async () => {
    const s = await makeStore("g11-toko");
    const second = await makeUser("g11-pemilik-dua");
    await admin.insert(membership).values({ storeId: s.storeId, userId: second, role: "owner" });
    const op = await makeOperator(RIGHTS);
    const owners = [s.ownerId, second];
    const mail = await emailOf(s.ownerId);
    expect(JSON.stringify(await getStoreDetail(op, s.storeId))).not.toContain(mail);
    expect((await openOwnerEmails(op, owners)).size).toBe(0);
    expect(await fullReads()).toEqual([]);

    const c = await storeCase(op, s.storeId);
    const out = await revealStoreOwner(op, s.storeId, s.ownerId, { caseRef: c.caseNumber, reason });
    expect(Object.keys(out)).toEqual(["expiresAt"]);
    expect(await fullReads()).toEqual([{ target_id: s.ownerId, field_class: "email", access_level: "full", case_id: c.caseNumber, purpose_code: "support_case", reason }]);
    const open = await openOwnerEmails(op, owners);
    expect([...open].map(([id, v]) => [id, v.email])).toEqual([[s.ownerId, mail]]);
    expect(await fullReads()).toHaveLength(2); // the read inside the window is an event too
    // A colleague with the same right sees nothing of it, and the audit log never holds the address.
    expect((await openOwnerEmails(await makeOperator(RIGHTS), owners)).size).toBe(0);
    expect(JSON.stringify(await admin.select().from(auditLog))).not.toContain(mail);
  });

  it("refuses without the right, without an open case about this store, without a reason, and for anyone who is not an owner of this store", async () => {
    const s = await makeStore("g11-satu");
    const other = await makeStore("g11-lain");
    const staff = await makeUser("g11-staf");
    await admin.insert(membership).values({ storeId: s.storeId, userId: staff, role: "staff" });
    const op = await makeOperator(RIGHTS);
    const [mine, foreign] = [await storeCase(op, s.storeId), await storeCase(op, other.storeId)];
    const ask = (who: OperatorScope, userId: string, caseRef: unknown, why = reason) => code(revealStoreOwner(who, s.storeId, userId, { caseRef, reason: why }));
    const reader = await makeOperator(["tenants.read", "cases.read"]);
    expect(await ask(reader, s.ownerId, mine.caseNumber)).toBe("forbidden");
    expect(await ask(reader, staff, mine.caseNumber)).toBe("forbidden"); // not "not_found": without the right nobody learns who owns a store
    expect(await admin.select().from(auditLog).where(and(eq(auditLog.actorUserId, reader.userId), eq(auditLog.action, "operator.denied")))).toHaveLength(2);
    expect(await ask(op, s.ownerId, "")).toBe("case_required");
    expect(await ask(op, s.ownerId, foreign.caseNumber)).toBe("case_mismatch");
    expect(await ask(op, s.ownerId, mine.caseNumber, " ")).toBe("ZodError");
    expect(await ask(op, staff, mine.caseNumber)).toBe("not_found");
    expect(await ask(op, other.ownerId, foreign.caseNumber)).toBe("not_found"); // an owner, but of another store
    expect(await fullReads()).toEqual([]);
  });

  it("the page shows nothing any more once the right is taken away or the window has passed", async () => {
    const s = await makeStore("g11-cabut");
    const op = await makeOperator(RIGHTS);
    const c = await storeCase(op, s.storeId);
    await revealStoreOwner(op, s.storeId, s.ownerId, { caseRef: c.caseNumber, reason });
    expect((await openOwnerEmails(op, [s.ownerId])).size).toBe(1);
    await admin.delete(operatorGrant).where(and(eq(operatorGrant.userId, op.userId), eq(operatorGrant.capability, "accounts.reveal")));
    const before = (await fullReads()).length;
    expect((await openOwnerEmails(op, [s.ownerId])).size).toBe(0);
    expect(await fullReads()).toHaveLength(before);
    expect(await activeRevealedFields(await makeOperator(RIGHTS), s.ownerId, ["email"])).toEqual([]);

    const again = await makeOperator(RIGHTS);
    await revealStoreOwner(again, s.storeId, s.ownerId, { caseRef: c.caseNumber, reason });
    await admin.execute(sql`alter table personal_data_access_event disable trigger personal_data_access_event_append_only`);
    await admin.execute(sql`update personal_data_access_event set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' where access_level = 'full'`);
    await admin.execute(sql`alter table personal_data_access_event enable trigger personal_data_access_event_append_only`);
    expect((await openOwnerEmails(again, [s.ownerId])).size).toBe(0);
  });
});
