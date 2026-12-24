// T-191 (D-107): a notice from the platform to every seller, shown in Seller Admin while it runs. Re-exported by schema.ts.
import { sql } from "drizzle-orm";
import { bigint, check, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const NOTICE_TONES = ["info", "warning"] as const;
export type NoticeTone = (typeof NOTICE_TONES)[number];

/** Plain text only, the same for every store, so it never carries store or buyer data. The words of a published notice do not change; it can be ended. */
export const platformNotice = pgTable(
  "platform_notice",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    tone: text("tone", { enum: NOTICE_TONES }).notNull().default("info"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    endedBy: text("ended_by"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("platform_notice_running_idx").on(t.endsAt),
    check("platform_notice_text_chk", sql`char_length(btrim(${t.title})) between 3 and 80 and char_length(btrim(${t.body})) between 3 and 500`),
    check("platform_notice_tone_chk", sql`${t.tone} in ('info', 'warning')`),
    check("platform_notice_period_chk", sql`${t.endsAt} > ${t.startsAt}`),
    check("platform_notice_ended_chk", sql`(${t.endedAt} is null) = (${t.endedBy} is null)`),
  ],
);
