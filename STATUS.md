# Bukalaris — status

Updated: 2026-12-27. `main` is at `git log -1 origin/main` and holds T-159 to T-209 (#87 to #93), migrations up to `0067`. Repository PUBLIC on GitHub. **The site is not online yet.**

**Production, prepared on 2026-12-24:** the server with Coolify, PostgreSQL 17 without a public port (five roles, 50 migrations, no data), hourly backups on the server with a proven restore, the application's settings, and the sender domain for mail (D-106). Procedure and order: `docs/DEPLOY-COOLIFY.md`.

**Review of T-204 to T-209:** two independent passes on 2026-12-26; findings and what was not covered are under T-209 in `docs/TASKS.md`. The owner confirmed D-110.

**In review:** T-210, pull request #94 (`task/after-93`): UI fixes on the screens of #93 and the repair of the test that keeps `main` red. All eight CI checks passed on `ca6cdc6b` on 2026-12-27; the merge waits for the owner.

**Deploys:** the server's automatic deploy is off (read from Coolify on 2026-12-27), so a merge to `main` does not deploy; a deploy is started by hand after the owner approves it. The server still runs the build of #87 from 2026-12-24, without a public address. The deploy of #88 that day failed because `CLOUDFLARE_EMAIL_API_TOKEN` is empty there and the compose file requires it; on 2026-12-27 it was the only required setting without a value. The database was prepared with 50 migrations, so the next deploy must apply the newer ones.

**Waits for the owner:** two Cloudflare tokens: mail (`CLOUDFLARE_EMAIL_API_TOKEN`; no deploy succeeds without it), and DNS with certificates.

**Before the first store:** DNS, certificates and the first deploy, one proven mail, backups that leave the server encrypted, the console staff accounts, the adviser review of the seller terms, and a live proof of a Mengantar booking.

`main` is protected by the repository ruleset `main` (id 29667816):
- every change reaches it through a pull request with the required checks `verify` and `image` from GitHub Actions green;
- nobody can bypass it, admins included;
- no force push and no deletion.

The classic protection recorded on 2026-11-23 was found missing on 2026-12-16. The owner approved replacing it with this ruleset the same day. The owner asked for commit and push of all work on 2026-11-16. After that batch (item 10) no pull request was open.

This file owns the current state and the next task. Evidence: `BUILD-LOG.md`, `docs/TASKS.md` and the track reports in `docs/tracks/`. Earlier checkpoints: [`docs/archive/STATUS-history-2026-11-05.md`](docs/archive/STATUS-history-2026-11-05.md).

## Where the project stands

- **Code:** `main` still carries the earlier platform-managed model (platform-held money, Partner Mengantar accounts, platform affiliate wallet) on fake adapters, and now the built parts of the new direction: two root domains (T-102), checkout, order status and refund on the store's own host (T-103), seller provider accounts with sealed keys (T-104), Mengantar and AutoLaris on the seller's own key (T-105, T-106 + SA-35 Owner console AutoLaris controls), the Mengantar account lock and parcel sync (T-115), the secret hardening of T-126, the money boundary for stores on their own accounts (T-107), bank transfer to the seller's own bank account (T-113), versioned seller terms, notices and adviser-review production gates (T-116, draft until adviser review), product kind and checkout rules for digital and mixed orders (T-111), access links, grants and digital delivery with a non-public reserved member area (T-112), seller setup checklist and new-store shipping gate (T-117), the seller-run affiliate programme end to end (T-108 membership and obligation, T-109 payment records, shared statement, arrears and freeze, T-110 seller, affiliate portal and Owner console screens), and the pre-pilot runtime/delivery guards (T-76 runtime DB role identity proof at boot/first query, T-77 migration journal guard and provider fixture provenance). CI green on every merge (runs listed in `BUILD-LOG.md`). The rest is built task by task.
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
7. Merged 2026-11-23: **T-107** (PR #15: money boundary, migration `0022`), **T-113** (PR #19: bank transfer to the seller's own bank account, migration `0023`, D-36; also fixed the T82 `auth-csrf.spec.ts:469` intermittent), **T-116** (PR #21: versioned seller terms, acceptance gate, adviser-review production gate and notices, migration `0024`; texts stay draft until adviser review is recorded), **T-111** (PR #23: product kind `physical|digital` and checkout/lifecycle/feed rules for digital and mixed orders, migration `0025`), and **T-112** (PR #26: seller access links and notes, settlement-only revocable `digital_grant`, delivery on `/o/<token>` behind `RL-ACCESS-OPEN`, reserved member-area paths answer 404, migration `0026`). Merged 2026-11-25: **T-117** (PR #28: owner-only setup checklist on SC-01, new-store shipping gate with migration `0027`, D-37). Merged 2026-11-25: **T-108** (PR #31: affiliate membership per store and the seller's commission obligation, migration `0028`, D-38). Merged 2026-11-30: **T-109** (PR #33: affiliate payment records, shared statement, arrears and freeze, migration `0029`, D-39; programme terms and affiliate notice stay DRAFT v1 until owner-approved copy) and the T-123 `checkout2.spec.ts:150` rate-window fix (PR #32). Merged 2026-12-01: **T-110** (PR #35 + records PR #36: Seller Admin `SC-30`, Affiliate Portal `AF-01`/`AF-03`/`AF-06`/`AF-09`/`AF-11`, Owner console `SA-55` arrears queue and freeze; release gate D-39 E draft terms carried forward), **T-123** Done (PR #37 `f33faa8`: loopback IP checkout rate-limit isolation across all 57 E2E specs, `t37` TOTP `step: 0 | 1`, `content` cover loop, `t48` pagination, `enrolTotpViaApi` 429 wait), and **T-101** + **T-114** step 6 Done (PR #38 `7cdb9e6`: final documentation alignment across 24 active files). Merged 2026-12-03: **T-76** & **T-77** Done (PR #39 `0614b95`, CI run `47037196876`: SEC-25 runtime DB role identity proof on web/worker/cleanup + `/api/ready`, DEL-2 `pnpm migrations:check` wired into `pnpm verify`/CI + `_provenance` markers and guard on all 5 Mengantar fixtures), and **T-106 follow-up** Done (PR #40 `d6b61d9`, CI run `47040908748`: Owner console AutoLaris controls UI on `SA-35` `/admin/settings/providers` for channel locks, append-only versioned fee rates, sandbox pass recording, and four-eyes `providers.production_on` switch). All active tasks in the 2026-11-14/15 direction work order plus T-76/T-77 are Done locally. Next: owner-gated pre-production items below or planned product/release tasks in `docs/TASKS.md` group 2 (`T-78`, `T-79`, `T-58`, `T-69`). Deferred: T-118 to T-121.
8. Merged 2026-12-13/14: **T-79** local half (PR #42), **T-78** scannable QRIS plus a UI/UX pass and self-review (PR #43: grouped seller navigation, 320 px fixes, QR decoded in E2E), **hardening batch 1** (PR #44: T-46 and T-68 review P3s, T-50 one live invoice per period and comp refusal, T-70 reserved-slug CHECK, T-10 480 px project and mobile-theme purchase E2E; T-47 closed; migration `0030`; D-40). The repository was made public again on 2026-12-13 (GitHub Actions had refused the private repository's jobs).
9. Merged 2026-12-14/15: **T-44** taxonomy (PR #47, migration `0033`, D-42), **T-4** OpenAPI parity for Storefront API v1 and the order/payment/shipment state machines (PR #50, docs only), **T-3** SC-03 product duplicate and stale-save refusal (PR #49, D-44), **T-17** AU-05 MFA self-service with the #46 review P3s (PR #48, D-43; also closes Better Auth `get-totp-uri`, `generate-backup-codes` and `disable` over HTTP), **T-3** SC-01 custom WIB date range and storefront sort (PR #51, D-46), **T-59c** app-role GUC paths closed: no store-less audit writer, no app privilege on `buyer_identifier` (PR #52, migration `0034`, D-45). CI on `main` green at the T-59c merge. Local dev DBs need `pnpm db:migrate` for `0034`.
10. Merged 2026-12-15/16:
    - **T-16** Storefront API product list pages: cursor, limit, `q`, collection (PR #54, D-47).
    - **T-3** SC-07/SC-08 CMS page drafts with a live snapshot (PR #55, D-48).
    - **T-50** read-only billing keeps screens readable and access removable (PR #56, D-49).
    - **T-44** GTINs in restricted-circulation and coupon ranges refused (PR #57).
    - **T-116** Owner console form for the seller-terms review and new versions (PR #58).
    - **T-71** seller subscription invoice CSV export, SC-31/HTTP-29 (PR #59).
    - **T-52** one attribution decision per order transaction, stock touch through a job (PR #60, D-50).
    - **T-28** UI polish: outline links and member tables at 320 px (PR #61).
    - Sealed `?error=` notices (PR #63, D-53, SEC-29).
    - **T-33** erasure replay in the restore rehearsal (PR #64, D-52).
    - **SF-01/SF-02** bounded storefront home and collection pages, with sorted keyset cursors, the store's own page title and description, and an ordered promo list (PR #62, D-51).
    - Checkpoint: STATUS, stale documentation lines, dependency security overrides, CI actions pinned to verified full SHAs (PR #66).
    - **T-10/SC-10** owner-only theme preview before saving; the public storefront reads no preview input (PR #67, D-56).
    - **T-25** product images resized once at upload into fixed WebP widths plus one JPEG, metadata stripped, served through `srcset` (PR #65, D-54).
    - **better-auth 1.7.7 → 1.7.30** for eight vendor advisories, none of which applies to this configuration (PR #68). It comes with an e2e that pins the enrolment session rotation and D-21.
    - **T-86** ADR and specification status lines match the code and D-27 to D-29 (PR #69).
    - **The 2026-12-16 batch.** It is one pull request by owner decision: every PR appends to the same logs, so merging them one by one meant a conflict and a new CI run each time. Its squash commit lists each PR.
      - **T-127** UI slice 1: admin visual foundation and one shell (PR #70, D-55). The owner approved Direction A "Petrol".
      - **UI slice 2**: the identity pages and the platform home wear the same values (PR #72, D-57). The owner approved it too.
      - **Minor and patch upgrades**: Next 16.5.1, React 19.3.1, Playwright 1.66 and others (PR #71).
        - They come with **T-130**: the proxy reports repeated cookie names, so T82 holds on Next 16.5 (D-58).
        - An independent review approved T-130 with notes. Both notes are fixed in the batch.
      - **CI timeout of 80 minutes** (PR #73). Green runs took 44 to 58 minutes.
      - **T-129** no trusted devices: every sign-in of an account with MFA asks for a code (PR #74, D-59, owner decision). Migration 0037 deletes any stale trust-device row.
      - An e2e fix in t50. The Owner console billing list shows 50 stores a page. Once earlier specs have created 50 stores, the test's new store is on page two, so the test now opens the list at its own store.
    - **T-128** (PR #76, D-60):
      - second-factor codes checked on a signed-in session share one budget per user, from any address (`RL-MFA-VERIFY`, 5 per 5 minutes, refunded on a correct code);
      - enrolment ends the user's other sessions on the server;
      - a step-up code checked by a server action never completes a pending enrolment.
    - **T-131** (PR #77, D-61, SEC-22): a production worker exits, and a production web server answers every request with 500, when a required secret is missing, or a set secret is short, malformed, shared with another purpose or, outside the loopback harness, a placeholder; the account-search fingerprint no longer falls back to `BETTER_AUTH_SECRET`.
    - **T-132** (PR #78, D-62, PRIV-1): rate-limit keys hold no client address. The `:ip:` dimension, the sign-in limiter and affiliate sign-up store keyed fingerprints under `KEYRING_BUYER_FINGERPRINT`.
    - **T-133** (PR #78, D-63, SEC-22): Meta and TikTok server tokens are sealed under the `KEYRING_INTEGRATION_TOKENS` ring, with the key id in the envelope. The hourly re-seal jobs move tokens, Mengantar keys and Webhook Secrets to the first ring key, so a rotation never strands a stored value. A shipping re-seal keeps each store's Webhook Secret, dedicated-account confirmation and pickup registration; a value that does not open is skipped and retried hourly, and a key the server lacks fails the job without holding back the other rows.
    - **T-63 follow-up** (PR #78): the SA-18 risk queue raises a past-due or suspended subscription and shipments whose order's own shipping account is no longer active, on orders whose money the platform holds (D-27). The payout age and the affiliate fraud indicator stay listed as unavailable until the owner sets their thresholds (OPEN).
    - **T-52 follow-up** (PR #78, D-64, docs audit G5): the order transaction share-locks the cart's products before its stock updates. An archive between the attribution plan and its record no longer fails the order; the deadlock review is in D-64.

    This checkpoint also corrects the stale documentation lines found by a docs-against-code audit (14 audit rows plus two more lines with the same key-ring claim), and closes the critical and high dependency advisories with range-limited pnpm overrides. Every one was in dev tooling; the production audit had none (`BUILD-LOG.md`). CI on `main` was green at each merge.
11. **Next verified action:**
    - **Owner direction 2026-12-23 (D-74).** Finish this repository for a first launch with a few invited stores. The admin and public interface follows Tokophi's patterns, adapted to Bukalaris content.
    - **Batch of 2026-12-23 (T-157, T-158).** T-157: the SA-14 overview reads its real sources (D-73). T-158: one audit entry opens on its own page and that read is audited. The full `@bukalaris/db` suite, the build and `e2e/t62.spec.ts` at both widths pass (`BUILD-LOG.md`). No independent review was run (R2).
    - **Batch of 2026-12-17 (PR #81), merged as `130c1f1`.**
      - T-142, T-144 (D-70), T-136 (D-69), T-143, T-145 and T-146 (vite 8.3.8 for a new critical advisory that also failed `main`'s audit).
      - Each task has its reviews and fixes.
      - Verified on the batch branch: the full `@bukalaris/db` suite, the build, and e2e at both widths plus `host-mode` (`BUILD-LOG.md`). CI passed on the head commit (`verify`, `image`) after two reruns refused by Docker Hub's pull of the Postgres service image.
      - The owner has not seen T-136's visuals; D-70 is an engineering decision to confirm.
    - **Batch of 2026-12-17, second (T-147, T-148, T-149), merged as `0282365` (PR #82).** CI passed on the head commit (`verify`, `image`).
      - T-147 (D-71): the status history, the webhook inbox and foreign parcels store a courier status category only when the documentation names it, and a redacted order keeps only such a category. Upper-case free text naming the receiver passed the old shape rule. D-71 narrows ADR-0013 decision 42 and is for the owner to confirm.
      - T-148: a failed tracking read's job keeps the error kind and HTTP status only, as a booking's does (T-142); the courier's text could name the receiver.
      - T-149: Next.js 16.5.2, the security release of 2026-12-15 (five High, three Moderate advisories). The code check found none exploitable here; the upgrade closes them.
    - **Batch of 2026-12-17, third (T-150), merged as `17d5910` (PR #83).** CI passed on the head commit (`verify`, `image`). postgres.js 3.4.11 (a connection fix and a stricter `sql()`) and `@types/node` 24.19.5. The identity guard stays broader than the driver's tagged-template test.
    - **Batch of 2026-12-17, fourth (T-72 slice A, D-72), merged as `a5f5dba` (PR #84).** CI passed on the head commit (`verify`, `image`). The Owner console governs affiliate accounts.
      - SA-11 is a masked list and view.
      - SA-23 search hits reach operators who hold `affiliate.accounts.read`.
      - A platform-wide suspension and a reinstatement need a case and a reason, and are idempotent. They replace `reviewAffiliate`, which wrote no case or status event.
      - Sign-in support actions run on the affiliate's user.
      - A four-eyes second-factor reset is enforced in the service and in the database (migration 0042).
    - **Batch of 2026-12-17, fifth (T-151 to T-156), merged as `6d6b6c9` (PR #85).** Verified on the batch branch: the full `@bukalaris/db` suite, the build and the affected e2e specs at both widths, with independent reviews (`BUILD-LOG.md`). T-151: the storefront CSP lets the TikTok pixel's IPv6 beacon (`analytics-ipv6.tiktokw.us`) through. Before, a store with the TikTok pixel on would have had the beacon blocked whenever the pixel called it.
    - **T-156 (same batch).** The affiliate verification mail and page no longer show the display name the applicant typed (D-53 open item). The order mails still greet the buyer by the name typed at checkout: a product choice, left open.
    - **T-155 (same batch).** An order redacted before it is paid no longer gets digital access when it is paid (C-G3, D-52 item 8).
    - **T-154 (same batch).** SA-36 shows webhook receipts, verification failures and other refusals of the last 24 hours per provider endpoint, and names the sources nothing reports to it: backup and restore rehearsal (not reported), provider balance (not applicable, D-31).
    - **T-153 (same batch).** The Log System sink stores at most 20 events a minute per event key in each process, and the next stored event carries the number skipped (carried into the next minute only). Before, every refused call to the public payment callback and courier webhook was one database write, unauthenticated calls included.
    - **T-152 (same batch).** One `checkout.submit` log line per checkout submit, with its outcome and correlation (OBS-2). Payment and shipment lines are the next slice.
    - **Decision-free gaps.** Found by the 2026-12-16 docs audit; the full table is held outside the repository and summarised here.
      - T-72 slices B and C, the buyer kind. They need the restricted buyer resolver; restriction waits for buyer sessions (T-58) and an owner decision on the status after a lift.
      - Docs-only remainders:
        - the T-86 owner part: the ADR-0001..0003 disposition (the rest merged in #69);
        - the T-87 portfolio disposition.
    - **Partial.**
      - Business-path log events: the checkout submit has its line (T-152); the terminal payment and shipment outcomes do not yet.
    - **UI.** The owner asked for a visual pass on admin and public surfaces. Slices 1 (admin) and 2 (identity pages and the platform home) are merged and approved by the owner. Slice 3a (T-135, D-65): the buyer surfaces' neutral tokens pass WCAG, and the store's name leads checkout, its confirmation and the order page and their tab titles. Slice 3b (T-136, D-69): a store accent from the landing palette and a store logo on the storefront, while checkout keeps the neutral tokens; an independent visual review passed it, and the owner has not seen it yet.
    - **Dependencies.** Minor and patch upgrades and better-auth 1.7.30 are merged. ESLint 10 is merged (T-140); Next.js 16.5.2 is in the second 2026-12-17 batch (T-149). postgres.js 3.4.11 is in the third (T-150). The two remaining majors were reviewed on 2026-12-17 and both wait; nothing else is outdated.
      - postgres.js 4.3.0: no stable Drizzle release supports it. drizzle-orm 0.45.4 is tested on v3, and v4 support arrived in the 1.0.0-rc.6 prerelease. v4 also leaves parameter types to the server by default, so `Date` and `bigint` parameters would need casts.
      - TypeScript 7.0.2: the native compiler ships without the JS API. typescript-eslint supports `>=4.8.4 <6.1.0`, and the Next.js docs say that installing TS 7 as `typescript` breaks ESLint configuration loading.
      - Revisit both when Drizzle 1.0 is stable and typescript-eslint supports TS 7. `@types/node` stays on 24.x with the Node 24 runtime (`.nvmrc`, Dockerfile).
    - **Owner decisions first.**
      - Q-11 retention periods and the T-45 legal basis; every purge stays off until then.
      - Q-16: a proven live delivery from the sender domain (the provider is Cloudflare, D-106).
      - Q-8 custom-domain provider.
      - The PRIV-9 break-glass cap.
      - The D-39 item 10 affiliate terms copy.
      - Still open from before: T-59b separate operator identity tables, the T-59 contract step, ADR-0001..0003 and API-1/API-2 acceptance.

## Open items that need a person

| Item | Who | Blocks |
|---|---|---|
| Confirm the privacy working position of D-33 and the seller terms wording | Privacy or legal adviser | Production switch (T-116), not local work |
| Provider facts: sandbox origins, AutoLaris payment-only request shape and paid status words, Mengantar per-parcel money fields | Read from official documentation in T-105, T-106, T-115 | Any sandbox or live call |
| Retention periods for logs, clicks, callbacks and audit (Q-11) | Owner or adviser | Purge jobs stay off |
| Mail provider and sender domain (Q-16), hosting and DNS (D-23) | Owner | Deployment |

## Standing rules

Local only: no deploy, no DNS, no live provider call, no real secret. No commit or push unless the owner asks (asked on 2026-11-16 for the current work: pull requests into `main`, merged after green CI). Mengantar and AutoLaris are fake adapters. Known and accepted by the owner: the Mengantar Partner Secret pasted in chat on 2026-10-27 is not rotated, and the repository is public.
