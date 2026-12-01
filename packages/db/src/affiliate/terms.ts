import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../client.ts";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { withStore } from "../platform/tenant.ts";
import { auditLog } from "../schema.ts";
import { affiliateTermsAcceptance, affiliateTermsVersion, TERMS_KINDS } from "./schema-affiliate.ts";

// T-109 (ADR-0015 decision 8, D-39): the seller accepts the programme terms when enabling the programme; the affiliate accepts the notice when applying
// (the version is recorded on the application by `affiliate_apply`). The T-116 pattern: versioned, append-only texts; the store's acceptance is an
// append-only row of the CURRENT version by an owner (database guard). Both texts are seeded as drafts by migration 0029 until owner-approved copy replaces them.

export type AffiliateTermsKind = (typeof TERMS_KINDS)[number];
export type AffiliateTermsView = { kind: AffiliateTermsKind; version: number; title: string; body: string; isDraft: boolean };

/** The current (latest) version of the programme terms or of the affiliate notice. */
export async function currentAffiliateTerms(exec: Executor, kind: AffiliateTermsKind): Promise<AffiliateTermsView> {
  const t = affiliateTermsVersion;
  const [v] = await exec.select().from(t).where(eq(t.kind, kind)).orderBy(desc(t.version)).limit(1);
  if (!v) throw new DomainError("terms_unavailable", "Syarat program afiliasi belum tersedia.");
  return { kind, version: v.version, title: v.title, body: v.body, isDraft: v.draft };
}

/** Inside the store's transaction: has this store accepted the current programme terms? */
export async function programmeTermsAccepted(tx: Executor, storeId: number): Promise<boolean> {
  const current = await currentAffiliateTerms(tx, "programme");
  const a = affiliateTermsAcceptance;
  const [row] = await tx.select({ id: a.id }).from(a).where(and(eq(a.storeId, storeId), eq(a.kind, "programme"), eq(a.version, current.version))).limit(1);
  return row !== undefined;
}

export type SellerAffiliateTermsStatus = {
  current: AffiliateTermsView;
  acceptedCurrent: boolean;
  acceptedVersion: number | null;
  acceptedAt: Date | null;
};

/** Store-scoped view of the programme terms and whether this store has accepted the current version (SC-30, T-110). */
export async function sellerAffiliateTermsStatus(scope: SellerScope): Promise<SellerAffiliateTermsStatus> {
  requireCap(scope, "affiliate.read");
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const current = await currentAffiliateTerms(tx, "programme");
    const a = affiliateTermsAcceptance;
    const [latest] = await tx
      .select({ version: a.version, acceptedAt: a.acceptedAt })
      .from(a)
      .where(and(eq(a.storeId, scope.storeId), eq(a.kind, "programme")))
      .orderBy(desc(a.version))
      .limit(1);
    return {
      current,
      acceptedCurrent: latest?.version === current.version,
      acceptedVersion: latest?.version ?? null,
      acceptedAt: latest?.acceptedAt ?? null,
    };
  });
}

const acceptInput = z.strictObject({ version: z.coerce.number().int().positive(), agreed: z.literal(true, { error: "Centang pernyataan persetujuan terlebih dahulu." }) });

/** The owner accepts the current programme-terms version (idempotent, append-only, audited). Needed before the programme is switched on. */
export async function acceptAffiliateProgrammeTerms(scope: SellerScope, raw: unknown): Promise<{ version: number; created: boolean }> {
  requireCap(scope, "affiliate.offers.manage");
  const input = acceptInput.parse(raw);
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const current = await currentAffiliateTerms(tx, "programme");
    if (input.version !== current.version) throw new DomainError("terms_version_stale", `Syarat program afiliasi sudah diperbarui ke versi ${current.version}. Muat ulang halaman untuk membaca versi terbaru.`);
    const [inserted] = await tx.insert(affiliateTermsAcceptance).values({ storeId: scope.storeId, version: current.version, acceptedBy: scope.userId }).onConflictDoNothing().returning({ id: affiliateTermsAcceptance.id });
    if (inserted) {
      await tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "affiliate.offers.manage", action: "affiliate.terms.accept", subjectKind: "store", subjectId: String(scope.storeId), accessLevel: "write", outcome: "allowed", reason: `version=${current.version}; draft=${current.isDraft}` });
    }
    return { version: current.version, created: Boolean(inserted) };
  });
}
