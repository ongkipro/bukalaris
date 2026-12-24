import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../client.ts";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { withStore } from "../platform/tenant.ts";
import { auditLog } from "../schema.ts";
import { sealTaxValue, taxIdentityFingerprint, type TaxIdentityBinding } from "../tax/seal.ts";

// T-202: who the store's faktur pajak is made out to. The owner of the store gives it (`billing.pay`, which stays usable while billing is read-only); only the last four
// digits come back. The app role reaches the rows through two functions bound to app_store_id() (migration 0057), so no other store and no affiliate sees them.

export type StoreTaxData = { id: number; payeeClass: "individual" | "entity"; idKind: "npwp" | "nik"; idLast4: string; submittedAt: Date };
type Row = { r_id: string; r_version: number; r_status: string; r_payee_class: StoreTaxData["payeeClass"]; r_id_kind: StoreTaxData["idKind"]; r_id_last4: string; r_submitted_at: string | Date; r_request_key: string };
const latest = async (tx: Executor) => ((await tx.execute(sql`select * from public.store_tax_identity()`)) as unknown as Row[])[0];
const view = (r: Row): StoreTaxData => ({ id: Number(r.r_id), payeeClass: r.r_payee_class, idKind: r.r_id_kind, idLast4: r.r_id_last4, submittedAt: new Date(r.r_submitted_at) });

export async function storeTaxData(scope: SellerScope): Promise<StoreTaxData | null> {
  requireCap(scope, "billing.pay");
  const row = await withStore(scope.exec, scope.storeId, latest);
  return row && ["submitted", "approved"].includes(row.r_status) ? view(row) : null;
}

const line = (min: number, max: number, what: string) => z.string().transform((s) => s.replace(/[\s\p{Cc}]+/gu, " ").trim()).pipe(z.string().min(min, `${what} belum lengkap.`).max(max, `${what} terlalu panjang.`));
const input = z
  .strictObject({
    requestKey: z.uuid(),
    payeeClass: z.enum(["individual", "entity"], "Pilih perorangan atau badan usaha."),
    idKind: z.enum(["npwp", "nik"], "Pilih NPWP atau NIK."),
    identifier: z.string().transform((s) => s.replace(/[\s.-]/g, "")).pipe(z.string().regex(/^\d{16}$/, "Nomornya harus 16 digit. NPWP lama 15 digit belum bisa dipakai.")),
    registeredName: line(3, 150, "Nama terdaftar"),
    registeredAddress: line(10, 300, "Alamat terdaftar"),
  })
  .refine((i) => i.payeeClass === "individual" || i.idKind === "npwp", "Badan usaha memakai NPWP, bukan NIK.");

/** A new version replaces the one in force; what a recorded faktur points at stays as it was. The same form sent twice is one version. */
export async function submitStoreTaxData(scope: SellerScope, raw: unknown): Promise<StoreTaxData> {
  requireCap(scope, "billing.pay");
  const parsed = input.safeParse(raw);
  if (!parsed.success) throw new DomainError("invalid", parsed.error.issues[0]!.message);
  const i = parsed.data;
  return withStore(scope.exec, scope.storeId, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`tax_identity:store:${scope.storeId}`}, 0))`); // the lock the function takes: the next version number stays the next one
    const current = await latest(tx);
    if (current?.r_request_key === i.requestKey) return view(current);
    const version = (current?.r_version ?? 0) + 1;
    const seal = (field: TaxIdentityBinding["field"], value: string) => sealTaxValue(value, { subjectKind: "store", subjectId: scope.storeId, version, idKind: i.idKind, field });
    const id = seal("identifier", i.identifier);
    const print = taxIdentityFingerprint(i.idKind, i.identifier);
    const done = tx.execute(sql`select public.store_tax_identity_submit(${version}, ${i.payeeClass}, ${i.idKind}, ${id.envelope}, ${id.keyId}, ${i.identifier.slice(-4)}, ${print.fingerprint}, ${print.keyId}, ${seal("registered_name", i.registeredName).envelope}, ${seal("registered_address", i.registeredAddress).envelope}, ${i.requestKey}, ${scope.userId})`);
    // The driver's wrapper prints every parameter, the sealed values and the fingerprint among them, so only the database's own error goes on.
    await done.catch((err: { cause?: { constraint_name?: string } }) => {
      if (err.cause?.constraint_name === "tax_identity_store_request") throw new DomainError("conflict", "Form ini sudah pernah dikirim, dan datanya sudah diganti setelah itu. Muat ulang halaman, lalu isi lagi.");
      throw err.cause ?? err;
    });
    await tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "billing.pay", action: "billing.tax_data.submit", subjectKind: "store", subjectId: String(scope.storeId), accessLevel: "write", outcome: "allowed" });
    return view((await latest(tx))!);
  });
}
