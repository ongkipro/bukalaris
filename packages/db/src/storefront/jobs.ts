import { registerPlatformHandler } from "../ops/jobs/jobs.ts";
import { registerSchedule } from "../ops/jobs/scheduler.ts";
import { INTEGRATION_TOKEN_RESEAL, resealIntegrationTokens } from "./signals.ts";

// JOB-40 (T-133, SEC-22, D-63): each hour, every Meta and TikTok server token moves to the first key of the integration ring. Worker-only,
// like `shipping/jobs.ts`: a module that needs the services alone never adds schedules.
registerPlatformHandler(INTEGRATION_TOKEN_RESEAL, async ({ db }) => { await resealIntegrationTokens(db); }, { replaySafe: true });
registerSchedule({ kind: INTEGRATION_TOKEN_RESEAL, period: "hour", catchUp: 0 });
