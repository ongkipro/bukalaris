"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { DomainError, transitionOrder } from "@bukalaris/db";
import { run } from "../orders/run";

const STEPS = ["confirm", "process"] as const;
export type HomeStep = (typeof STEPS)[number];
/** The next step of an order that needs nothing else, taken on the home page. `query` is the period of the page; only its own keys come back, at the flow. */
export async function homeOrderAction(orderId: number, step: HomeStep, query: string, f: FormData) {
  const asked = new URLSearchParams(typeof query === "string" ? query : "");
  const kept = new URLSearchParams(["period", "from", "to"].flatMap((k) => { const v = asked.get(k); return v ? [[k, v]] : []; }));
  const back = kept.size ? `/seller?${kept}` : "/seller";
  await requirePortalCsrf(f, back);
  const scope = await sellerScope();
  await run(back, () => `${back}${kept.size ? "&" : "?"}saved=${step}-${orderId}#flow-heading`, async () => {
    if (!STEPS.includes(step)) throw new DomainError("invalid_input", "Tindakan tidak dikenal.");
    await transitionOrder(scope, orderId, step);
  });
}
