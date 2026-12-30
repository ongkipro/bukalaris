import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// TASKS T-50 / D-17 (explicitly requested repository-scan test): no VAT/PPN rate, base or percentage in the billing context: the rate is always the
// effective-dated `vat_output` policy value of T-65. Every numeric literal other than 0, 1, 2 in `packages/db/src/billing` must be listed here
// with its reason (a unit, a bound or a protocol size, never a tax parameter), and a line that names tax, VAT or PPN carries none at all except the
// four digits of a year. A new literal fails this test until a reviewer decides what it is.
const dir = fileURLToPath(new URL("../src/billing/", import.meta.url));
const ALLOWED: Record<string, Record<string, string>> = {
  "access.ts": {},
  "attempts.ts": { "12": "random bytes of a reff_id (96 bits)", "29": "digits of the provider reff_id (limit 30)", "5": "attempt allocation tries", "0800000000": "the placeholder phone the T-49 profile already uses" },
  // T-202: the written form of the stored rate (PMK 131/2024 Pasal 3). It takes a stored amount apart; no amount is computed for a bill from it.
  "breakdown.ts": { "1100": "the stored rate, in basis points, this written form stands for", "11": "11/12 of the price", "12": "11/12 of the price, and 12 of 100 of that", "100": "percent, and the rupiah step a price is refused under" },
  "callback.ts": {},
  "console-invoices.ts": { "25": "invoices per list page" },
  "console.ts": { "5": "minimum reason length", "500": "reason length cap", "50": "overview page size", "25": "subscription list page size", "200": "page size cap and evidence length cap", "1200": "period index bound (100 years)", "8": "minimum request key length", "64": "request key length cap", "9_.": "request key character class (regex)", "100_000_000": "price upper bound of the form" },
  "cycle.ts": { "200": "error text cap", "180": "error text cap of a scheduled price that could not start (T-206)", "10": "ISO date length (slice of an instant)" },
  "dunning.ts": {},
  "export.ts": { "366": "days per download (one leap year)", "100": "basis points per percent, to write the rate of the breakdown", "2000": "earliest accepted date (year)", "01": "January 1 in the earliest date and the default range", "1_000": "row ceiling of one download", "2099": "latest accepted date (year)", "2099.": "the same year ending the refusal message", "12": "December in the latest date", "31": "day of the latest date", "19": "ISO date-time length without the zone", "07": "the +07:00 WIB suffix", "00": "the +07:00 WIB suffix", "4": "year digits" },
  "faktur.ts": { "01": "the first day of the month of the register", "7": "days ahead a faktur counts as urgent", "19": "the 20th is 19 days after the first of the month", "25": "rows per page", "1000": "row ceiling of one download", "5": "minimum reason length", "500": "reason length cap", "17": "digits of a faktur number", "23505": "SQLSTATE of a unique violation", "04": "transaction code, a label", "60_000": "one minute of access, in ms", "100": "basis points per percent" },
  "invoices.ts": { "36": "base-36 clock in the reference", "9": "reference clock width", "3": "reference entropy width", "5": "reference tries", "100": "default list size", "200": "list size cap", "8": "uuid segment length in the id check", "4": "uuid segment length in the id check", "12": "uuid last segment length in the id check" },
  "jobs.ts": { "3": "reasons named in the failure text of the billing cycle", "10": "stores named in the failure text of the billing cycle" },
  "period.ts": { "20": "century of a month in an address (regex)", "9": "regex digit class of a month", "7": "Asia/Jakarta is UTC+7 (no DST)", "3_600_000": "ms per hour", "86_400_000": "ms per day", "10": "ISO date length", "00": "midnight in a date literal", "4": "year digits", "3": "ISO date part width", "12": "months per year" },
  "plan.ts": {},
  "price-schedule.ts": {},
  "schema-billing.ts": { "17": "digits of a faktur number", "9007199254740991": "Number.MAX_SAFE_INTEGER bound of integer IDR", "60": "bound of trial and grace days (TRIAL_DAYS_MAX)", "9_": "reference character class (regex)", "31": "regex width", "9": "reference width", "3": "reference width", "10000": "bps scale bound of a rate snapshot column", "30": "provider reff_id digit limit", "64": "sha256 hex width", "40": "event kind length cap", "6": "a term in months", "12": "a term in months", "4000": "last period index (the overlap constraint has room for 4096)", "5": "minimum reason and account number length", "500": "reason length cap", "120": "holder name length cap", "100": "sender name length cap" },
  "reminder.ts": {},
  "tax-data.ts": { "16": "digits of an NPWP or NIK", "15": "the old NPWP length, in the refusal text", "4": "last digits shown", "3": "minimum name length", "150": "name length cap", "10": "minimum address length", "300": "address length cap" },
  "transfer-account.ts": { "5": "minimum reason and account number length", "500": "reason length cap", "60": "bank name length cap", "30": "account number length cap", "120": "holder name length cap" },
  "transfer-claim.ts": { "90": "oldest transfer date, in days", "10": "claims per store and hour", "3600": "seconds per hour", "100": "sender name length cap", "60": "seconds per minute", "60_000": "one minute of access, in ms", "5": "minimum reason length", "500": "reason length cap" },
  "transfer-correction.ts": { "5": "minimum reason length", "500": "reason length cap" },
  "vip.ts": { "5": "minimum reason length", "500": "reason length cap", "2100": "first year a dated VIP cannot reach", "01": "January 1 of that year" },
  "settings.ts": { "14": "full days of notice before a dearer price starts (T-206, syarat-ketentuan section 12)", "3": "days of the named invoice lead; a term in months", "6": "a term in months", "12": "a term in months", "30": "days one trial extension may add", "86_400_000": "ms per day", "300_000": "named replace margin", "50": "named callback cap", "500": "named cycle batch size", "60": "bound of trial and grace days" },
  "state.ts": {},
  "vat.ts": { "4": "year digits of an ISO date" },
};
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const literals = (text: string) => [...stripComments(text).matchAll(/(?<![\w$])(0[xX][0-9a-fA-F_]+n?|\d[\d_]*(?:\.\d*)?(?:[eE][+-]?\d+)?n?|\.\d+(?:[eE][+-]?\d+)?)(?![\w])/g)].map((m) => m[1]!).filter((l) => !["0", "1", "2", "0n", "1n", "2n"].includes(l));
const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
const taxLine = /vat|ppn|pajak|\btax/i;
const offending = (text: string) => stripComments(text).split("\n").filter((l) => taxLine.test(l) && literals(l.replace(/slice\(0, 4\)/g, "")).length > 0);

describe("T-50 no VAT or PPN rate literal in the billing context (D-17, BILL-7)", () => {
  it("scans every file of the billing module (a new file needs its allow-list entry)", () => {
    expect(files.sort()).toEqual(Object.keys(ALLOWED).sort());
  });
  for (const file of files) {
    it(`${file} holds only the listed unit/bound/protocol literals and no tax-named line carries a number`, () => {
      const text = readFileSync(join(dir, file), "utf8");
      const unexpected = [...new Set(literals(text))].filter((l) => !(l in (ALLOWED[file] ?? {})));
      expect(unexpected, `numeric literals not on the allow-list in ${file}: a VAT rate or base must come from a policy row`).toEqual([]);
      // The schema file declares column bounds and CHECKs on tax-named columns (its bounds are the allow-list above); the rule for code is no number on a tax line.
      if (file !== "schema-billing.ts") expect(offending(text).map((l) => l.trim())).toEqual([]);
    });
  }
  it("the scan catches a hard-coded rate, percent and base on a tax line (not vacuous)", () => {
    expect(literals("const ppn = Math.floor(dpp * 11 / 100);")).toEqual(["11", "100"]);
    expect(offending("const ppnIdr = Math.round(dppIdr * 0.11);")).toHaveLength(1);
    expect(offending("const vatBps = 1100;")).toHaveLength(1);
    expect(offending("const ppnIdr = policy.rateBps;")).toHaveLength(0);
  });
  it("the first migration seeded a plan with PPN off (0054 added the owner's version after it) and names no vat_output policy or rate, and the plan table has no rate column", () => {
    const migrations = fileURLToPath(new URL("../drizzle/", import.meta.url));
    const file = readdirSync(migrations).filter((f) => f.endsWith(".sql") && readFileSync(join(migrations, f), "utf8").includes('CREATE TABLE "subscription_plan"')).at(-1)!;
    const sql = readFileSync(join(migrations, file), "utf8");
    const table = sql.slice(sql.indexOf('CREATE TABLE "subscription_plan"'), sql.indexOf(");", sql.indexOf('CREATE TABLE "subscription_plan"')));
    expect(table).not.toMatch(/^\t"\w*(?:rate|bps|percent)\w*"/im); // a column named for a rate
    expect(sql).toMatch(/INSERT INTO "subscription_plan"[\s\S]*?175000, 3, 3, false/); // the owner-decided plan: Rp175.000, 3 + 3 days, PPN off
    expect(sql).not.toMatch(/INSERT INTO\s+(public\.)?"?tax_policy_version/i);
  });
});
