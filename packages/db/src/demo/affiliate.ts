import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { createCode, createLink, listOwnCodes, registerAffiliate } from "../affiliate/accounts.ts";
import { captureReferralClick } from "../affiliate/click.ts";
import "../affiliate/jobs.ts"; // registers the catalogue projection an opened programme queues
import { applyToStore, reviewMembership } from "../affiliate/membership.ts";
import { recordAffiliatePayment, respondToAffiliatePayment } from "../affiliate/payments.ts";
import { affiliate } from "../affiliate/schema-affiliate.ts";
import { saveAffiliatePolicy } from "../affiliate/seller.ts";
import { acceptAffiliateProgrammeTerms, currentAffiliateTerms } from "../affiliate/terms.ts";
import type { Db } from "../client.ts";
import type { SellerScope } from "../platform/scoped.ts";
import { account, user } from "../schema.ts";

// One fictional affiliate for the local demo, so the affiliate portal and the seller's affiliate pages have something to show: an active membership with
// commissions in every step of the way, and an application still waiting at a second store. Everything goes through the real services; only the dates are moved.

export const DEMO_AFFILIATE = { email: "afiliasi@demo.bukalaris.local", name: "Nadia Pratama", phone: "0812-0000-0901", code: "NADIA10" };
/** Store slug → what the affiliate is there. */
export const DEMO_PROGRAMMES: Record<string, { rateBps: number; member: boolean }> = {
  "demo-mode-harian": { rateBps: 1_000, member: true },
  "demo-glow-skin": { rateBps: 800, member: false },
};
const DAY = 86_400_000;

/** The affiliate account outlives a reset: its code and history are records no role deletes, so a rebuilt demo finds it again. */
export async function demoAffiliate(db: Db, appDb: Db, passwordHash: string): Promise<number> {
  const [known] = await db.select({ id: affiliate.id }).from(affiliate).innerJoin(user, eq(user.id, affiliate.userId)).where(eq(user.email, DEMO_AFFILIATE.email));
  let id = known?.id;
  if (!id) {
    const userId = randomUUID();
    await db.insert(user).values({ id: userId, email: DEMO_AFFILIATE.email, name: DEMO_AFFILIATE.name, emailVerified: true });
    await db.insert(account).values({ id: randomUUID(), accountId: userId, providerId: "credential", userId, password: passwordHash });
    id = await registerAffiliate(db, { userId, displayName: DEMO_AFFILIATE.name, phone: DEMO_AFFILIATE.phone });
  }
  if ((await listOwnCodes(appDb, id)).length === 0) await createCode(appDb, id, { code: DEMO_AFFILIATE.code });
  await db.execute(sql`delete from rate_limit where key = ${`aff-apply:${id}`}`);
  return id;
}

/** The affiliate's named links in a store, and how many visitors of each never bought. */
const DEMO_LINKS = [{ label: "Bio Instagram", visitors: 24 }, { label: "Video haul TikTok", visitors: 13 }];

/** Open the store's programme and bring the affiliate in. Returns the tokens of its links (the second leads to `productId`); null: it earns nothing here. */
export async function joinDemoProgramme(appDb: Db, owner: SellerScope, affiliateId: number, slug: string, productId: number): Promise<string[] | null> {
  const programme = DEMO_PROGRAMMES[slug];
  if (!programme) return null;
  await acceptAffiliateProgrammeTerms(owner, { version: (await currentAffiliateTerms(appDb, "programme")).version, agreed: true });
  await saveAffiliatePolicy(owner, { participation: "open", defaultRateBps: programme.rateBps });
  const { membershipId } = await applyToStore(appDb, affiliateId, {
    storeId: owner.storeId,
    noticeVersion: (await currentAffiliateTerms(appDb, "notice")).version,
    note: "Konten outfit harian dan rekomendasi belanja",
    channels: ["Instagram"],
  });
  if (!programme.member) return null;
  await reviewMembership(owner, { membershipId, to: "active" });
  const tokens: string[] = [];
  for (const [i, l] of DEMO_LINKS.entries()) {
    const { token } = await createLink(appDb, affiliateId, { storeId: owner.storeId, label: l.label, productId: i === 0 ? null : productId });
    for (let n = 0; n < l.visitors; n++) await demoClick(appDb, token);
    tokens.push(token);
  }
  return tokens;
}

/** One visit through a link, as the click route records it. */
export async function demoClick(appDb: Db, token: string): Promise<string> {
  return (await captureReferralClick(appDb, { token, decision: "capture" }))!.clickId!;
}

/**
 * Commissions happened when their orders did, and the clicks a little before them (the other visits spread over the last weeks). The row guards refuse any other date, so the table's owner (never a login role of the app) lifts them inside one
 * transaction, for demo stores only; then the payments follow through the seller's own service: the oldest confirmed, the next one still unanswered.
 */
export async function settleDemoCommissions(ownerDb: Db, appDb: Db, owner: SellerScope, affiliateId: number, now = new Date()): Promise<void> {
  await ownerDb.transaction(async (tx) => {
    await tx.execute(sql`alter table public.affiliate_commission disable trigger affiliate_commission_guard`);
    await tx.execute(sql`
      update public.affiliate_commission c set created_at = o.created_at, delivered_at = d.at, payable_at = d.at + make_interval(days => c.hold_days),
        status = case when c.status = 'pending' and d.at + make_interval(days => c.hold_days) <= now() then 'payable' else c.status end,
        voided_at = case when c.voided_at is null then null else o.updated_at end
      from public."order" o join public.store s on s.id = o.store_id and s.slug like 'demo-%'
        left join lateral (select max(h.created_at) as at from public.order_status_history h where h.order_id = o.id and o.status = 'completed') d on true
      where o.id = c.order_id and c.store_id = ${owner.storeId} and c.affiliate_id = ${affiliateId}`);
    await tx.execute(sql`alter table public.affiliate_commission enable trigger affiliate_commission_guard`);
    await tx.execute(sql`alter table public.affiliate_click disable trigger affiliate_click_guard`);
    await tx.execute(sql`
      update public.affiliate_click c set captured_at = v.at, expires_at = v.at + (c.expires_at - c.captured_at)
      from (select k.id, coalesce(o.created_at - interval '2 hours', now() - (row_number() over (order by k.id) % 28) * interval '1 day') as at
              from public.affiliate_click k join public.store s on s.id = k.store_id and s.slug like 'demo-%'
                left join public.affiliate_attribution a on a.click_id = k.id left join public."order" o on o.id = a.order_id
             where k.store_id = ${owner.storeId} and k.affiliate_id = ${affiliateId}) v
      where c.id = v.id`);
    await tx.execute(sql`alter table public.affiliate_click enable trigger affiliate_click_guard`);
  });
  const due = (await ownerDb.execute(sql`
    select id::int as id, commission_idr::int as idr, payable_at as at from public.affiliate_commission
    where store_id = ${owner.storeId} and affiliate_id = ${affiliateId} and status = 'payable' order by payable_at`)) as unknown as { id: number; idr: number; at: string | Date }[];
  const age = (c: (typeof due)[number]) => (now.getTime() - new Date(c.at).getTime()) / DAY;
  const pay = async (list: typeof due, daysAgo: number, reference: string) => {
    if (list.length === 0) return;
    const { paymentId } = await recordAffiliatePayment(owner, {
      affiliateId,
      commissionIds: list.map((c) => c.id),
      amountIdr: list.reduce((n, c) => n + c.idr, 0),
      method: "bank_transfer",
      payerBankCode: "BCA",
      payerAccountName: "Toko Demo",
      payeeBankCode: "BCA",
      payeeAccountNumber: "0000000901",
      bankReference: reference,
      transferredAt: new Date(now.getTime() - daysAgo * DAY),
    });
    return paymentId;
  };
  const first = await pay(due.filter((c) => age(c) >= 30), 28, "DEMO-KOMISI-1");
  if (first) await respondToAffiliatePayment(appDb, affiliateId, { paymentId: first, outcome: "confirmed" });
  await pay(due.filter((c) => age(c) >= 10 && age(c) < 30), 2, "DEMO-KOMISI-2");
}
