import { beforeEach, describe, expect, it } from "vitest";
import { affiliateSettings } from "../src/affiliate/seller.ts";
import { freezeAffiliateProgramme, unfreezeAffiliateProgramme } from "../src/ops/affiliate-arrears.ts";
import { membership } from "../src/schema.ts";
import { makeOperator, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { billingTestSetup } from "./t50-fixtures.ts";
import { acceptTerms, resetFixtures } from "./t52-fixtures.ts";

// T-110 (SC-30): the seller's programme screen reads whether the CURRENT programme terms are accepted and whether the Owner console froze the programme
// from `affiliateSettings`, under the store policy, for both roles; another store's acceptance or freeze is invisible.
billingTestSetup();
beforeEach(resetFixtures);

describe("T-110 seller programme settings", () => {
  it("reports the terms acceptance and an open freeze of THIS store only, to owner and staff alike", async () => {
    const s = await makeStore("toko-a");
    const other = await makeStore("toko-b");
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    const staff = await seller(staffId, s.storeId);

    expect(await affiliateSettings(s.owner)).toMatchObject({ termsAccepted: false, frozenSince: null });
    await acceptTerms(other);
    const op = await makeOperator(["affiliate.programme.freeze"]);
    await freezeAffiliateProgramme(op, { storeId: other.storeId, reason: "Uji toko lain" });
    expect(await affiliateSettings(s.owner)).toMatchObject({ termsAccepted: false, frozenSince: null }); // another store's records do not leak in

    await acceptTerms(s);
    await freezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Tunggakan komisi" });
    for (const scope of [s.owner, staff]) {
      const v = await affiliateSettings(scope);
      expect(v.termsAccepted).toBe(true);
      expect(v.frozenSince).toBeInstanceOf(Date);
    }
    await unfreezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Sudah dibayar" });
    expect((await affiliateSettings(s.owner)).frozenSince).toBeNull();
  });
});
