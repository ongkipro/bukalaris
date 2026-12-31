## ADR-0002: Single-store checkout first

- **Status:** Accepted (2026-12-31, DECISIONS D-130; accepted as a decision, not implementation evidence). Earlier text: Proposed
- **Date:** 2026-09-17
- **Author:** Codex planning pass
- **Deciders:** Bukalaris product and finance owners
- **Owner:** Bukalaris finance owner
- **Supersedes:** None

## Context

Bukalaris wants a marketplace but the initial build prioritizes seller CMS and
storefront. Multi-seller checkout requires allocation, settlement, payout,
refund, COD, shipping, tax, and support rules not yet accepted.

## Decision

Every Phase 1 cart, checkout, and order belongs to exactly one store. The
marketplace begins as a curated discovery/listing channel, not a combined cart.

## Consequences

- **Positive:** clear tenant/order ownership; faster safe integration with
  payment and shipping providers.
- **Negative:** buyer cannot combine sellers in one payment.
- **Neutral:** the model keeps a parent marketplace-order seam for a later,
  explicitly financed decision.

## Change history

- 2026-12-31 (checked against the code, T-86): The code follows this record: a cart, a checkout and an order belong to one store, also with digital products (ADR-0016). No marketplace exists (T-7). The status stays Proposed: the owner has not accepted or replaced this record (T-86).
