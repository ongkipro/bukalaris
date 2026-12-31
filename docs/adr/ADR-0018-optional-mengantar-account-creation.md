# ADR-0018: A store may ask Bukalaris to open its Mengantar account

- **Status:** Accepted (owner, 2027-01-01, DECISIONS D-134; accepted as a decision, not implementation evidence). Nothing is called at Mengantar until the owner has met the conditions below.
- **Date:** 2027-01-01
- **Deciders:** Gus Ongki (product owner)
- **Amends:** [ADR-0013](ADR-0013-seller-owned-shipping-and-payment-accounts.md) decisions 1, 4, 6, 8, 12 and 43. Its other decisions stand.
- **Related:** [ADR-0007](ADR-0007-hybrid-mengantar-shipping-accounts.md) (superseded), PR-27, D-27, D-31, D-80, T-239, T-240, T-241

## Context

A store connects its own Mengantar account by pasting its key. A seller without an account has to leave Bukalaris, register, find the key and come back. Mengantar has a partner programme through which a platform can open the account for the seller.

ADR-0007 once made that mandatory, with platform margins and platform-held money. ADR-0013 ended it. Its code still waited in the repository, and a schedule would have registered every store as soon as a live connection was installed.

**How the programme works in detail is private to Mengantar's partners.** This repository is public, so no address, header, signing rule, limit or error code of it belongs here, in a commit, a pull request or a CI log. The contract lives in a private package.

## Decision

1. **Opening an account is an offer.** The owner of a store asks for it on the screen where the key is pasted today. Nothing registers a store by itself.
2. **Pasting an own key stays**, on equal footing, and never depends on this feature.
3. **The account is the seller's.** It stays `seller_owned`; how it was connected is recorded beside it. COD money and balance stay at Mengantar in the seller's name. Bukalaris takes no share of any shipping discount (ADR-0013 decision 3).
4. **Consent comes first and is kept.** The owner sees the exact name, phone and e-mail that go to Mengantar, agrees, and confirms with the password or the authenticator. The record is append-only.
5. **Only the owner's verified e-mail is used.** No address is made up and no other address is tried, because whoever controls the address controls the account.
6. **Only the worker talks to the provider**, under one shared budget. The web process saves the request and nothing else.
7. **The database refuses a key without its consent**, also from the worker.
8. **An unclear answer never makes a second account.** The same request with the same identity is checked again.
9. **Bukalaris uses a partner of its own**, not one shared with another product.
10. A switch of its own, off by default and turned on by two operators, is separate from the switch for sellers' own keys.
11. The public code holds a neutral port and a fake. Its checks run without the private package.

## Conditions before the first call

A partner of Bukalaris's own with a new secret; the earlier credential no longer works; the written agreement; the adviser's review of the consent text; a trial in the provider's sandbox; and the owner's approval of each step.

## Alternatives considered

- *Paste only.* Works today and stays. The seller has to do the registration alone.
- *Open an account for every store.* Rejected: nobody asked for it, and the seller would find an account they never agreed to.
- *Keep part of the shipping discount.* Rejected: it contradicts ADR-0013 and changes what the seller pays for.
- *Keep the contract in this repository.* Rejected: it is public.
- *Rewrite the Git history to remove the old text.* Rejected: it breaks every clone and reference, and what was public stays public. A new credential protects the account; this only stops adding to it.

## Consequences

- A seller can start without leaving Bukalaris once the conditions are met. One owner with two stores needs two e-mail addresses, because each store has its own account.
- The seller signs in at Mengantar through its password reset. Bukalaris never has a password.
- To reverse: leave the switch off. Stores that are connected keep working on their key.
