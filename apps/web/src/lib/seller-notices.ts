import "server-only";
import { runningNotices, type SellerScope } from "@bukalaris/db";
import { cookies } from "next/headers";
import { cache } from "react";
import { NOTICE_AWAY, noticesAway } from "./notice-away";

/** The running platform notices this browser has not put away (T-191). One read per request; when it fails the page stands without them. */
export const sellerNotices = cache(async (scope: SellerScope) => {
  const away = noticesAway((await cookies()).get(NOTICE_AWAY)?.value);
  try {
    return (await runningNotices(scope)).filter((n) => !away.includes(n.id));
  } catch (err) {
    console.error("platform notices not read", err);
    return [];
  }
});
