import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COMMISSION_STATUSES, OFFER_STATUSES } from "../src/affiliate/schema-affiliate.ts";
import { TRANSFER_SPEC } from "../src/ledger/transfer.ts";
import { registeredKinds } from "../src/ops/jobs/jobs.ts";
import { FOUR_EYES_MATRIX, PLATFORM_CAPABILITIES } from "../src/ops/schema-ops.ts";

// F-12: every code the consoles can show has an Indonesian label. The codes are read from the code itself, so a new one fails here until it has a word.

type Labels = Record<string, unknown> & {
  auditLabel: (code: string) => string | null; jobKindLabel: (kind: string) => string; capabilityLabel: (name: string) => string; logCodeLabel: (code: string) => string | null;
  APPROVAL_ACTION_LABEL: Record<string, string>; CAPABILITY_LABEL: Record<string, string>;
};
// By URL, so this package's type check does not compile the web app.
const web = async <T>(name: string) => (await import(/* @vite-ignore */ new URL(`../../../apps/web/src/lib/${name}.ts`, import.meta.url).href)) as T;
const labels = await web<Labels>("console-labels");
const affiliate = await web<Record<"commissionStatusLabel" | "portalCommissionLabel" | "commissionStatusTone", Record<string, string>>>("affiliate");
const status = await web<{ stateGroup: (tone: string) => string | null; STATE_GROUP_LABEL: Record<string, string> } & Record<string, unknown>>("status");

const src = new URL("../src/", import.meta.url);
const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts") && !f.startsWith("demo/")).map((f) => [f, readFileSync(new URL(f, src), "utf8")] as const);

/** What an audit writer puts into a variable part of its code. A part that is not here fails the test. */
const PARTS: Record<string, readonly string[]> = {
  "affiliate.membership.${input.to}": ["active", "rejected", "suspended"],
  "affiliate.account.${to}": ["active", "suspended"],
  "affiliate.offer.${input.status}": OFFER_STATUSES,
  "access_review.${i.decision}": ["confirmed", "revoked"],
  "provider.key.${change}": ["connect", "replace", "environment", "remove"],
  "store.${i.status}": ["active", "suspended"],
  "review.${status}": ["shown", "hidden"],
  "domain.${to}": ["active", "lost"],
  'promotion.${kind}.${status === "active" ? "enable" : "disable"}': ["voucher.enable", "voucher.disable", "flash.enable", "flash.disable"],
  "${kind}.approve_transfer": ["payout", "refund"], "${kind}.claim": ["payout", "refund"], "${kind}.transfer_unknown": ["payout", "refund"],
};
/** Files whose insert takes the action from its caller: the helper's calls are read instead. */
const HELPERS: Record<string, RegExp> = {
  "affiliate/seller.ts": /\brecord\(/g,
  "promotions/manage.ts": /\brecord\(/g,
  "affiliate/payments.ts": /\baudit\(/g,
  "payments/bank-transfer.ts": /(?<!function )\baudit\(/g,
  "shipping/account-request.ts": /\baudit\(/g,
  "shipping/fulfillment.ts": /\bauditShipment\(/g,
  "ops/jobs/manage.ts": /\baudit\(/g,
  "seller/commerce/notes.ts": /\baudit\(/g,
  "platform/domains.ts": /\baudit\(/g,
  "storefront/content.ts": /const action = /g,
};
const CODE = /^[a-z][a-z_]*(\.[a-z_]+)*(:.*)?$/;
const end = (text: string, from: number) => {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if ("([{".includes(text[i]!)) depth++;
    else if (")]}".includes(text[i]!) && --depth <= 0) return i + 1;
  }
  return text.length;
};
const literals = (text: string) => [...text.matchAll(/`([^`]+)`|"([^"\n]+)"/g)].map((m) => m[1] ?? m[2]!);

function auditActions(): { found: Set<string>; unread: string[] } {
  const found = new Set<string>();
  const unread: string[] = [];
  const take = (file: string, raw: string) => {
    const family = PARTS[raw] ? raw : raw.split(":")[0]!; // after ":" stands an id or a value, not a name
    if (family === "${kind}.${spec.ok}" || family === "${kind}.${spec.bad}") return void Object.entries(TRANSFER_SPEC).forEach(([k, v]) => { found.add(`${k}.${v.ok}`); found.add(`${k}.${v.bad}`); });
    if (!family.includes("${")) return void (CODE.test(family) ? found.add(family) : unread.push(`${file}: ${raw}`));
    const parts = PARTS[family];
    if (!parts) return void unread.push(`${file}: ${raw}`);
    for (const p of parts) found.add(family.replace(/\$\{.+\}/, p));
  };
  for (const [file, text] of files) {
    // Every `action:` of an insert into the audit log, or of a wrapper that writes one with the change.
    for (const m of text.matchAll(/insert\(auditLog\)\.values\(|\b(?:consoleMutation|governed)\(/g)) {
      const call = text.slice(m.index, end(text, m.index + m[0].length - 1));
      const at = /(?<![\w.])action: ?/.exec(call);
      if (!at) {
        if (m[0].startsWith("insert") && !HELPERS[file]) unread.push(`${file}: ${call.slice(0, 120)}`);
        continue;
      }
      const rest = call.slice(at.index + at[0].length);
      const value = /^(?:"[^"\n]*"|`[^`]*`|[^,}\n]*?\? (?:"[^"\n]*"|`[^`]*`) : (?:"[^"\n]*"|`[^`]*`))/.exec(rest)?.[0];
      if (value) for (const l of literals(value.replace(/^[^`]*?\? /, ""))) take(file, l);
      else if (!/^(input\.action|string|[A-Za-z.]*\baction\b)/.test(rest)) unread.push(`${file}: ${rest.slice(0, 80)}`);
    }
    if (HELPERS[file])
      for (const m of text.matchAll(HELPERS[file])) {
        const call = m[0].startsWith("const") ? text.slice(m.index, text.indexOf(";", m.index)) : text.slice(m.index, end(text, m.index + m[0].length - 1));
        const code = literals(call).filter((l) => /^[a-z_]+\.[a-z_$][^ ]*$/.test(l) || PARTS[l]);
        if (!code.length) unread.push(`${file}: ${call.slice(0, 120)}`);
        for (const c of m[0].startsWith("const") ? code : code.slice(0, 1)) take(file, c);
      }
  }
  // Written by a trigger of a migration.
  const sqlDir = new URL("../drizzle/", import.meta.url);
  for (const f of readdirSync(sqlDir).filter((f) => f.endsWith(".sql")))
    for (const m of readFileSync(new URL(f, sqlDir), "utf8").matchAll(/INSERT INTO (?:public\.)?"?audit_log"?[^;]*?'([a-z_]+(?:\.[a-z_]+)+)'/gi)) found.add(m[1]!);
  return { found, unread };
}

describe("F-12: one Indonesian label per code", () => {
  it("every audit action the code writes", () => {
    const { found, unread } = auditActions();
    expect(unread, "an audit writer this test cannot read").toEqual([]);
    expect(found.size).toBeGreaterThan(120);
    expect([...found].filter((code) => labels.auditLabel(code) === null).sort()).toEqual([]);
  });

  it("every capability and every four-eyes action", () => {
    expect(PLATFORM_CAPABILITIES.filter((c) => labels.capabilityLabel(c) === c)).toEqual([]);
    expect(Object.keys(labels.CAPABILITY_LABEL).filter((c) => !(PLATFORM_CAPABILITIES as readonly string[]).includes(c))).toEqual([]);
    expect(FOUR_EYES_MATRIX.filter((r) => r.active).map((r) => r.actionKey).filter((k) => !labels.APPROVAL_ACTION_LABEL[k])).toEqual([]);
  });

  it("every job kind the worker runs", async () => {
    const worker = readFileSync(new URL("worker.ts", src), "utf8");
    for (const m of worker.matchAll(/^import [^\n]*"(\.\/[^"]+)";/gm)) await import(/* @vite-ignore */ new URL(m[1]!, src).href);
    const kinds = registeredKinds();
    expect(kinds.length).toBeGreaterThan(35);
    expect(kinds.filter((k) => labels.jobKindLabel(k) === k)).toEqual([]);
  });

  it("every code a refused webhook leaves in the system log", () => {
    const text = (f: string) => files.find(([name]) => name === f)![1];
    const refused = [...text("shipping/sync.ts").matchAll(/status: (?:4|5)\d\d; outcome: ([^}]+?) }/g)].flatMap((m) => literals(m[1]!));
    const payment = literals(/class PaymentContractError[\s\S]*?code: ([^;]+);/.exec(text("payments/contract.ts"))![1]!);
    expect(refused.length).toBeGreaterThan(4);
    expect(payment.length).toBeGreaterThan(6);
    expect([...refused, ...payment, "too_large"].filter((c) => !labels.logCodeLabel(c))).toEqual([]);
  });

  it("every commission state, with the portal's own word for a confirmed one", () => {
    for (const s of COMMISSION_STATUSES) {
      expect(affiliate.commissionStatusLabel[s], s).toBeTruthy();
      expect(affiliate.portalCommissionLabel[s], s).toBe(s === "confirmed" ? "Sudah kamu terima" : affiliate.commissionStatusLabel[s]);
    }
  });

  it("a state's tone says its group: menunggu, berjalan, selesai or gagal; a plain state has none", () => {
    expect(["warning", "default", "transit", "success", "destructive", "secondary", "outline"].map(status.stateGroup)).toEqual(["menunggu", "berjalan", "berjalan", "selesai", "gagal", null, null]);
    expect(Object.values(status.STATE_GROUP_LABEL)).toEqual(["Menunggu", "Berjalan", "Selesai", "Gagal"]);
  });

  it("no label uses a word of the 'instead of' list of ADMIN-UI section 9", async () => {
    const found: string[] = [];
    for (const name of ["status", "affiliate", "console-labels", "finance", "billing"]) {
      const text = readFileSync(new URL(`../../../apps/web/src/lib/${name}.ts`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
      // A label is a text of words: codes and paths have no capital first letter.
      for (const l of literals(text)) if (/^[A-Z]/.test(l) && /\b(ekspor|diekspor|download|slug|handle|publik|seller|operator|provider|storefront|trial|comp|affiliate|partner|log system|masa percobaan)\b/i.test(l)) found.push(`${name}: ${l}`);
    }
    expect(found).toEqual([]);
  });
});
