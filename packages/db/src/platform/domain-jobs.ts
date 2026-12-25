import { registerHandler, registerPlatformHandler } from "../ops/jobs/jobs.ts";
import { registerSchedule } from "../ops/jobs/scheduler.ts";
import { customDomainMode, domainProvider } from "./domain-provider.ts";
import { DOMAIN_SWEEP, DOMAIN_SYNC, sweepDomains, syncDomain } from "./domains.ts";

// JOB-41 and JOB-42 (T-15). Worker-only, like `shipping/jobs.ts`: the web process never talks to the provider and never holds its token.
const provider = () => {
  const p = domainProvider();
  if (!p) throw new Error("seller domains are off");
  return p;
};
registerHandler(DOMAIN_SYNC, async ({ db }, j) => {
  const { domainId, refresh } = j.payload as { domainId: number; refresh?: boolean };
  await syncDomain(db, provider(), domainId, { refresh: refresh === true });
}, { replaySafe: true });
registerPlatformHandler(DOMAIN_SWEEP, async ({ db }) => { await sweepDomains(db, provider()); }, { replaySafe: true });
registerSchedule({ kind: DOMAIN_SWEEP, period: "minute", catchUp: 0, enabled: () => customDomainMode() !== "off" });
