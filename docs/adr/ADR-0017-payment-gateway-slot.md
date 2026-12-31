## ADR-0017: One payment gateway slot — none at launch, the next one not chosen

- **Status:** Accepted (owner, 2026-12-23, DECISIONS D-79). The switch is implemented and live in production since 2026-12-31; no new gateway is chosen.
- **Date:** 2026-12-23
- **Deciders:** Paduka Ongki (product owner)
- **Supersedes:** None. Pauses the AutoLaris parts of [ADR-0013](ADR-0013-seller-owned-shipping-and-payment-accounts.md) (sections 3 to 6); its account, money and evidence rules stay.
- **Related:** PR-4, SEC-22, D-21, D-22, D-31, D-78, D-79, T-49, T-106, T-161

## Context

AutoLaris cannot be used yet, and the first stores sell physical goods, mostly COD. The next gateway is not chosen, and none has issued a merchant API contract to us, so nothing about its requests, signatures, statuses or fees is known.

Two mistakes are easy here: leaving screens that ask a seller for a gateway nobody can use, and writing an adapter from guesses.

## Decision

1. **One deployment setting names the gateway.** `PAYMENT_GATEWAY` (`packages/db/src/payments/gateway.ts`): `none` or absent, or `autolaris`. Any other name stops the start.
2. **`none` is a complete state, not a broken one.** COD and bank transfer to the seller's own account are the payment methods. No page, job, callback, checklist step or required secret refers to a gateway.
3. **A paused integration keeps its code, tables and tests** and runs in its own test configuration with the gateway named. An order that already carries a gateway payment stays readable and refundable.
4. **A new gateway fills the port that exists; the core does not change for it.** The port is what the checkout, the worker and the order screens already use:

| The core needs | Where it is defined today | Rule that never moves |
|---|---|---|
| Which methods a store can offer now | `PaymentAdapter.listChannels` | the store's own account answers, not a constant |
| Create one bill for one attempt | `PaymentAdapter.submit` with a stable reference stored before the call | a lost answer is unknown, never "failed"; it is not sent twice |
| Ask for the state of a bill | `PaymentAdapter.advice` | the only thing that may settle an attempt: the paid state, the exact integer amount and the bound account together |
| Receive a notification | HTTP-17 pattern: verify, store a digest, enqueue the inquiry | a notification is a trigger; by itself it never changes money or an order |
| The store's own credentials | `store_payment_account`, sealed under `KEYRING_PAYMENT_CREDENTIALS`, opened only through its definer function | one account per store; never the platform's account for buyer money |

5. **Refunds stay with the seller.** Bukalaris calls no refund endpoint (ADR-0013 decisions 24 and 26). A gateway with a refund API does not change this without a new decision.
6. **Provider facts are recorded with their source** in one frozen table (`AUTOLARIS_FACTS` is the pattern). A fact without an issued document or a recorded sandbox answer is marked UNVERIFIED and may not settle money.

## Needed from the provider before an adapter is written

- The issued contract: products open to a merchant of our kind (dynamic QRIS, virtual account, payment link), and whether each **store** can hold its own account. Without per-store accounts, buyer money would pass through the platform, which ADR-0013 excludes.
- Sandbox: base address, credentials, how to simulate paid, failed and expired.
- Request authentication and signature, key exchange and rotation, address allow-list.
- Notification: address registration, signature over which bytes, replay window, retry rule, expected answer, and whether it is authoritative or must be followed by an inquiry.
- Inquiry: lookup by our reference, list of states, behaviour after expiry, rate limit.
- Amount format and limits, expiry limits and time zone.
- Fees per method, who may bear them, settlement timing and report.

## Consequences

- Launch does not wait for a gateway. The production check asks for none of its secrets.
- Digital products can be sold only by stores that accept bank transfer. Subscriptions are granted by an operator.
- Adding a gateway is: its name in `gateway.ts`, one adapter with fixtures from its document, its provider row in the account screen, and one end-to-end pass in its sandbox. If the port turns out too narrow, change it here first.

## Alternatives rejected

- **Delete AutoLaris now.** It loses tested code for attempts, evidence and late payments that any gateway needs.
- **A generic provider framework with a stub for the next one.** A stub with invented fields looks finished and is wrong; one more abstraction has no second user yet.
- **Hide the buttons only.** The jobs, the callback and the required secrets would stay and could still fail or be attacked.

## Change history

- 2026-12-31 (checked against the code, T-86): Live in production since 2026-12-31 with no gateway. "Subscriptions are granted by an operator" changed with T-195: a bank transfer recorded by one person and approved by a second extends the period (note in [ADR-0011](ADR-0011-owner-console-scope-and-account-governance.md)). This record pauses parts of [ADR-0013](ADR-0013-seller-owned-shipping-and-payment-accounts.md) and limits digital sales in [ADR-0016](ADR-0016-digital-products.md).
