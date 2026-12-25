import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { SellerScope } from "../src/index.ts";
import { membership } from "../src/schema.ts";
import { makeStore, makeUser, platform, seller } from "./helpers.ts";

// N-15: the answers of /seller/help, which the console search (Ctrl/Cmd K) lists too.
const APP = fileURLToPath(new URL("../../../apps/web/src/app/", import.meta.url));
const topics = `${APP}(seller)/seller/help/topics.tsx`; // a variable keeps the web app out of this package's type check
const { helpTopics } = (await import(topics)) as { helpTopics: (scope: SellerScope) => { answers: { id: string; href: string }[] }[] };
/** Every page address, without its route groups. */
const PAGES = new Map(
  readdirSync(APP, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith("page.tsx"))
    .map((f) => [`/${f.split("/").slice(0, -1).filter((part) => !part.startsWith("(")).join("/")}`, APP + f]),
);
const OWNER_ONLY = ["tanya-kunci-mengantar", "tanya-webhook", "tanya-paket-asing", "tanya-pixel"];
const BOTH = ["tanya-hp-hilang", "tanya-booking-gagal", "tanya-booking-belum-pasti", "tanya-gagal-antar", "tanya-retur", "tanya-landing"];

describe("the answers of Bantuan", () => {
  it("cover the first month, leave out what staff cannot open, and end at a page that exists", async () => {
    const s = await makeStore("toko-a");
    const staffId = await makeUser("staf");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    const answers = helpTopics(s.owner).flatMap((t) => t.answers);
    const ids = answers.map((a) => a.id);
    const forStaff = helpTopics(await seller(staffId, s.storeId)).flatMap((t) => t.answers.map((a) => a.id));

    expect(new Set(ids).size).toBe(ids.length); // the id is the address the search opens
    expect(ids).toEqual(expect.arrayContaining([...OWNER_ONLY, ...BOTH]));
    expect(forStaff).toEqual(expect.arrayContaining(BOTH));
    expect(forStaff.filter((id) => OWNER_ONLY.includes(id))).toEqual([]);
    for (const { href, id } of answers) expect(PAGES.has(href.split(/[?#]/)[0]!), `${id}: ${href}`).toBe(true);
    // The two answers that open a part of the Mengantar page.
    const account = readFileSync(PAGES.get("/seller/shipping/account")!, "utf8");
    for (const part of ["webhook", "sync"]) expect(account).toContain(`id="${part}"`);
  });
});
