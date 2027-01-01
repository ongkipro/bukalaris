import { randomBytes } from "node:crypto";

// T-241 (ADR-0018 decision 11): what Bukalaris needs from the party that opens a Mengantar account for a store, in neutral words. The adapter that makes
// real calls is private and not part of this repository. An adapter turns every answer into one of these outcomes, returns `unknown` whenever it cannot
// tell whether its call had an effect, and never puts a provider text or a key into an error.

export type AccountIdentity = { externalId: string; name: string; email: string; phone: string };
/** An answer any call can give. `blocked` is about Bukalaris itself, `restricted` about this one account. */
export type AccountRefusal = { outcome: "busy"; retryAfterSec: number } | { outcome: "blocked" } | { outcome: "restricted" } | { outcome: "unknown" };
export type OpenResult = { outcome: "opened"; accountId: string } | { outcome: "key_pending" } | { outcome: "email_taken" } | { outcome: "needs_input"; field: "name" | "email" | "phone" } | AccountRefusal;
export type FindResult = { outcome: "found"; accountId: string } | { outcome: "none" } | AccountRefusal;
export type KeyResult = { outcome: "key"; apiKey: string } | { outcome: "key_pending" } | AccountRefusal;

export interface MengantarAccountPort {
  readonly mode: "fake" | "live";
  /** Safe to repeat with the same identity: the same external id is the same account. */
  open(identity: AccountIdentity): Promise<OpenResult>;
  find(externalId: string): Promise<FindResult>;
  /** The key the account has now. Never makes the old one stop working. */
  currentKey(accountId: string): Promise<KeyResult>;
}

type Call = "open" | "find" | "currentKey";
/**
 * Memory only, no network: a restarted worker has forgotten the accounts it made. Refuses to run where the other fakes may not (`fakeCheckAllowed`),
 * so a production store can never get an account that does not exist.
 */
export class FakeMengantarAccounts implements MengantarAccountPort {
  readonly mode = "fake" as const;
  accounts = new Map<string, { accountId: string; email: string; apiKey: string }>();
  calls: { call: Call; arg: AccountIdentity | string }[] = [];
  /** One answer per entry for the next calls of that kind; an Error is thrown. */
  next: { open: (OpenResult | Error)[]; find: (FindResult | Error)[]; currentKey: (KeyResult | Error)[] } = { open: [], find: [], currentKey: [] };
  /** The next `open` makes the account and then loses its answer. */
  loseAnswer = false;

  async #enter(call: Call, arg: AccountIdentity | string) {
    const { fakeCheckAllowed } = await import("../../payments/provider-accounts.ts"); // on use: that module leads back here
    if (!fakeCheckAllowed(null)) throw new Error("fake_account_port_in_production");
    if (this.calls.length >= 100) this.calls.shift(); // bounded: the module-level instance lives as long as the worker
    this.calls.push({ call, arg });
  }
  #scripted<T>(queue: (T | Error)[]): T | undefined {
    const r = queue.shift();
    if (r instanceof Error) throw r;
    return r;
  }
  async open(identity: AccountIdentity): Promise<OpenResult> {
    await this.#enter("open", identity);
    const scripted = this.#scripted(this.next.open);
    if (scripted) return scripted;
    let account = this.accounts.get(identity.externalId);
    if (!account) {
      if ([...this.accounts.values()].some((a) => a.email === identity.email)) return { outcome: "email_taken" };
      account = { accountId: `acc-${randomBytes(8).toString("hex")}`, email: identity.email, apiKey: `fake-account-key-${randomBytes(16).toString("hex")}` };
      this.accounts.set(identity.externalId, account);
    }
    if (this.loseAnswer) {
      this.loseAnswer = false;
      throw new Error("timeout");
    }
    return { outcome: "opened", accountId: account.accountId };
  }
  async find(externalId: string): Promise<FindResult> {
    await this.#enter("find", externalId);
    const scripted = this.#scripted(this.next.find);
    if (scripted) return scripted;
    const account = this.accounts.get(externalId);
    return account ? { outcome: "found", accountId: account.accountId } : { outcome: "none" };
  }
  async currentKey(accountId: string): Promise<KeyResult> {
    await this.#enter("currentKey", accountId);
    const scripted = this.#scripted(this.next.currentKey);
    if (scripted) return scripted;
    const account = [...this.accounts.values()].find((a) => a.accountId === accountId);
    return account ? { outcome: "key", apiKey: account.apiKey } : { outcome: "unknown" };
  }
}
