import { and, asc, eq, exists, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { dbMailer } from "../../platform/accounts.ts";
import { surfaceOriginsFromEnv } from "../../platform/host.ts";
import { membership, platformNotice, store, user } from "../../schema.ts";
import { NOTICE_MAIL } from "../notices.ts";
import { enqueuePlatform, markDispatched, registerPlatformHandler } from "./jobs.ts";
import { alertable } from "./late-orders.ts";
import { registerReconciler } from "./manage.ts";

// T-207: a platform notice by e-mail, once to each person who owns an active store, however many stores that is. `createNotice` queues the first job for the
// moment the notice starts. Each job mails the next owners in the order of their id and queues the job that goes on behind the last of them; the mails, the count, the
// next job and the mark that this job went out are one transaction, so a crash either leaves nothing or leaves everything, and no owner is mailed twice.
// Whom it reaches is decided at that moment: a suspended store is left out like it is for every platform mail (its owner cannot open Seller Admin, where the
// notice stands), and so are a demo store and a suspended person.

/** Small and a minute apart: mails go out in the order they were queued, so a notice to every owner must not hold up a sign-in or order mail. */
export const NOTICE_MAIL_BATCH = 100;
const PAUSE_MS = 60_000;

const payload = z.strictObject({ noticeId: z.number().int().positive(), after: z.string() });

registerPlatformHandler(NOTICE_MAIL, async ({ db }, j) => {
  const { noticeId, after } = payload.parse(j.payload);
  await db.transaction(async (tx) => {
    // Locked: ending the notice waits for this batch, and the next batch sees that it ended.
    const [n] = await tx
      .select({ title: platformNotice.title, body: platformNotice.body, started: sql<boolean>`${platformNotice.startsAt} <= now()`, over: sql<boolean>`${platformNotice.endedAt} is not null or ${platformNotice.endsAt} <= now()` })
      .from(platformNotice)
      .where(and(eq(platformNotice.id, noticeId), platformNotice.byMail, isNull(platformNotice.mailedAt)))
      .for("update");
    if (!n || n.over) return;
    if (!n.started) throw new Error("notice has not started"); // tried again later
    const owned = tx.select({ one: sql`1` }).from(membership).innerJoin(store, eq(store.id, membership.storeId)).where(and(eq(membership.userId, user.id), eq(membership.role, "owner"), alertable));
    const owners = await tx.select({ id: user.id, email: user.email }).from(user).where(and(gt(user.id, after), isNull(user.suspendedAt), exists(owned))).orderBy(asc(user.id)).limit(NOTICE_MAIL_BATCH);
    // An address no mailer takes is passed over, or it would stop everyone behind it.
    const to = owners.map((o) => o.email.toLowerCase()).filter((e) => z.email().safeParse(e).success);
    const more = owners.length === NOTICE_MAIL_BATCH;
    await markDispatched(tx, j);
    const mailer = dbMailer(tx);
    const text = `${n.body}\n\nBuka Seller Admin: ${surfaceOriginsFromEnv(process.env).appOrigin}/seller`;
    for (const email of to) await mailer.send({ to: email, subject: `[Bukalaris] ${n.title}`, text });
    await tx.update(platformNotice).set({ mailsQueued: sql`${platformNotice.mailsQueued} + ${to.length}`, ...(!more && { mailedAt: sql`now()` }) }).where(eq(platformNotice.id, noticeId));
    if (more) {
      const last = owners.at(-1)!.id;
      await enqueuePlatform(tx, { kind: NOTICE_MAIL, key: `notice:${noticeId}:${last}`, payload: { noticeId, after: last }, runAt: new Date(Date.now() + PAUSE_MS) });
    }
  });
});
/** `unknown` means the transaction with the mails committed and only the end of the job was lost. */
registerReconciler(NOTICE_MAIL, async () => "done");
