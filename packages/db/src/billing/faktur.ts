import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../client.ts";
import { notifyOwners } from "../ops/jobs/notify.ts";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { withPersonalDataAccess } from "../ops/console-access.ts";
import { issueCsvCell } from "../ops/console-issues.ts";
import { consoleMutation } from "../ops/console.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { withStore } from "../platform/tenant.ts";
import { auditLog } from "../schema.ts";
import { taxIdentity } from "../tax/schema-tax.ts";
import { unsealTaxValue, type TaxIdentityBinding } from "../tax/seal.ts";
import { invoiceBreakdown } from "./breakdown.ts";
import { fakturRecordedMail } from "./dunning.ts";
import { INVOICE_EXPORT_MAX_DAYS } from "./export.ts";
import { DAY_MS, jakartaDate, monthOf } from "./period.ts";
import { subscriptionFaktur, subscriptionInvoice } from "./schema-billing.ts";

// T-202: the register of the faktur the team makes by hand in Coretax, one per paid subscription invoice that carries it. Reads need `billing.read`; recording, closing and
// the list to type from need `tax.manage`. Everything is counted from the day the money arrived (the transfer date an operator recorded, else the day the invoice was settled).

export type FakturRecord = typeof subscriptionFaktur.$inferSelect;
export const FAKTUR_VIEWS = ["todo", "due", "done", "all"] as const;
export type FakturView = (typeof FAKTUR_VIEWS)[number];
export type FakturRow = {
  invoiceId: string; number: string; storeId: number; storeName: string; termMonths: number; periodStart: string; periodEnd: string;
  dppIdr: number; ppnIdr: number; totalIdr: number; ppnRateBps: number | null; createdOn: string; paidOn: string; dueOn: string;
  /** `none`: never recorded. After `cancelled` or `replaced` the invoice needs a new record. */
  state: "none" | FakturRecord["status"];
  late: boolean; fakturNumber: string | null; fakturDate: string | null;
  /** The store's data in force, as a number to compare; null when it gave none. */
  identityId: number | null;
};
const PER_PAGE = 25;
const ONE_MINUTE = 60_000;
const MAX_ROWS = 1000; // lazy: a refusal, not a cut file

/** The WIB day the money of invoice `i` arrived: the transfer date an operator recorded, else the day the invoice was settled. The register and the Owner home count a month by it. */
export const paidOnSql = sql`coalesce((select (e.detail->>'transferDate')::date from public.subscription_event e where e.invoice_id = i.id and e.kind = 'invoice_marked_paid' order by e.id desc limit 1), (i.paid_at at time zone 'Asia/Jakarta')::date)`;

/** Every invoice that needs a faktur, with its last record. `dueOn` is the 20th of the month after the money arrived (PER-11/PJ/2025 Pasal 44, our reading). */
const register = sql`(
  select x.*, (x.paid_on is not null and x.state <> 'issued' and x.today > x.due_on) as late from (
    select i.id, i.number, i.store_id, s.name as store_name, i.term_months, i.period_start::text as period_start, i.period_end::text as period_end, i.dpp_idr, i.ppn_idr, i.total_idr, i.ppn_rate_bps,
      (i.created_at at time zone 'Asia/Jakarta')::date as created_on, p.paid_on, (date_trunc('month', p.paid_on) + interval '1 month 19 days')::date as due_on, (now() at time zone 'Asia/Jakarta')::date as today,
      coalesce(f.status, 'none') as state, f.faktur_number, f.faktur_date, t.id as identity_id
    from public.subscription_invoice i
    join public.store s on s.id = i.store_id
    cross join lateral (select ${paidOnSql} as paid_on) p
    left join lateral (select * from public.subscription_faktur f where f.invoice_id = i.id order by f.id desc limit 1) f on true
    left join lateral (select t.id from public.tax_identity t where t.store_id = i.store_id and t.status in ('submitted', 'approved') order by t.version desc limit 1) t on true
    where i.kind = 'subscription' and i.status = 'paid' and i.ppn_idr > 0
  ) x) r`;
type Raw = { id: string; number: string; store_id: string; store_name: string; term_months: number; period_start: string; period_end: string; dpp_idr: string; ppn_idr: string; total_idr: string; ppn_rate_bps: number | null; created: string; paid: string; due: string; state: FakturRow["state"]; late: boolean; faktur_number: string | null; faktur_day: string | null; identity_id: string | null };
async function rows(exec: Executor, tail: SQL): Promise<FakturRow[]> {
  const found = (await exec.execute(sql`select r.*, r.created_on::text as created, r.paid_on::text as paid, r.due_on::text as due, r.faktur_date::text as faktur_day from ${register} ${tail}`)) as unknown as Raw[];
  return found.map((r) => ({
    invoiceId: r.id, number: r.number, storeId: Number(r.store_id), storeName: r.store_name, termMonths: r.term_months, periodStart: r.period_start, periodEnd: r.period_end,
    dppIdr: Number(r.dpp_idr), ppnIdr: Number(r.ppn_idr), totalIdr: Number(r.total_idr), ppnRateBps: r.ppn_rate_bps, createdOn: r.created, paidOn: r.paid, dueOn: r.due,
    state: r.state, late: r.late, fakturNumber: r.faktur_number, fakturDate: r.faktur_day, identityId: r.identity_id === null ? null : Number(r.identity_id),
  }));
}
/** T-204: late, or due within a week. */
const DUE_SOON = sql`r.state <> 'issued' and r.due_on <= r.today + 7`;
const inView = { todo: sql`r.state <> 'issued'`, due: DUE_SOON, done: sql`r.state = 'issued'`, all: sql`true` } as const;

/** `month` (`YYYY-MM`, by the day the money arrived) narrows `done` and `all`, their counts and the sum; the other two views are work to do, whatever its month. */
export async function fakturRegister(op: OperatorScope, o: { view: FakturView; page: number; month?: unknown }) {
  await requirePlatformCap(op, "billing.read");
  const month = o.view === "done" || o.view === "all" ? monthOf(o.month) : null;
  const inMonth = month ? sql`r.paid_on >= ${`${month}-01`}::date and r.paid_on < ${`${month}-01`}::date + interval '1 month'` : sql`true`;
  const shown = sql`${inView[o.view]} and ${inMonth}`;
  const [c] = (await op.exec.execute(sql`select count(*) filter (where ${inView.todo})::int as todo, count(*) filter (where ${inView.due})::int as due, count(*) filter (where ${inView.done} and ${inMonth})::int as done, count(*) filter (where ${inMonth})::int as all,
    count(*)::int as ever, count(*) filter (where r.late)::int as late, (min(r.paid_on) filter (where ${inView.todo}))::text as oldest, coalesce(json_agg(distinct to_char(r.paid_on, 'YYYY-MM')), '[]') as months,
    coalesce(sum(r.dpp_idr) filter (where ${shown}), 0)::text as price, coalesce(sum(r.ppn_idr) filter (where ${shown}), 0)::text as ppn, coalesce(sum(r.total_idr) filter (where ${shown}), 0)::text as total from ${register}`)) as unknown as (Record<FakturView, number> & { ever: number; late: number; oldest: string | null; months: string[]; price: string; ppn: string; total: string })[];
  const { ever, late, oldest, months, price, ppn, total, ...counts } = c!;
  const pages = Math.max(1, Math.ceil(counts[o.view] / PER_PAGE));
  const page = Math.min(Math.max(1, o.page), pages);
  return {
    // Late first, then what is due soonest; a recorded one has nothing due, so newest money first.
    rows: await rows(op.exec, sql`where ${shown} order by r.late desc, (r.state = 'issued'), case when r.state <> 'issued' then r.due_on end, r.paid_on desc, r.number limit ${PER_PAGE} offset ${(page - 1) * PER_PAGE}`),
    counts, late, /** The day the oldest money without a faktur arrived. */ oldest, page, pages, total: counts[o.view],
    /** Invoices of any state and month. */ ever, /** The month in force; null: all of them. */ month, /** Every month in which money arrived, newest first. */ months: months.sort().reverse(),
    /** Of the whole filter, not of the page. */ sum: { priceIdr: Number(price), ppnIdr: Number(ppn), totalIdr: Number(total) },
  };
}

const uuid = z.uuid();
/** One invoice of the register with everything ever recorded for it, newest first; null when the invoice needs no faktur. */
export async function fakturOf(op: OperatorScope, invoiceId: unknown): Promise<{ row: FakturRow; history: FakturRecord[] } | null> {
  await requirePlatformCap(op, "billing.read");
  if (!uuid.safeParse(invoiceId).success) return null;
  const [row] = await rows(op.exec, sql`where r.id = ${invoiceId}::uuid`);
  return row ? { row, history: await op.exec.select().from(subscriptionFaktur).where(eq(subscriptionFaktur.invoiceId, row.invoiceId)).orderBy(desc(subscriptionFaktur.id)) } : null;
}

const parse = <T>(schema: z.ZodType<T>, raw: unknown): T => {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new DomainError("invalid", parsed.error.issues[0]!.message);
  return parsed.data;
};
const note = z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500, "Alasan terlalu panjang.");
const recordInput = z.strictObject({
  invoiceId: uuid,
  fakturNumber: z.string().transform((s) => s.replace(/[\s.-]/g, "")).pipe(z.string().regex(/^\d{17}$/, "Nomor faktur harus 17 digit.")),
  fakturDate: z.iso.date("Tanggal faktur tidak valid."),
  /** What the form showed: the store may have sent other data since. */
  identityId: z.number().int().positive().nullable(),
});
const conflict = (err: unknown) => {
  const e = err as { code?: string; constraint_name?: string; cause?: { code?: string; constraint_name?: string } };
  return (e.cause?.code ?? e.code) === "23505" ? (e.cause?.constraint_name ?? e.constraint_name ?? "") : null;
};

/** The number and date Coretax gave. One record stands per invoice and a number is used once, both by a unique index; sending the form twice records once. */
export async function recordFaktur(op: OperatorScope, raw: unknown): Promise<void> {
  const i = parse(recordInput, raw);
  try {
    await consoleMutation(op, { capability: "tax.manage", action: "billing.faktur.record", targetKind: "invoice", targetId: i.invoiceId, reason: "Nomor dan tanggal dari Coretax", reasonCode: "faktur_recorded" }, async (tx) => {
      await tx.select({ id: subscriptionInvoice.id }).from(subscriptionInvoice).where(eq(subscriptionInvoice.id, i.invoiceId)).for("update");
      const [row] = await rows(tx, sql`where r.id = ${i.invoiceId}::uuid`);
      if (!row) throw new DomainError("not_found", "Tagihan lunas dengan PPN tidak ditemukan.");
      if (row.state === "issued") throw new DomainError("faktur_exists", `Faktur ${row.fakturNumber} sudah dicatat untuk tagihan ini.`);
      if (row.identityId !== i.identityId) throw new DomainError("identity_changed", "Data pajak toko ini baru saja berubah. Muat ulang, lalu cocokkan fakturnya.");
      if (i.fakturDate > jakartaDate(new Date())) throw new DomainError("invalid", "Tanggal faktur tidak boleh di masa depan.");
      const earliest = row.paidOn < row.createdOn ? row.paidOn : row.createdOn;
      if (i.fakturDate < earliest) throw new DomainError("invalid", "Tanggal faktur mendahului tagihan dan uangnya.");
      await tx.insert(subscriptionFaktur).values({ storeId: row.storeId, invoiceId: i.invoiceId, fakturNumber: i.fakturNumber, fakturDate: i.fakturDate, taxIdentityId: row.identityId, recordedBy: op.userId });
      const mail = fakturRecordedMail({ storeName: row.storeName, invoice: { id: i.invoiceId, number: row.number }, fakturNumber: i.fakturNumber, fakturDate: i.fakturDate });
      await notifyOwners(tx, row.storeId, mail.subject, mail.text);
    });
  } catch (err) {
    const on = conflict(err);
    if (on === null) throw err;
    throw new DomainError("faktur_exists", on === "subscription_faktur_issued_uq" ? "Faktur untuk tagihan ini sudah dicatat." : "Nomor faktur ini sudah dipakai di catatan lain.");
  }
}

const closeInput = z.strictObject({ fakturId: z.number().int().positive(), outcome: z.enum(["cancelled", "replaced"], "Pilih dibatalkan atau diganti."), reason: note });
/** Cancelled or replaced in Coretax. The record stays with its number; the invoice is back on the list until the next faktur is recorded. */
export async function closeFaktur(op: OperatorScope, raw: unknown): Promise<void> {
  const i = parse(closeInput, raw);
  await consoleMutation(op, { capability: "tax.manage", action: i.outcome === "cancelled" ? "billing.faktur.cancel" : "billing.faktur.replace", targetKind: "subscription_faktur", targetId: String(i.fakturId), reason: i.reason, reasonCode: `faktur_${i.outcome}` }, async (tx) => {
    const done = await tx.update(subscriptionFaktur).set({ status: i.outcome, endedBy: op.userId, endedAt: new Date(), endReason: i.reason }).where(and(eq(subscriptionFaktur.id, i.fakturId), eq(subscriptionFaktur.status, "issued"))).returning({ id: subscriptionFaktur.id });
    if (done.length === 0) throw new DomainError("not_found", "Faktur yang masih berlaku tidak ditemukan. Mungkin sudah dibatalkan atau diganti.");
  });
}

/** For the seller: the faktur in force of one of its own invoices. */
export async function sellerFaktur(exec: Executor, storeId: number, invoiceId: string): Promise<{ fakturNumber: string; fakturDate: string } | null> {
  const f = subscriptionFaktur;
  return withStore(exec, storeId, async (tx) => (await tx.select({ fakturNumber: f.fakturNumber, fakturDate: f.fakturDate }).from(f).where(and(eq(f.storeId, storeId), eq(f.invoiceId, invoiceId), eq(f.status, "issued"))))[0] ?? null);
}

// ── The list to type from ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const FAKTUR_EXPORT_COLUMNS = [
  "nomor_tagihan", "tanggal_bayar", "batas_unggah", "kode_transaksi", "toko", "jenis_pembeli", "jenis_identitas", "nomor_identitas", "nama_terdaftar", "alamat_terdaftar",
  "jasa", "harga", "dpp_nilai_lain", "tarif_persen", "ppn", "total", "catatan",
] as const;
/** For a buyer that is not a collector, with DPP nilai lain (PER-11/PJ/2025 Lampiran D, read from a copy that is not official). */
const TRANSACTION_CODE = "04";
/** A spreadsheet turns a long number into 3,17E+15 and drops a leading zero. The apostrophe the neutraliser already uses keeps digits as text; it is not part of the number. */
const digits = (v: string) => (v ? `'${v}` : "");
const exportInput = z
  .strictObject({ from: z.iso.date("Tanggal awal tidak valid."), to: z.iso.date("Tanggal akhir tidak valid."), reason: note })
  .refine((r) => r.from <= r.to, "Tanggal akhir harus sama dengan atau setelah tanggal awal.")
  .refine((r) => (Date.parse(r.to) - Date.parse(r.from)) / DAY_MS < INVOICE_EXPORT_MAX_DAYS, `Rentang maksimum ${INVOICE_EXPORT_MAX_DAYS} hari.`);

/** Invoices paid from `from` to `to` that still need a faktur, with the full buyer data. PRIV-9: `tax.manage`, a purpose, a reason, an access event and an audit row, all before a value leaves. */
export async function exportFakturCsv(op: OperatorScope, raw: unknown): Promise<{ csv: string; rows: number; from: string; to: string }> {
  const { from, to, reason } = parse(exportInput, raw);
  const target = `${from}..${to}`;
  // There is no support case behind a filing: the payment range it is for stands in its place. The file leaves at once, so the access lasts a minute.
  const evidence = { capability: "tax.manage", targetKind: "subscription_faktur", targetId: target, fieldClass: "tax_identity", purposeCode: "tax_filing_export", caseId: `faktur:${target}`, reason, accessLevel: "export", expiresAt: new Date(Date.now() + ONE_MINUTE) } as const;
  return withPersonalDataAccess(op, evidence, async (tx) => {
    const found = await rows(tx, sql`where ${inView.todo} and r.paid_on between ${from}::date and ${to}::date order by r.paid_on, r.number limit ${MAX_ROWS + 1}`);
    if (found.length > MAX_ROWS) throw new DomainError("export_too_large", `Persempit rentang tanggal: maksimum ${MAX_ROWS} tagihan per unduhan.`);
    const people = new Map((await tx.select().from(taxIdentity).where(and(eq(taxIdentity.subjectKind, "store"), inArray(taxIdentity.id, found.flatMap((r) => r.identityId ?? []))))).map((t) => [t.id, t]));
    const lines = found.map((r) => {
      const t = r.identityId === null ? undefined : people.get(r.identityId);
      const open = (field: TaxIdentityBinding["field"], envelope: string | null) => (t && envelope ? unsealTaxValue(envelope, t.idKeyVersion!, { subjectKind: "store", subjectId: r.storeId, version: t.version, idKind: t.idKind, field }) : "");
      const b = invoiceBreakdown(r);
      const percent = b.rateBps === null ? "" : b.rateBps / 100;
      return [
        r.number, r.paidOn, r.dueOn, b.legal ? digits(TRANSACTION_CODE) : "", r.storeName, t ? (t.payeeClass === "entity" ? "badan usaha" : "perorangan") : "", t ? t.idKind.toUpperCase() : "",
        t ? digits(open("identifier", t.idSealed)) : "", t ? open("registered_name", t.registeredNameSealed) : "", t ? open("registered_address", t.registeredAddressSealed) : "",
        `Langganan Bukalaris ${r.termMonths} bulan, ${r.periodStart} sampai sebelum ${r.periodEnd}`, b.priceIdr, b.legal ? b.baseIdr : "", percent, b.ppnIdr, b.totalIdr,
        [
          r.state === "replaced" && `Faktur ${r.fakturNumber} diganti: catat nomor penggantinya, jangan buat lagi`,
          r.state === "cancelled" && `Faktur ${r.fakturNumber} dibatalkan`,
          !t && "Penjual belum mengisi data pajak",
        ].filter(Boolean).join("; "),
      ].map(issueCsvCell).join(",");
    });
    await tx.insert(auditLog).values({ actorUserId: op.userId, actorCapability: "tax.manage", action: "billing.faktur.export", subjectKind: "subscription_faktur", purposeCode: evidence.purposeCode, accessLevel: "export", outcome: "allowed", reason: JSON.stringify({ from, to, rows: found.length }) });
    return { csv: "\uFEFF" + [FAKTUR_EXPORT_COLUMNS.map(issueCsvCell).join(","), ...lines].join("\r\n") + "\r\n", rows: found.length, from, to };
  });
}
