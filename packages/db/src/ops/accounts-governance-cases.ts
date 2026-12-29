// SA-20 cases and notes (DATA-14). A case is the container every account action, reveal and verification review cites.
// Notes are append-only and scrubbed of contact, URL, token and number shapes; the title is scrubbed too, so a case never
// carries personal data of its own (sensitive data is referenced by id).
import { and, desc, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { affiliate } from "../affiliate/schema-affiliate.ts";
import { jakartaDate } from "../billing/period.ts";
import type { Executor, Tx } from "../client.ts";
import { accountStatusEvent, supportAction, supportCase, supportCaseNote, CASE_KINDS, CASE_PRIORITIES, CASE_STATUSES, CASE_TRANSITIONS, SUBJECT_KINDS } from "./schema-governance.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { containing, searchText } from "../platform/page.ts";
import { store, user } from "../schema.ts";
import { requirePlatformCap } from "./capabilities.ts";
import { withinTx } from "./accounts-governance-reveal.ts";
import { staffChoices } from "./accounts-governance-staff.ts";
import { governed, maskName, OPEN_CASE_STATUSES, reasonCode, reasonText } from "./accounts-governance.ts";
import { neighboursOf, type Neighbours } from "./neighbours.ts";
import { scrubText } from "./ops.ts";
import { pgCode } from "./capabilities.ts";

const openInput = z.strictObject({
  kind: z.enum(CASE_KINDS).default("support"),
  subjectKind: z.enum([...SUBJECT_KINDS, "order_ref"]).optional(),
  subjectId: z.string().trim().regex(/^[A-Za-z0-9_.:-]{1,64}$/, "ID subjek tidak valid.").optional(),
  title: z.string().trim().min(3, "Judul minimal 3 karakter.").max(200),
  priority: z.enum(CASE_PRIORITIES).default("normal"),
  dueAt: z.date("Tanggal jatuh tempo tidak valid.").optional(),
  reasonCode: reasonCode.default("case_opened"),
  reason: reasonText,
});

/** Open a case (cases.write). The new row, its reason as the first note and its audit row are one transaction. */
export async function openCase(op: OperatorScope, raw: unknown): Promise<{ id: number; caseNumber: string }> {
  const i = openInput.parse(raw);
  if ((i.subjectKind === undefined) !== (i.subjectId === undefined)) throw new DomainError("invalid", "Jenis dan ID subjek harus diisi bersamaan.");
  return governed(op, { capability: "cases.write", action: "case.open", subjectKind: "case", subjectId: (c) => String(c.id), reasonCode: i.reasonCode, reason: i.reason }, async (tx) => {
    const [row] = await tx
      .insert(supportCase)
      .values({ kind: i.kind, subjectKind: i.subjectKind ?? null, subjectId: i.subjectId ?? null, title: scrubText(i.title, 200), priority: i.priority, dueAt: i.dueAt ?? null, openedByUserId: op.userId, assigneeUserId: op.userId })
      .returning({ id: supportCase.id, caseNumber: supportCase.caseNumber });
    await tx.insert(supportCaseNote).values({ caseId: row!.id, kind: "note", authorUserId: op.userId, body: scrubText(i.reason, 500) });
    return { id: row!.id, caseNumber: row!.caseNumber! };
  });
}

export interface CaseListItem {
  id: number;
  caseNumber: string;
  kind: string;
  title: string;
  status: string;
  priority: string;
  subjectKind: string | null;
  subjectId: string | null;
  assigneeUserId: string | null;
  assignee: string | null;
  /** A store by name; a person masked. Null when there is no subject or it is gone. */
  subject: string | null;
  dueAt: Date | null;
  overdue: boolean;
  createdAt: Date;
}
/** The names behind the ids of a page of cases. */
async function caseNames(exec: Executor, cases: readonly { subjectKind: string | null; subjectId: string | null; assigneeUserId: string | null }[]) {
  const ids = (kind: string) => cases.flatMap((c) => (c.subjectKind === kind && c.subjectId ? [c.subjectId] : []));
  const numbers = (kind: string) => ids(kind).filter((v) => /^[1-9]\d{0,14}$/.test(v)).map(Number);
  const people = [...new Set([...ids("user"), ...cases.flatMap((c) => c.assigneeUserId ?? [])])];
  const [stores, users, affiliates] = await Promise.all([
    numbers("store").length ? exec.select({ id: store.id, name: store.name }).from(store).where(inArray(store.id, numbers("store"))) : [],
    people.length ? exec.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, people)) : [],
    numbers("affiliate").length ? exec.select({ id: affiliate.id, name: affiliate.displayName }).from(affiliate).where(inArray(affiliate.id, numbers("affiliate"))) : [],
  ]);
  const named = (rows: readonly { id: string | number; name: string }[], id: string | null) => rows.find((r) => String(r.id) === id)?.name;
  return (c: (typeof cases)[number]) => {
    const subject = c.subjectKind === "store" ? named(stores, c.subjectId) : c.subjectKind === "user" ? named(users, c.subjectId) : c.subjectKind === "affiliate" ? named(affiliates, c.subjectId) : undefined;
    return { assignee: named(users, c.assigneeUserId) ?? null, subject: subject === undefined ? null : c.subjectKind === "store" ? subject : maskName(subject) };
  };
}

// A finished case has no deadline left: it is neither late nor listed among the dated ones. Microseconds, so the cursor is exact.
const DUE = sql`(case when ${supportCase.status} in ('open', 'in_progress', 'waiting') then (extract(epoch from ${supportCase.dueAt}) * 1000000)::bigint end)`;
const isOverdue = (c: { dueAt: Date | null; status: string }) => c.dueAt !== null && c.dueAt.getTime() < Date.now() && (OPEN_CASE_STATUSES as readonly string[]).includes(c.status);

const CASE_ORDER = [sql`${DUE} asc nulls last`, desc(supportCase.id)];
/** The filter of the case list as the address of the page holds it. */
function caseFilter(op: OperatorScope, raw: unknown) {
  const f = z.object({ status: z.enum([...CASE_STATUSES, "live"]).optional(), subjectKind: z.string().max(32).optional(), subjectId: z.string().max(64).optional(), q: z.string().optional(), kinds: z.array(z.enum(CASE_KINDS)).default([]), assignee: z.enum(["me", "none"]).optional(), cursor: z.string().regex(/^(\d{1,18}|-)\.[1-9]\d{0,14}$/).nullish(), limit: z.coerce.number().int().min(1).max(100).default(25) }).parse(raw);
  const text = searchText(f.q);
  const pattern = containing(text);
  // `kinds`: the kinds whose shown name matched the search (names live in the web app).
  const found = and(
    f.assignee && (f.assignee === "me" ? eq(supportCase.assigneeUserId, op.userId) : isNull(supportCase.assigneeUserId)),
    f.subjectKind ? eq(supportCase.subjectKind, f.subjectKind as never) : undefined,
    f.subjectId ? eq(supportCase.subjectId, f.subjectId) : undefined,
    text ? or(ilike(supportCase.caseNumber, pattern), ilike(supportCase.title, pattern), eq(supportCase.subjectId, text), f.kinds.length ? inArray(supportCase.kind, f.kinds) : undefined) : undefined,
  );
  return { f, found, inStatus: f.status === "live" ? inArray(supportCase.status, [...OPEN_CASE_STATUSES]) : f.status ? eq(supportCase.status, f.status) : undefined };
}
/** The cases right above and below one case in that list. */
export async function caseNeighbours(op: OperatorScope, id: number, raw: unknown = {}): Promise<Neighbours> {
  await requirePlatformCap(op, "cases.read");
  const { found, inStatus } = caseFilter(op, raw);
  return neighboursOf(op.exec, { id: supportCase.id, from: sql`${supportCase}`, found: and(inStatus, found), order: CASE_ORDER }, id);
}

/** Cases by deadline, the longest overdue first, then those without one by number. `status` may be `live`: everything not finished. */
export async function listCases(op: OperatorScope, raw: unknown = {}): Promise<{ items: CaseListItem[]; nextCursor: string | null; counts: Record<"all" | "live" | (typeof CASE_STATUSES)[number], number> }> {
  await requirePlatformCap(op, "cases.read");
  const { f, found, inStatus } = caseFilter(op, raw);
  const [due, id] = f.cursor?.split(".") ?? [];
  const older = due === undefined ? undefined : due === "-" ? sql`${DUE} is null and ${supportCase.id} < ${id}::bigint` : sql`(${DUE} is null or ${DUE} > ${due}::bigint or (${DUE} = ${due}::bigint and ${supportCase.id} < ${id}::bigint))`;
  const [rows, byStatus] = await Promise.all([
    op.exec
      .select({ c: supportCase, due: sql<string | null>`${DUE}::text` })
      .from(supportCase)
      .where(and(inStatus, found, older))
      .orderBy(...CASE_ORDER)
      .limit(f.limit + 1),
    op.exec.select({ status: supportCase.status, n: sql<number>`count(*)::int` }).from(supportCase).where(found).groupBy(supportCase.status),
  ]);
  const page = rows.slice(0, f.limit);
  const last = page.at(-1);
  const nameOf = await caseNames(op.exec, page.map(({ c }) => c));
  const n = (s: string) => byStatus.find((b) => b.status === s)?.n ?? 0;
  const statuses = Object.fromEntries(CASE_STATUSES.map((s) => [s, n(s)])) as Record<(typeof CASE_STATUSES)[number], number>;
  return {
    items: page.map(({ c }) => ({ id: c.id, caseNumber: c.caseNumber!, kind: c.kind, title: c.title, status: c.status, priority: c.priority, subjectKind: c.subjectKind, subjectId: c.subjectId, assigneeUserId: c.assigneeUserId, ...nameOf(c), dueAt: c.dueAt, overdue: isOverdue(c), createdAt: c.createdAt })),
    nextCursor: rows.length > f.limit && last ? `${last.due ?? "-"}.${last.c.id}` : null,
    counts: { ...statuses, live: OPEN_CASE_STATUSES.reduce((sum, s) => sum + n(s), 0), all: byStatus.reduce((sum, b) => sum + b.n, 0) },
  };
}

export async function getCase(op: OperatorScope, id: number) {
  await requirePlatformCap(op, "cases.read");
  const [c] = await op.exec.select().from(supportCase).where(eq(supportCase.id, id));
  if (!c) return null;
  const [notes, actions, events] = await Promise.all([
    op.exec.select({ id: supportCaseNote.id, kind: supportCaseNote.kind, body: supportCaseNote.body, createdAt: supportCaseNote.createdAt, author: user.name }).from(supportCaseNote).innerJoin(user, eq(user.id, supportCaseNote.authorUserId)).where(eq(supportCaseNote.caseId, id)).orderBy(supportCaseNote.id),
    op.exec.select({ id: supportAction.id, actionKind: supportAction.actionKind, status: supportAction.status, resultCode: supportAction.resultCode, createdAt: supportAction.createdAt }).from(supportAction).where(eq(supportAction.caseId, id)).orderBy(desc(supportAction.id)).limit(50),
    op.exec.select({ id: accountStatusEvent.id, subjectKind: accountStatusEvent.subjectKind, subjectId: accountStatusEvent.subjectId, fromStatus: accountStatusEvent.fromStatus, toStatus: accountStatusEvent.toStatus, reasonCode: accountStatusEvent.reasonCode, createdAt: accountStatusEvent.createdAt }).from(accountStatusEvent).where(eq(accountStatusEvent.caseId, id)).orderBy(desc(accountStatusEvent.id)).limit(50),
  ]);
  const holders = (n: (typeof notes)[number]) => (n.kind === "system" && /^assignee (\S+) -> (\S+): /.exec(n.body)?.slice(1)) || [];
  const ids = [...new Set(notes.flatMap(holders))].filter((v) => v !== "-");
  const staff = ids.length ? await op.exec.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids)) : [];
  const nameOf = (v: string) => (v === "-" ? v : (staff.find((s) => s.id === v)?.name ?? "staf yang sudah pergi"));
  const named = (n: (typeof notes)[number]) => {
    const [from, to] = holders(n);
    return from && to ? `assignee ${nameOf(from)} -> ${nameOf(to)}: ${n.body.slice(`assignee ${from} -> ${to}: `.length)}` : n.body;
  };
  // Notes were scrubbed when written; they are scrubbed again on the way out so a row written by another path cannot leak a contact shape.
  return { ...c, ...(await caseNames(op.exec, [c]))(c), caseNumber: c.caseNumber!, overdue: isOverdue(c), notes: notes.map((n) => ({ ...n, body: scrubText(named(n), 2000) })), actions, events };
}

/** Append a note (cases.write). Contact, URL, token and long-number shapes are removed before storage; a closed case takes no notes. */
export async function addCaseNote(op: OperatorScope, caseId: number, body: string): Promise<number> {
  const text = z.string().trim().min(1, "Catatan wajib diisi.").max(2000).parse(body);
  return governed(op, { capability: "cases.write", action: "case.note", subjectKind: "case", subjectId: String(caseId), reasonCode: "case_note", reason: "catatan kasus ditambahkan" }, async (tx) => {
    const [c] = await tx.select({ status: supportCase.status }).from(supportCase).where(eq(supportCase.id, caseId)).for("share");
    if (!c) throw new DomainError("not_found", "Kasus tidak ditemukan.");
    if (c.status === "closed") throw new DomainError("case_closed", "Kasus sudah ditutup.");
    const clean = scrubText(text, 2000);
    if (!clean) throw new DomainError("invalid", "Catatan kosong setelah dibersihkan dari data pribadi.");
    const [row] = await tx.insert(supportCaseNote).values({ caseId, authorUserId: op.userId, kind: "note", body: clean }).returning({ id: supportCaseNote.id });
    return row!.id;
  });
}

/**
 * Move a case along its legal transitions (DATA-14). The move is a compare-and-swap on the status the caller saw, so two staff members
 * moving the same case yield one change and one `conflict`. `resolved` needs a resolution code; a reopen (`resolved -> open`) is audited with its reason.
 */
export async function moveCase(op: OperatorScope, caseId: number, input: { from: (typeof CASE_STATUSES)[number]; to: (typeof CASE_STATUSES)[number]; resolutionCode?: string; reasonCode?: string; reason: string }): Promise<void> {
  const to = z.enum(CASE_STATUSES).parse(input.to);
  const from = z.enum(CASE_STATUSES).parse(input.from);
  if (!CASE_TRANSITIONS[from].includes(to)) throw new DomainError("illegal_transition", `Kasus tidak dapat dipindah dari ${from} ke ${to}.`);
  const resolution = input.resolutionCode ? reasonCode.parse(input.resolutionCode) : null;
  if (to === "resolved" && !resolution) throw new DomainError("resolution_required", "Kode penyelesaian wajib untuk menyelesaikan kasus.");
  await governed(op, { capability: "cases.write", action: to === "open" ? "case.reopen" : "case.move", subjectKind: "case", subjectId: String(caseId), reasonCode: input.reasonCode ?? "case_moved", reason: input.reason }, async (tx: Tx) => {
    try {
      const moved = await tx
        .update(supportCase)
        .set({
          status: to,
          updatedAt: sql`now()` as unknown as Date,
          ...(to === "resolved" ? { resolvedAt: sql`now()` as unknown as Date, resolutionCode: resolution } : {}),
          ...(to === "closed" ? { closedAt: sql`now()` as unknown as Date } : {}),
          ...(to === "open" ? { resolvedAt: null, resolutionCode: null } : {}),
        })
        .where(and(eq(supportCase.id, caseId), eq(supportCase.status, from)))
        .returning({ id: supportCase.id });
      if (moved.length === 0) {
        const [c] = await tx.select({ id: supportCase.id }).from(supportCase).where(eq(supportCase.id, caseId));
        throw c ? new DomainError("conflict", "Status kasus sudah berubah. Muat ulang halaman.") : new DomainError("not_found", "Kasus tidak ditemukan.");
      }
      await tx.insert(supportCaseNote).values({ caseId, authorUserId: op.userId, kind: "system", body: `status ${from} -> ${to}: ${scrubText(input.reason, 500)}` });
    } catch (err) {
      if (pgCode(err) === "23514") throw new DomainError("illegal_transition", "Perpindahan status kasus ini tidak diizinkan.");
      throw err;
    }
  });
}

/**
 * One change of a case that is not closed, as a compare-and-swap on what the caller saw (`seen`), with its system note. Of two people changing the
 * same thing one wins and the other gets `conflict`, with the name of who holds the case now.
 */
async function changeCase(tx: Tx, op: OperatorScope, caseId: number, seen: SQL, set: Partial<typeof supportCase.$inferInsert>, note: string): Promise<void> {
  const done = await tx
    .update(supportCase)
    .set({ ...set, updatedAt: sql`now()` as unknown as Date })
    .where(and(eq(supportCase.id, caseId), ne(supportCase.status, "closed"), seen))
    .returning({ id: supportCase.id });
  if (done.length === 0) {
    const [c] = await tx.select({ status: supportCase.status, holder: user.name }).from(supportCase).leftJoin(user, eq(user.id, supportCase.assigneeUserId)).where(eq(supportCase.id, caseId));
    if (!c) throw new DomainError("not_found", "Kasus tidak ditemukan.");
    if (c.status === "closed") throw new DomainError("case_closed", "Kasus sudah ditutup.");
    throw new DomainError("conflict", set.assigneeUserId !== undefined && c.holder ? `Kasus sudah dipegang ${c.holder}. Muat ulang halaman.` : "Kasus sudah berubah. Muat ulang halaman.");
  }
  await tx.insert(supportCaseNote).values({ caseId, authorUserId: op.userId, kind: "system", body: note });
}

const staffRef = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Pilih staf.").nullable();

/** Take (`assigneeId` is the caller), hand over or let go (null) of a case. The new holder is active staff with `cases.write`; the note keeps ids, `getCase` names them. */
export async function assignCase(op: OperatorScope, caseId: number, input: { expected: string | null; assigneeId: string | null; reason: string }): Promise<void> {
  const [expected, assigneeId] = [staffRef.parse(input.expected), staffRef.parse(input.assigneeId)];
  await governed(op, { capability: "cases.write", action: "case.assign", subjectKind: "case", subjectId: String(caseId), reasonCode: "case_assigned", reason: input.reason }, async (tx) => {
    if (assigneeId === expected) throw new DomainError("invalid", assigneeId ? "Kasus sudah dipegang staf itu." : "Kasus memang belum ada petugasnya.");
    if (assigneeId && !(await staffChoices(withinTx(op, tx), "cases.write", "cases.write")).some((s) => s.userId === assigneeId)) throw new DomainError("invalid_assignee", "Staf ini tidak aktif atau tidak punya izin mengurus kasus.");
    await changeCase(tx, op, caseId, sql`${supportCase.assigneeUserId} is not distinct from ${expected}`, { assigneeUserId: assigneeId }, `assignee ${expected ?? "-"} -> ${assigneeId ?? "-"}: ${scrubText(input.reason, 500)}`);
  });
}

const urgency = z.object({ priority: z.enum(CASE_PRIORITIES), dueAt: z.date("Tanggal jatuh tempo tidak valid.").nullable() });
/** 30/12/2026 in WIB. Slashes: the scrubber reads a date with dashes as a phone number. */
const dueDay = (at: Date | null) => (at ? jakartaDate(at).split("-").reverse().join("/") : "-");

/** Change the priority and the deadline of a case; `from` is what the caller saw. */
export async function rescheduleCase(op: OperatorScope, caseId: number, input: { from: z.input<typeof urgency>; to: z.input<typeof urgency>; reason: string }): Promise<void> {
  const [from, to] = [urgency.parse(input.from), urgency.parse(input.to)];
  const changes = [from.priority !== to.priority && `priority ${from.priority} -> ${to.priority}`, from.dueAt?.getTime() !== to.dueAt?.getTime() && `due ${dueDay(from.dueAt)} -> ${dueDay(to.dueAt)}`].filter((c) => c !== false);
  await governed(op, { capability: "cases.write", action: "case.reschedule", subjectKind: "case", subjectId: String(caseId), reasonCode: "case_rescheduled", reason: input.reason }, async (tx) => {
    if (changes.length === 0) throw new DomainError("invalid", "Prioritas dan tenggatnya masih sama.");
    // A Date keeps milliseconds, the column microseconds.
    const seen = sql`${supportCase.priority} = ${from.priority} and date_trunc('milliseconds', ${supportCase.dueAt}) is not distinct from ${from.dueAt?.toISOString() ?? null}::timestamptz`;
    await changeCase(tx, op, caseId, seen, to, `${changes.join(", ")}: ${scrubText(input.reason, 500)}`);
  });
}
