# Bukalaris — status

Updated: 2026-12-01. Current commit: `git log -1 origin/main` (no hash here: every Records commit would make it stale). Repository PUBLIC on GitHub, nothing deployed. `main` is protected since 2026-11-23: every change reaches it through a pull request with the required checks `verify` and `image` green (admins included, no force push); the owner asked for commit and push of all work (2026-11-16). No pull request open.

This file owns the current state and the next task. Evidence: `BUILD-LOG.md`, `docs/TASKS.md` and the track reports in `docs/tracks/`. Earlier checkpoints: [`docs/archive/STATUS-history-2026-11-05.md`](docs/archive/STATUS-history-2026-11-05.md).

## Where the project stands

- **Code:** `main` still carries the earlier platform-managed model (platform-held money, Partner Mengantar accounts, platform affiliate wallet) on fake adapters, and now the built parts of the new direction: two root domains (T-102), checkout, order status and refund on the store's own host (T-103), seller provider accounts with sealed keys (T-104), Mengantar and AutoLaris on the seller's own key (T-105, T-106), the Mengantar account lock and parcel sync (T-115), the secret hardening of T-126, the money boundary for stores on their own accounts (T-107), bank transfer to the seller's own bank account (T-113), versioned seller terms, notices and adviser-review production gates (T-116, draft until adviser review), product kind and checkout rules for digital and mixed orders (T-111), access links, grants and digital delivery with a non-public reserved member area (T-112), seller setup checklist and new-store shipping gate (T-117), and the seller-run affiliate programme end to end (T-108 membership and obligation, T-109 payment records, shared statement, arrears and freeze, T-110 seller, affiliate portal and Owner console screens). CI green on every merge (runs listed in `BUILD-LOG.md`). The rest is built task by task.
- **Documents:** aligned with D-27 to D-39, ADR-0013 to ADR-0016, and the built code of T-102..T-117 and T-126 (T-101 final pass and T-114 step 6 completed 2026-12-01; precision fixes of T-122 applied earlier). Accepted decisions are not implementation evidence beyond the tasks named Done.
- **Owner instruction (2026-11-16):** development resumed, in parallel streams: the task order below plus the precision fixes of the 2026-11-14 review (T-122, from the `pi` session's findings).

## Decisions in force (2026-11-14 and 2026-11-15)

| Decision | Content | Record |
|---|---|---|
| D-27 | Each store uses its own Mengantar and AutoLaris accounts. Buyer payments and COD cash go to the seller. Bukalaris holds no seller money; subscription is its only revenue | ADR-0013 |
| D-28 | Platform on `bukalaris.com`, storefronts on `<slug>.bukalaris.id`, custom domains point at `cname.bukalaris.id`, checkout on the store host | ADR-0014 |
| D-29 | Store affiliate programme run by the seller: one platform affiliate account, membership per store, commission paid by the seller and recorded with typed bank data | ADR-0015 |
| D-30 | Digital products: prepaid only, no shipment, access links hosted by the seller (no upload), granted when the order is paid. Member area prepared as empty, non-public structure | ADR-0016 |
| D-31 | Recommended defaults accepted; bank transfer to the seller's own account added. Owner answers: the pasted Partner Secret is not rotated (exposure accepted, Partner model superseded); the repository stays public for now; both domains are registered (owner statement); the AutoLaris payment-only profile is requested by hand per seller | DECISIONS |
| D-32 | Clarifications accepted: Bukalaris is a written record of platform transactions and reconciles nothing; shipping money is between seller and Mengantar; Mengantar is the only, locked aggregator on a new dedicated account with parcel sync; the buyer uploads a proof of transfer; affiliate links live on the store host | DECISIONS |
| D-33 | AutoLaris needs no IP allow-list (owner statement, payment gateway only); proof files kept 90 days after the order closes; the seller is responsible for buyer data in its own provider accounts (working position); starting rate limits for the new actions | DECISIONS, doc 16 |

## Next

1. **T-101** Done 2026-12-01: full active specification pack (24 files: `AGENTS.md`, `docs/02..17`, `CONTEXT-RECORD.md`, `context.json`, `DEMO.md`, `RUNBOOK.md`, `DEPLOY-COOLIFY.md`, `README.md`, `openapi.yaml`) aligned with D-27..D-39 and T-102..T-117; independent read-only review + confirmation check PASS.
2. **T-114** Done 2026-12-01: structure tidied 2026-11-15 (`docs/adr/`, `docs/archive/`, trimmed `STATUS.md`, open-task index in `docs/TASKS.md`, `RUNBOOK.md`/`DEPLOY-COOLIFY.md`/`DEMO.md` kept in `docs/` due to code/migration refs); step 6 superseded-term scan and link audit completed 2026-12-01 with T-101.
3. **T-100** Done 2026-11-16: CI on `main` green with `verify` and `image` (run 43740385003, second attempt; the first attempt hit an intermittent test, now T-123).
4. Done and merged 2026-11-16: **T-102** (PR #3), **T-122** (PR #2; owner-gated parts of F-15 left), **T-104** (PR #6), **T-124** (PR #5, `BETTER_AUTH_SECRETS` refused), **T-103** (PR #7). **T-123** Partial (PR #4): two of five intermittent failures fixed, two unexplained.
5. Done and merged 2026-11-16 (second batch): **T-105** (PR #9), **T-106** (PR #10), **T-125** (PR #11, E2E never loads the real pixel scripts), **T-123** no-JS click hang (PR #12; the `content.spec.ts` save stays open).
6. Merged 2026-11-23: **T-115** (PR #14; its last Done-when item, the `in_transit` / `returning` categories, closed 2026-11-25 from the official status sheet, PR #29 merged; T-115 Done), **T-126** (PR #16: AES-GCM tag length pinned, `ORDER_LINK_SECRET` without fallback).
7. Merged 2026-11-23: **T-107** (PR #15: money boundary, migration `0022`), **T-113** (PR #19: bank transfer to the seller's own bank account, migration `0023`, D-36; also fixed the T82 `auth-csrf.spec.ts:469` intermittent), **T-116** (PR #21: versioned seller terms, acceptance gate, adviser-review production gate and notices, migration `0024`; texts stay draft until adviser review is recorded), **T-111** (PR #23: product kind `physical|digital` and checkout/lifecycle/feed rules for digital and mixed orders, migration `0025`), and **T-112** (PR #26: seller access links and notes, settlement-only revocable `digital_grant`, delivery on `/o/<token>` behind `RL-ACCESS-OPEN`, reserved member-area paths answer 404, migration `0026`). Merged 2026-11-25: **T-117** (PR #28: owner-only setup checklist on SC-01, new-store shipping gate with migration `0027`, D-37). Merged 2026-11-25: **T-108** (PR #31: affiliate membership per store and the seller's commission obligation, migration `0028`, D-38). Merged 2026-11-30: **T-109** (PR #33: affiliate payment records, shared statement, arrears and freeze, migration `0029`, D-39; programme terms and affiliate notice stay DRAFT v1 until owner-approved copy) and the T-123 `checkout2.spec.ts:150` rate-window fix (PR #32). Merged 2026-12-01: **T-110** (PR #35 + records PR #36: Seller Admin `SC-30`, Affiliate Portal `AF-01`/`AF-03`/`AF-06`/`AF-09`/`AF-11`, Owner console `SA-55` arrears queue and freeze; release gate D-39 E draft terms carried forward), **T-123** Done (PR #37 `f33faa8`: loopback IP checkout rate-limit isolation across all 57 E2E specs, `t37` TOTP `step: 0 | 1`, `content` cover loop, `t48` pagination, `enrolTotpViaApi` 429 wait), and **T-101** + **T-114** step 6 Done (final documentation alignment across 24 active files). All active tasks in the 2026-11-14/15 direction work order are Done locally. Next: owner-gated pre-production items below or planned product tasks in `docs/TASKS.md` group 2. Deferred: T-118 to T-121.

## Open items that need a person

| Item | Who | Blocks |
|---|---|---|
| Confirm the privacy working position of D-33 and the seller terms wording | Privacy or legal adviser | Production switch (T-116), not local work |
| Provider facts: sandbox origins, AutoLaris payment-only request shape and paid status words, Mengantar per-parcel money fields | Read from official documentation in T-105, T-106, T-115 | Any sandbox or live call |
| Retention periods for logs, clicks, callbacks and audit (Q-11) | Owner or adviser | Purge jobs stay off |
| Mail provider and sender domain (Q-16), hosting and DNS (D-23) | Owner | Deployment |

## Standing rules

Local only: no deploy, no DNS, no live provider call, no real secret. No commit or push unless the owner asks (asked on 2026-11-16 for the current work: pull requests into `main`, merged after green CI). Mengantar and AutoLaris are fake adapters. Known and accepted by the owner: the Mengantar Partner Secret pasted in chat on 2026-10-27 is not rotated, and the repository is public.
