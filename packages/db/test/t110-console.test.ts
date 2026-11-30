import { describe, expect, it } from "vitest";
import { AFFILIATE_ARREARS_DAYS_DEFAULT } from "../src/affiliate/settings.ts";
import { affiliateFreezeState, freezeAffiliateProgramme, setAffiliateArrearsDays, unfreezeAffiliateProgramme } from "../src/ops/affiliate-arrears.ts";
import { makeOperator, makeStore } from "./helpers.ts";
import { errCode } from "./t52-fixtures.ts";

// T-110 Owner console (SA-55): the read side of the freeze panel. The queue, its boundary and the freeze rules are proven in t109-affiliate-payments.test.ts.
describe("affiliateFreezeState (SA-55)", () => {
  it("needs affiliate.arrears.read; lists the configured days and only OPEN freezes with their reason, oldest first", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    const op = await makeOperator(["affiliate.arrears.read", "affiliate.programme.freeze", "affiliate.policy.manage"]);
    expect(await errCode(affiliateFreezeState(await makeOperator(["affiliate.programme.freeze", "tenants.read"])))).toBe("forbidden");
    expect(await affiliateFreezeState(op)).toEqual({ arrearsDays: AFFILIATE_ARREARS_DAYS_DEFAULT, frozen: [] });

    await freezeAffiliateProgramme(op, { storeId: a.storeId, reason: "Tunggakan komisi toko A" });
    await freezeAffiliateProgramme(op, { storeId: b.storeId, reason: "Tunggakan komisi toko B" });
    await unfreezeAffiliateProgramme(op, { storeId: a.storeId, reason: "Sudah dibayar seller" });
    await setAffiliateArrearsDays(op, { days: 30, reason: "Uji panel konsol" });
    const state = await affiliateFreezeState(op);
    expect(state.arrearsDays).toBe(30);
    expect(state.frozen.map((f) => [f.storeId, f.storeSlug, f.reason])).toEqual([[b.storeId, "toko-b", "Tunggakan komisi toko B"]]);
    expect(state.frozen[0]!.frozenAt).toBeInstanceOf(Date);
    await setAffiliateArrearsDays(op, { days: AFFILIATE_ARREARS_DAYS_DEFAULT, reason: "Kembali ke bawaan" });
  });
});
