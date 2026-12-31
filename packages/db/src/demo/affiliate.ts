import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { createLink, registerAffiliate } from "../affiliate/accounts.ts";
import { captureReferralClick } from "../affiliate/click.ts";
import "../affiliate/jobs.ts"; // registers the catalogue projection an opened programme queues
import { applyToStore, reviewMembership } from "../affiliate/membership.ts";
import { recordAffiliateCorrection, recordAffiliatePayment, respondToAffiliatePayment, setOwnBankDetails } from "../affiliate/payments.ts";
import { affiliate } from "../affiliate/schema-affiliate.ts";
import { saveAffiliatePolicy } from "../affiliate/seller.ts";
import { acceptAffiliateProgrammeTerms, currentAffiliateTerms } from "../affiliate/terms.ts";
import type { Db } from "../client.ts";
import { recordSessionMfa } from "../ops/capabilities-approvals.ts";
import type { SellerScope } from "../platform/scoped.ts";
import { account, session, user } from "../schema.ts";
import { DEMO_EMAIL_DOMAIN } from "./data.ts";

// Four fictional affiliates for the local demo, so the affiliate portal and the seller's affiliate pages have something to show: commissions in every step of the way, payments
// that were confirmed, that nobody answered yet and that are disputed, a store that never paid, and applications that wait or were turned down. Everything goes through the real
// services; only the dates are moved.

export const DEMO_AFFILIATES = {
  nadia: { email: `afiliasi@${DEMO_EMAIL_DOMAIN}`, name: "Nadia Pratama", phone: "0812-0000-0901", channels: ["Instagram"] },
  raka: { email: `afiliasi-raka@${DEMO_EMAIL_DOMAIN}`, name: "Raka Pradipta", phone: "0812-0000-0902", channels: ["TikTok", "YouTube"] },
  sinta: { email: `afiliasi-sinta@${DEMO_EMAIL_DOMAIN}`, name: "Sinta Maharani", phone: "0812-0000-0903", channels: ["Facebook", "WhatsApp"] },
  bayu: { email: `afiliasi-bayu@${DEMO_EMAIL_DOMAIN}`, name: "Bayu Anggara", phone: "0812-0000-0904", channels: ["Blog"] },
} as const;
type Who = keyof typeof DEMO_AFFILIATES;
type Member = {
  who: Who;
  note: string;
  /** Named links and how many visitors of each never bought; `product`: it leads to the flagship product. */
  links: { label: string; visitors: number; product?: boolean }[];
  /** `settled`: the older payment confirmed, the next one unanswered. `disputed`: its payment never arrived, says the affiliate. `never`: the store owes everything. */
  pays: "settled" | "disputed" | "never";
};
type Programme = { rateBps: number; members: Member[]; waiting?: { who: Who; note: string }[]; rejected?: { who: Who; note: string; reason: string }[] };
/** Store slug → its affiliate programme. A store that is not here has none. */
export const DEMO_PROGRAMMES: Record<string, Programme> = {
  "demo-mode-harian": {
    rateBps: 1_000,
    members: [
      { who: "nadia", note: "Saya bikin konten outfit kerja, tiga kali seminggu.", pays: "settled", links: [{ label: "Bio Instagram", visitors: 24 }, { label: "Video haul TikTok", visitors: 13, product: true }] },
      { who: "sinta", note: "Punya grup WhatsApp ibu-ibu kompleks, 180 orang.", pays: "settled", links: [{ label: "Grup WhatsApp", visitors: 17 }] },
    ],
    waiting: [{ who: "bayu", note: "Mau ulas jaket denimnya di blog saya." }],
  },
  "demo-glow-skin": {
    rateBps: 800,
    members: [{ who: "raka", note: "Channel saya isinya review skincare di bawah seratus ribu.", pays: "disputed", links: [{ label: "Deskripsi YouTube", visitors: 31 }, { label: "Video cuci muka", visitors: 9, product: true }] }],
    waiting: [{ who: "nadia", note: "Beberapa follower tanya skincare yang saya pakai." }],
  },
  "demo-gadget-hub": {
    rateBps: 500,
    members: [{ who: "sinta", note: "Sering ditanya soal charger dan kabel di grup.", pays: "never", links: [{ label: "Grup jual beli Facebook", visitors: 21 }, { label: "Kabel 60 W", visitors: 12, product: true }] }],
    rejected: [{ who: "bayu", note: "Blog saya bahas gadget.", reason: "Blognya terakhir diisi dua tahun lalu. Silakan daftar lagi kalau sudah aktif." }],
  },
  "demo-omah-serambi": { rateBps: 1_200, members: [], waiting: [{ who: "raka", note: "Mau masukkan keranjangnya ke video tur kamar kos." }] },
};
const DAY = 86_400_000;
const peopleOf = (slug: string): Who[] => {
  const p = DEMO_PROGRAMMES[slug];
  return p ? [...p.members, ...(p.waiting ?? []), ...(p.rejected ?? [])].map((x) => x.who) : [];
};
/** The affiliates that have something to do with these stores. */
export const demoAffiliatesOf = (slugs: string[]): Who[] => (Object.keys(DEMO_AFFILIATES) as Who[]).filter((w) => slugs.some((s) => peopleOf(s).includes(w)));
export type DemoAffiliateIds = Partial<Record<Who, number>>;

const payeeAccount = (who: Who) => `0000000${DEMO_AFFILIATES[who].phone.slice(-3)}`;

/** The affiliate accounts outlive a reset: their history are records no role deletes, so a rebuilt demo finds them again. */
export async function demoAffiliates(db: Db, appDb: Db, slugs: string[], passwordHash: string): Promise<DemoAffiliateIds> {
  const ids: DemoAffiliateIds = {};
  const known = await db.select({ id: affiliate.id, email: user.email }).from(affiliate).innerJoin(user, eq(user.id, affiliate.userId)).where(inArray(user.email, Object.values(DEMO_AFFILIATES).map((a) => a.email)));
  for (const who of demoAffiliatesOf(slugs)) {
    const a = DEMO_AFFILIATES[who];
    let id = known.find((k) => k.email === a.email)?.id;
    if (!id) {
      const userId = randomUUID();
      await db.insert(user).values({ id: userId, email: a.email, name: a.name, emailVerified: true });
      await db.insert(account).values({ id: randomUUID(), accountId: userId, providerId: "credential", userId, password: passwordHash });
      id = await registerAffiliate(db, { userId, displayName: a.name, phone: a.phone });
      // The account the payments go to. It asks for a second factor, so a short session has one, as the seed does for the store owners. Bayu earns nothing and has none.
      if (who !== "bayu") {
        const sessionId = randomUUID();
        await db.insert(session).values({ id: sessionId, userId, token: randomUUID(), expiresAt: new Date(Date.now() + 600_000) });
        await recordSessionMfa(db, { sessionId, userId, method: "totp" });
        await setOwnBankDetails(appDb, id, { sessionId, bankCode: "BCA", accountNumber: payeeAccount(who), holderName: a.name });
        await db.delete(session).where(eq(session.id, sessionId));
      }
    }
    await db.execute(sql`delete from rate_limit where key = ${`aff-apply:${id}`}`);
    ids[who] = id;
  }
  return ids;
}

/** Open the store's programme and bring the affiliates in. Returns the tokens of the members' links (one to a product leads to `productId`); empty: nobody earns here. */
export async function joinDemoProgramme(appDb: Db, owner: SellerScope, ids: DemoAffiliateIds, slug: string, productId: number): Promise<string[]> {
  const programme = DEMO_PROGRAMMES[slug];
  if (!programme) return [];
  await acceptAffiliateProgrammeTerms(owner, { version: (await currentAffiliateTerms(appDb, "programme")).version, agreed: true });
  await saveAffiliatePolicy(owner, { participation: "open", defaultRateBps: programme.rateBps });
  const noticeVersion = (await currentAffiliateTerms(appDb, "notice")).version;
  const apply = async (who: Who, note: string) => (await applyToStore(appDb, ids[who]!, { storeId: owner.storeId, noticeVersion, note, channels: [...DEMO_AFFILIATES[who].channels] })).membershipId;
  for (const w of programme.waiting ?? []) await apply(w.who, w.note);
  for (const r of programme.rejected ?? []) await reviewMembership(owner, { membershipId: await apply(r.who, r.note), to: "rejected", reason: r.reason });
  const tokens: string[] = [];
  for (const m of programme.members) {
    await reviewMembership(owner, { membershipId: await apply(m.who, m.note), to: "active" });
    for (const l of m.links) {
      const { token } = await createLink(appDb, ids[m.who]!, { storeId: owner.storeId, label: l.label, productId: l.product ? productId : null });
      for (let n = 0; n < l.visitors; n++) await demoClick(appDb, token);
      tokens.push(token);
    }
  }
  return tokens;
}

/** One visit through a link, as the click route records it. */
export async function demoClick(appDb: Db, token: string): Promise<string> {
  return (await captureReferralClick(appDb, { token, decision: "capture" }))!.clickId!;
}

/**
 * Commissions happened when their orders did, and the clicks a little before them (the other visits spread over the last weeks). The row guards refuse any other date, so the table's owner (never a login role of the app) lifts them inside one
 * transaction, for demo stores only; then the payments follow through the seller's own service, as each member's `pays` says.
 */
export async function settleDemoCommissions(ownerDb: Db, appDb: Db, owner: SellerScope, ids: DemoAffiliateIds, slug: string, payer: { bankCode: string; holderName: string }, now = new Date()): Promise<void> {
  if (!DEMO_PROGRAMMES[slug]) return;
  const { members } = DEMO_PROGRAMMES[slug];
  await ownerDb.transaction(async (tx) => {
    await tx.execute(sql`alter table public.affiliate_commission disable trigger affiliate_commission_guard`);
    await tx.execute(sql`
      update public.affiliate_commission c set created_at = o.created_at, delivered_at = d.at, payable_at = d.at + make_interval(days => c.hold_days),
        status = case when c.status = 'pending' and d.at + make_interval(days => c.hold_days) <= now() then 'payable' else c.status end,
        voided_at = case when c.voided_at is null then null else o.updated_at end
      from public."order" o join public.store s on s.id = o.store_id and s.slug like 'demo-%'
        left join lateral (select max(h.created_at) as at from public.order_status_history h where h.order_id = o.id and o.status = 'completed') d on true
      where o.id = c.order_id and c.store_id = ${owner.storeId}`);
    await tx.execute(sql`alter table public.affiliate_commission enable trigger affiliate_commission_guard`);
    await tx.execute(sql`alter table public.affiliate_click disable trigger affiliate_click_guard`);
    await tx.execute(sql`
      update public.affiliate_click c set captured_at = v.at, expires_at = v.at + (c.expires_at - c.captured_at)
      from (select k.id, coalesce(o.created_at - interval '2 hours', now() - (row_number() over (order by k.id) % 28) * interval '1 day') as at
              from public.affiliate_click k join public.store s on s.id = k.store_id and s.slug like 'demo-%'
                left join public.affiliate_attribution a on a.click_id = k.id left join public."order" o on o.id = a.order_id
             where k.store_id = ${owner.storeId}) v
      where c.id = v.id`);
    await tx.execute(sql`alter table public.affiliate_click enable trigger affiliate_click_guard`);
    // They applied before their first visitor came; the waiting ones applied yesterday.
    await tx.execute(sql`alter table public.affiliate_membership disable trigger affiliate_membership_guard`);
    await tx.execute(sql`
      update public.affiliate_membership m set created_at = v.at, updated_at = v.at, reviewed_at = case when m.reviewed_at is null then null else v.at + interval '9 hours' end
      from (select x.id, case x.status when 'pending' then now() - interval '26 hours' when 'rejected' then now() - interval '19 days'
                    else (select min(k.captured_at) from public.affiliate_click k where k.store_id = x.store_id and k.affiliate_id = x.affiliate_id) - interval '2 days' end as at
              from public.affiliate_membership x join public.store s on s.id = x.store_id and s.slug like 'demo-%' where x.store_id = ${owner.storeId}) v
      where m.id = v.id`);
    await tx.execute(sql`alter table public.affiliate_membership enable trigger affiliate_membership_guard`);
  });
  for (const m of members) {
    if (m.pays === "never") continue;
    const affiliateId = ids[m.who]!;
    const due = (await ownerDb.execute(sql`
      select id::int as id, commission_idr::int as idr, payable_at as at from public.affiliate_commission
      where store_id = ${owner.storeId} and affiliate_id = ${affiliateId} and status = 'payable' order by payable_at`)) as unknown as { id: number; idr: number; at: string | Date }[];
    const age = (c: (typeof due)[number]) => (now.getTime() - new Date(c.at).getTime()) / DAY;
    const pay = async (list: typeof due, daysAgo: number, correctionIdr = 0) => {
      if (list.length === 0) return;
      const at = new Date(now.getTime() - daysAgo * DAY);
      const { paymentId } = await recordAffiliatePayment(owner, {
        affiliateId,
        commissionIds: list.map((c) => c.id),
        amountIdr: list.reduce((n, c) => n + c.idr, correctionIdr),
        method: "bank_transfer",
        payerBankCode: payer.bankCode,
        payerAccountName: payer.holderName,
        payeeBankCode: "BCA",
        payeeAccountNumber: payeeAccount(m.who),
        bankReference: `FT${at.toISOString().slice(2, 10).replaceAll("-", "")}${String(owner.storeId * 1000 + affiliateId).padStart(6, "0")}`,
        transferredAt: at,
      });
      return paymentId;
    };
    if (m.pays === "settled") {
      const first = await pay(due.filter((c) => age(c) >= 30), 28);
      if (first) await respondToAffiliatePayment(appDb, affiliateId, { paymentId: first, outcome: "confirmed" });
      await pay(due.filter((c) => age(c) >= 10 && age(c) < 30), 2);
      continue;
    }
    const old = due.filter((c) => age(c) >= 14);
    if (old.length === 0) continue;
    await recordAffiliateCorrection(owner, { affiliateId, amountIdr: 15_000, reason: "Bonus video cuci muka, sesuai chat" });
    const paymentId = await pay(old, 4, 15_000);
    if (paymentId) await respondToAffiliatePayment(appDb, affiliateId, { paymentId, outcome: "disputed", reason: "Belum ada dana masuk di rekening saya sampai hari ini." });
  }
}
