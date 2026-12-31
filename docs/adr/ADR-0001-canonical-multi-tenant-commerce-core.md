## ADR-0001: Canonical multi-tenant commerce core

- **Status:** Accepted (2026-12-31, DECISIONS D-130; accepted as a decision, not implementation evidence). Earlier text: Proposed
- **Date:** 2026-09-17
- **Author:** Codex planning pass
- **Deciders:** Bukalaris product and architecture owners
- **Owner:** Bukalaris architecture owner
- **Supersedes:** None

## Context

Bukalaris needs independent seller storefronts now and a managed marketplace
later. Direct access to arbitrary seller databases would make isolation,
marketplace inventory, order history, audit, and future settlement inconsistent.

## Decision

Bukalaris will own a canonical multi-tenant commerce model and expose bounded
connector/import contracts for external seller systems. Shared runtime/data is
allowed only with explicit tenant scoping and database enforcement.

## Consequences

- **Positive:** one operational model for Super Admin, Seller CMS, storefront,
  marketplace projection, reporting, and provider orchestration.
- **Negative:** tenant-isolation and migration quality are release-critical;
  legacy data connectors need explicit conflict/deletion policy.
- **Neutral:** dedicated tenant storage remains an unaccepted future escape
  hatch for demonstrated isolation/commercial needs.

## Change history

- 2026-12-31 (checked against the code, T-86): The code follows this record: every store-owned row carries its store, and the database enforces it (ADR-0005, D-3, D-4). Import and connector contracts exist for product files only. The status stays Proposed: the owner has not accepted or replaced this record (T-86).
