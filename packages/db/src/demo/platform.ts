// The Bukalaris side of the demo: where each store stands with its subscription, and what waits in the Owner console. Invoices, payments, approvals, claims, cases, notes
// and notices go through the services the console and the seller use. A paid term of last autumn cannot be made today, so it is paid now and its dates are moved to where they
// belong afterwards; the row guards refuse that to every login role of the app, so the owner of the tables lifts them inside one transaction, for `demo-*` stores only.
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { createInvoiceAsOperator, markApprovedInvoicePaid, requestMarkPaidApproval } from "../billing/console.ts";
import { ensureSubscriptionInvoice, newReference } from "../billing/invoices.ts";
import { addMonthsClamped, DAY_MS, jakartaDate, jakartaMidnight, periodBounds } from "../billing/period.ts";
import { syncSubscriptionState } from "../billing/state.ts";
import { requestTransferAccount, setApprovedTransferAccount, transferAccount } from "../billing/transfer-account.ts";
import { claimSubscriptionTransfer } from "../billing/transfer-claim.ts";
import type { Db, Tx } from "../client.ts";
import { addCaseNote, assignCase, moveCase, openCase } from "../ops/accounts-governance-cases.ts";
import { addStoreNote } from "../ops/accounts-governance-stores.ts";
import { decideApproval, payloadHash, canonicalPayload } from "../ops/capabilities-approvals.ts";
import { reportConsoleIssue, transitionIssue } from "../ops/console-issues.ts";
import { createNotice, endNotice } from "../ops/notices.ts";
import type { OperatorScope, SellerScope } from "../platform/scoped.ts";
import { withStore } from "../platform/tenant.ts";
import { approvalRequest } from "../schema.ts";
import { DEMO_SLUG_PREFIX, type DemoBilling } from "./data.ts";

const HOUR = 3_600_000;
const TRIAL_DAYS = 14;

export type DemoTimeline = { openedAt: Date; trialEndsAt: Date; anchor: string; coveredUntil: string };
/** When a store opened, so that its paid terms end `endsInDays` from today. A month that has no such day moves the end by a day or two; one that is past due stays inside its three days of grace. */
export function demoTimeline({ termMonths, paidTerms, endsInDays }: DemoBilling, now = new Date()): DemoTimeline {
  const months = termMonths * paidTerms;
  const day = (offset: number) => jakartaDate(new Date(now.getTime() + (endsInDays + offset) * DAY_MS));
  const offset = [0, -1, 1, -2, 2].filter((o) => endsInDays >= 0 || (endsInDays + o >= -2 && endsInDays + o <= 0)).find((o) => addMonthsClamped(addMonthsClamped(day(o), -months), months) === day(o)) ?? 0;
  const anchor = addMonthsClamped(day(offset), -months);
  const trialEndsAt = new Date(jakartaMidnight(anchor).getTime() + 10 * HOUR);
  return { openedAt: new Date(trialEndsAt.getTime() - TRIAL_DAYS * DAY_MS), trialEndsAt, anchor, coveredUntil: addMonthsClamped(anchor, months) };
}
export const demoAgeDays = (billing: DemoBilling, now = new Date()) => Math.floor((now.getTime() - demoTimeline(billing, now).openedAt.getTime()) / DAY_MS);

export type DemoAccount = { name: string; slug: string; billing: DemoBilling; storeId: number; owner: SellerScope; ownerEmail: string; ownerName: string };

const GUARDS = [
  ["store_subscription", "store_subscription_guard"],
  ["subscription_invoice", "subscription_invoice_immutable"],
  ["subscription_event", "subscription_event_append_only"],
  ["approval_request", "approval_request_guard"],
] as const;
const unguarded = (ownerDb: Db, work: (tx: Tx) => Promise<void>) =>
  ownerDb.transaction(async (tx) => {
    for (const [table, trigger] of GUARDS) await tx.execute(sql`alter table public.${sql.identifier(table)} disable trigger ${sql.identifier(trigger)}`);
    await work(tx);
    for (const [table, trigger] of GUARDS) await tx.execute(sql`alter table public.${sql.identifier(table)} enable trigger ${sql.identifier(trigger)}`);
  });

/** `finance` asks and records, `admin` approves. Runs after everything else of the stores: a store that is past due soon takes no more writes. */
export async function seedDemoBilling(db: Db, ownerDb: Db, finance: OperatorScope, admin: OperatorScope, accounts: DemoAccount[]): Promise<void> {
  const now = new Date();
  const today = jakartaDate(now);
  const past = (d: Date) => new Date(Math.min(d.getTime(), now.getTime() - 60_000)).toISOString();
  if (!(await transferAccount(db))) {
    const { id } = await requestTransferAccount(finance, { bank: "Bank Contoh", bankAccountNumber: "0000900900", bankAccountHolder: "Rekening Demo Bukalaris", reason: "Rekening penerima langganan untuk data demo" });
    await decideApproval(admin, id, "approve");
    await setApprovedTransferAccount(finance, { approvalId: id });
  }

  for (const a of accounts) {
    const t = demoTimeline(a.billing, now);
    const own = sql`store_id = ${a.storeId} and exists (select 1 from public.store s where s.id = ${a.storeId} and s.slug like ${`${DEMO_SLUG_PREFIX}%`})`;
    const [{ mail }] = (await db.execute(sql`select coalesce(max(id), 0)::text as mail from mail_outbox`)) as unknown as { mail: string }[];
    const setSubscription = (tx: Tx, anchor: string, start: string | null, end: string | null) => tx.execute(sql`
      update public.store_subscription set billing_anchor_date = ${anchor}::date, trial_ends_at = ${new Date(jakartaMidnight(anchor).getTime() + 10 * HOUR).toISOString()}::timestamptz,
        current_period_start = ${start && jakartaMidnight(start).toISOString()}::timestamptz, current_period_end = ${end && jakartaMidnight(end).toISOString()}::timestamptz where ${own}`);

    for (let k = 0; k < a.billing.paidTerms; k++) {
      const index = k * a.billing.termMonths;
      const { start, end } = periodBounds(t.anchor, index, a.billing.termMonths);
      const paidAt = past(new Date(jakartaMidnight(start).getTime() - 30 * HOUR + (((a.storeId * 7 + k * 3) % 9) + 1) * HOUR));
      const askedAt = past(new Date(Date.parse(paidAt) - 5 * HOUR));
      const madeAt = past(new Date(jakartaMidnight(start).getTime() - 3 * DAY_MS + 20 * 60_000));
      // The period to pay starts today for as long as it takes to pay it.
      if (index > 0) await unguarded(ownerDb, async (tx) => void (await setSubscription(tx, addMonthsClamped(today, -index), addMonthsClamped(today, -a.billing.termMonths), today)));
      const made = await createInvoiceAsOperator(finance, { storeId: a.storeId, termMonths: a.billing.termMonths, reason: "Tagihan langganan (data demo)" });
      if (made.kind !== "invoice") throw new Error(`seed-demo: no invoice for ${a.slug} (${made.kind})`);
      const invoiceId = made.invoice.id;
      const evidence = `TRF-${jakartaDate(new Date(paidAt)).replaceAll("-", "")}-${String(a.storeId * 100 + k).padStart(6, "0")}`;
      const { id: approvalId } = await requestMarkPaidApproval(finance, { invoiceId, storeId: a.storeId, evidence, transferDate: jakartaDate(new Date(paidAt)), reason: "Dana sudah masuk di mutasi rekening" });
      await decideApproval(admin, approvalId, "approve");
      await markApprovedInvoicePaid(finance, { invoiceId, approvalId });

      const before = { start: index ? jakartaMidnight(addMonthsClamped(t.anchor, index - a.billing.termMonths)).toISOString() : null, until: index ? jakartaMidnight(start).toISOString() : null };
      await unguarded(ownerDb, async (tx) => {
        await tx.execute(sql`
          update public.subscription_invoice set number = ${newReference(new Date(madeAt))}, period_start = ${start}::date, period_end = ${end}::date, due_at = ${jakartaMidnight(start).toISOString()}::timestamptz,
            created_at = ${madeAt}::timestamptz, paid_at = ${paidAt}::timestamptz, coverage_applied_at = ${paidAt}::timestamptz where ${own} and id = ${invoiceId}::uuid`);
        await tx.execute(sql`
          update public.subscription_event set created_at = case when kind = 'subscription_created' then ${t.openedAt.toISOString()}::timestamptz when kind = 'invoice_created' then ${madeAt}::timestamptz else ${paidAt}::timestamptz end,
            detail = case when kind = 'coverage_applied' then detail || jsonb_build_object('periodEnd', ${end}::text, 'before', ${JSON.stringify(before)}::jsonb) else detail end
          where ${own} and created_at > ${new Date(now.getTime() - 60_000).toISOString()}::timestamptz and (invoice_id = ${invoiceId}::uuid or invoice_id is null)`);
        const [asked] = await tx.select({ text: approvalRequest.payloadCanonical }).from(approvalRequest).where(eq(approvalRequest.id, approvalId));
        const payload = { ...(JSON.parse(asked!.text) as Record<string, unknown>), coverageStart: start, coverageEnd: end };
        await tx.execute(sql`
          update public.approval_request set payload_canonical = ${canonicalPayload(payload)}, payload_sha256 = ${payloadHash(payload)}, created_at = ${askedAt}::timestamptz, decided_at = ${paidAt}::timestamptz,
            executed_at = ${paidAt}::timestamptz, expires_at = ${askedAt}::timestamptz + (expires_at - created_at) where id = ${approvalId}`);
        await setSubscription(tx, t.anchor, start, end);
      });
    }
    if (a.billing.paidTerms === 0) await unguarded(ownerDb, async (tx) => void (await setSubscription(tx, t.anchor, null, null)));
    await db.execute(sql`delete from mail_outbox where id > ${mail}::bigint and to_email = ${a.ownerEmail}`); // they told about today, not about the day of the payment

    // From here on it is an ordinary store at its real point in time: the hourly cycle would write the same.
    await withStore(db, a.storeId, (tx) => syncSubscriptionState(tx, a.storeId, now));
    const next = await ensureSubscriptionInvoice(db, { storeId: a.storeId, source: "cron", actor: "system:billing", now });
    await unguarded(ownerDb, async (tx) => {
      await tx.execute(sql`update public.store_subscription set created_at = ${t.openedAt.toISOString()}::timestamptz where ${own}`);
      await tx.execute(sql`update public.subscription_event set created_at = ${t.openedAt.toISOString()}::timestamptz where ${own} and kind = 'subscription_created'`);
      await tx.execute(sql`update public.subscription_event e set created_at = s.past_due_at from public.store_subscription s where s.store_id = e.store_id and e.${own} and e.kind = 'status_changed' and e.to_status = 'past_due'`);
      if (next.kind !== "invoice") return;
      const madeAt = past(new Date(jakartaMidnight(next.invoice.periodStart).getTime() - 3 * DAY_MS + 20 * 60_000));
      await tx.execute(sql`update public.subscription_invoice set number = ${newReference(new Date(madeAt))}, created_at = ${madeAt}::timestamptz, due_at = ${jakartaMidnight(next.invoice.periodStart).toISOString()}::timestamptz where ${own} and id = ${next.invoice.id}::uuid`);
      await tx.execute(sql`update public.subscription_event set created_at = ${madeAt}::timestamptz where ${own} and invoice_id = ${next.invoice.id}::uuid`);
    });
    if (next.kind !== "invoice") continue;
    // Past due: the seller says it paid, the team still has to look. Still covered: finance found the transfer and waits for the second person.
    if (a.billing.endsInDays < 0) await claimSubscriptionTransfer(a.owner, { invoiceId: next.invoice.id, transferDate: today, senderName: a.ownerName });
    else if (a.billing.paidTerms > 0) await requestMarkPaidApproval(finance, { invoiceId: next.invoice.id, storeId: a.storeId, evidence: `TRF-${today.replaceAll("-", "")}-${String(a.storeId * 100 + 99).padStart(6, "0")}`, transferDate: today, reason: "Dana sudah masuk di mutasi rekening pagi ini" });
  }
}

type DemoCase = Parameters<typeof openCase>[1] & object;
/** A day's work for the console: cases at every step, what the team wrote about a store, and a notice that is over (a running one would stand in every seller's screen). */
export async function seedDemoConsole(finance: OperatorScope, admin: OperatorScope, accounts: DemoAccount[], affiliates: { id: number; slug: string }[]): Promise<void> {
  const idOf = (slug: string) => accounts.find((a) => a.slug === slug)?.storeId;
  const inDays = (n: number) => new Date(jakartaMidnight(jakartaDate(new Date(Date.now() + n * DAY_MS))).getTime() + 17 * HOUR);
  const store = async (op: OperatorScope, slug: string, c: DemoCase) => {
    const id = idOf(slug);
    return id ? (await openCase(op, { ...c, subjectKind: "store", subjectId: String(id) })).id : null;
  };

  const cod = await store(admin, "demo-gadget-hub", { title: "Dana COD minggu lalu belum masuk", priority: "high", dueAt: inDays(1), reason: "Seller chat: tujuh paket COD sudah diterima pembeli, uangnya belum ada di mutasi." });
  if (cod) {
    await moveCase(admin, cod, { from: "open", to: "in_progress", reason: "Dicek ke daftar pencairan kurir" });
    await addCaseNote(admin, cod, "Lima dari tujuh paket sudah ada di daftar pencairan. Dua lagi baru diterima pembeli kemarin.");
    await moveCase(admin, cod, { from: "in_progress", to: "waiting", reason: "Menunggu jadwal pencairan berikutnya" });
  }
  const label = await store(admin, "demo-dapur-bunda", { title: "Label pengiriman terpotong di printer kecil", dueAt: inDays(3), reason: "Barcode hilang sebagian kalau dicetak di kertas 80 mm." });
  if (label) await moveCase(admin, label, { from: "open", to: "in_progress", reason: "Seller diminta kirim foto hasil cetaknya" });
  const owner = await store(admin, "demo-kebun-sudut", { title: "Minta tambah masa coba seminggu", priority: "low", dueAt: inDays(1), reason: "Seller baru selesai foto produk dan mau lihat dulu pesanan minggu pertama." });
  if (owner) await assignCase(admin, owner, { expected: admin.userId, assigneeId: finance.userId, reason: "Urusan masa coba ada di keuangan" });
  const domain = await store(finance, "demo-mode-harian", { title: "Cara memasang domain sendiri", reason: "Seller punya domain di tempat lain dan bingung mengisi DNS-nya." });
  if (domain) {
    await moveCase(finance, domain, { from: "open", to: "in_progress", reason: "Dikirim langkah pengaturan DNS" });
    await moveCase(finance, domain, { from: "in_progress", to: "resolved", resolutionCode: "answered", reason: "Seller memutuskan tetap memakai alamat bawaan dulu" });
  }
  const disputed = affiliates.find((a) => a.slug === "demo-glow-skin");
  if (disputed) await openCase(admin, { kind: "support", subjectKind: "affiliate", subjectId: String(disputed.id), title: "Komisi dari Glow Skin belum diterima", priority: "high", dueAt: inDays(2), reason: "Afiliator bilang transfernya belum masuk, toko sudah mencatatnya sebagai dibayar." });

  const notes: [string, string][] = [
    ["demo-mode-harian", "Paling ramai Jumat malam. Pertanyaan soal stok lebih cepat dijawab Rudi daripada pemiliknya."],
    ["demo-gadget-hub", "Biasanya transfer langganan mepet jatuh tempo, tapi belum pernah lewat dari dua hari."],
    ["demo-kebun-sudut", "Pindahan dari jualan di grup WhatsApp. Minta dihubungi setelah jam 10 pagi."],
  ];
  for (const [slug, body] of notes) if (idOf(slug)) await addStoreNote(admin, idOf(slug)!, body);

  const notice = await createNotice(admin, { title: "Pengecekan ongkir sempat lambat", body: "Tadi pagi ongkir baru muncul setelah beberapa detik. Sekarang sudah normal, pesanan yang masuk tetap tercatat.", tone: "info", startsAt: "", endsAt: new Date(Date.now() + DAY_MS + 7 * HOUR).toISOString().slice(0, 16) });
  await endNotice(admin, notice);

  // Problems the staff reported about the console itself: a new one, one somebody works on, one that is done.
  const report = (op: OperatorScope, pathname: string, category: string, severity: string, description: string) =>
    reportConsoleIssue(op, { schemaVersion: 1, clientRequestId: randomUUID(), pathname, category, severity, description });
  await report(finance, "/admin/billing", "other", "low", "Di layar kecil, tombol unduh faktur ada di bawah sekali. Lebih enak kalau di atas daftar.");
  const slow = await report(admin, "/admin/orders", "no_response", "medium", "Cari pesanan dengan nama toko yang pendek butuh beberapa detik sebelum hasilnya muncul.");
  await transitionIssue(admin, { id: slow.id, from: "new", to: "triaged" });
  await transitionIssue(admin, { id: slow.id, from: "triaged", to: "in_progress", note: "Dicek di data yang lebih banyak" });
  const typo = await report(admin, "/admin/cases", "wrong_result", "low", "Jumlah kasus di menu masih menghitung yang sudah selesai.");
  await transitionIssue(admin, { id: typo.id, from: "new", to: "triaged" });
  await transitionIssue(admin, { id: typo.id, from: "triaged", to: "in_progress" });
  await transitionIssue(admin, { id: typo.id, from: "in_progress", to: "resolved", note: "Yang selesai tidak dihitung lagi" });
}

/** Before the demo users go: what they did in the console holds on to them. */
export async function resetDemoConsole(ownerDb: Db, demoUsers: ReturnType<typeof sql>): Promise<void> {
  await ownerDb.transaction(async (tx) => {
    await tx.execute(sql`alter table public.support_case disable trigger support_case_guard`);
    await tx.execute(sql`alter table public.support_case_note disable trigger support_case_note_append_only`);
    await tx.execute(sql`delete from public.support_case_note where case_id in (select id from public.support_case where opened_by_user_id in (${demoUsers})) or author_user_id in (${demoUsers})`);
    await tx.execute(sql`delete from public.support_case where opened_by_user_id in (${demoUsers})`);
    await tx.execute(sql`update public.support_case set assignee_user_id = null where assignee_user_id in (${demoUsers})`);
    await tx.execute(sql`alter table public.support_case_note enable trigger support_case_note_append_only`);
    await tx.execute(sql`alter table public.support_case enable trigger support_case_guard`);
    await tx.execute(sql`delete from public.approval_request where requested_by in (${demoUsers}) or decided_by in (${demoUsers})`);
    const reports = sql`select id from public.issue_report where reporter_id in (${demoUsers})`;
    for (const t of ["issue_report_event", "issue_notification"]) {
      await tx.execute(sql`alter table public.${sql.identifier(t)} disable trigger user`);
      await tx.execute(sql`delete from public.${sql.identifier(t)} where report_id in (${reports})`);
      await tx.execute(sql`alter table public.${sql.identifier(t)} enable trigger user`);
    }
    await tx.execute(sql`delete from public.issue_report where reporter_id in (${demoUsers})`);
    await tx.execute(sql`delete from public.platform_notice where created_by in (${demoUsers})`);
  });
}
