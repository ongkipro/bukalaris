import { desc, sql } from "drizzle-orm";
import { z } from "zod";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { consoleMutation } from "../ops/console.ts";
import type { Executor } from "../client.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { taxEntityProfile } from "./schema-tax.ts";
import { sealTaxValue, taxWriteError, unsealTaxValue } from "./seal.ts";

// T-202: the operator company as the seller side of the faktur pajak. Kept as versions with status `draft`: the team reads the newest while typing in Coretax, and its name and
// address stand on the printed invoice (`invoiceIssuer`). An empty field is unknown and shown as such, never filled in by us.

export type CompanyTaxProfile = { legalName: string | null; /** False: none given. The last four digits; null when the key that sealed it is gone. */ npwp: false | { last4: string | null }; pkpSince: string | null; registeredAddress: string | null };
const binding = (version: number) => ({ subjectKind: "platform" as const, subjectId: 1, version, idKind: "npwp", field: "identifier" as const });
type Profile = typeof taxEntityProfile.$inferSelect;
const open = (row: Profile) => unsealTaxValue(row.npwpSealed!, row.npwpKeyVersion!, binding(row.version));
const last4 = (row: Profile) => { try { return open(row).slice(-4); } catch { return null; } };

export async function companyTaxProfile(op: OperatorScope): Promise<CompanyTaxProfile> {
  await requirePlatformCap(op, "billing.read");
  const [row] = await op.exec.select().from(taxEntityProfile).orderBy(desc(taxEntityProfile.version)).limit(1);
  return { legalName: row?.legalName ?? null, npwp: row?.npwpSealed ? { last4: last4(row) } : false, pkpSince: row?.pkpSince ?? null, registeredAddress: row?.registeredAddress ?? null };
}

/** The name and address of the company for the seller's printed invoice; null where none was given. The app role reads nothing else of the profile. */
export async function invoiceIssuer(exec: Executor): Promise<{ legalName: string | null; registeredAddress: string | null }> {
  const [row] = (await exec.execute(sql`select legal_name, registered_address from public.invoice_issuer()`)) as unknown as { legal_name: string | null; registered_address: string | null }[];
  return { legalName: row?.legal_name || null, registeredAddress: row?.registered_address || null };
}

const optional = (max: number) => z.string().trim().max(max).transform((s) => s || null);
const input = z.strictObject({
  legalName: optional(150),
  npwp: z.string().transform((s) => s.replace(/[\s.-]/g, "")).refine((s) => s === "" || /^\d{16}$/.test(s), "NPWP harus 16 digit."),
  pkpSince: z.union([z.literal("").transform(() => null), z.iso.date("Tanggal PKP tidak valid.")]),
  registeredAddress: optional(300),
  reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500),
});
/** An empty NPWP keeps the one that is stored, as the page never shows it whole. */
export async function setCompanyTaxProfile(op: OperatorScope, raw: unknown): Promise<void> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) throw new DomainError("invalid", parsed.error.issues[0]!.message);
  const { reason, npwp, ...fields } = parsed.data;
  await consoleMutation(op, { capability: "tax.manage", action: "tax.company.set", targetKind: "tax_entity_profile", targetId: (version: number) => String(version), reason, reasonCode: "company_tax_data" }, async (tx) => {
    const [last] = await tx.select().from(taxEntityProfile).orderBy(desc(taxEntityProfile.version)).limit(1);
    const version = (last?.version ?? 0) + 1; // two saves at once: the unique version refuses the second
    if (!npwp && last?.npwpSealed && last4(last) === null) throw new DomainError("invalid", "NPWP yang tersimpan tidak bisa dibaca lagi. Isi NPWP lengkapnya, lalu simpan.");
    const value = npwp || (last?.npwpSealed ? open(last) : null);
    const sealed = value ? sealTaxValue(value, binding(version)) : null;
    await tx.insert(taxEntityProfile).values({ version, effectiveFrom: new Date(), ...fields, pkpStatus: fields.pkpSince ? "pkp" : "unknown", npwpSealed: sealed?.envelope ?? null, npwpKeyVersion: sealed?.keyId ?? null })
      .catch((err: { cause?: { code?: string } }) => {
        if (err.cause?.code === "23505") throw new DomainError("conflict", "Data perusahaan baru saja diubah orang lain. Muat ulang, lalu simpan lagi.");
        throw taxWriteError("company tax data not stored", err);
      });
    return version;
  });
}
