# Bukalaris — status

Updated: 2026-12-30. `main` is at `git log -1 origin/main` and holds T-159 to T-222 (#87 to #97), migrations up to `0071`. Repository PUBLIC on GitHub. **The site is not online yet.**

**Merged with #95 (`223e6e83`, 2026-12-30), not deployed:** T-211 to T-217: encrypted offsite backup, flash price and video on landing pages, quantity price (migration `0068`), the gaps of a page-by-page audit, and a checkout with less text and no affiliate code (D-113), and a phone view with a bottom bar and a sticky order button (D-114), and landing pages without a FAQ (D-115). Checks are in `BUILD-LOG.md` 2026-12-29. The owner confirmed D-112 (quantity price) on 2026-12-29.

**Merged with #96 (`d07b704b`, 2026-12-30), not deployed:** T-218 to T-221: three storefront themes with their own settings (D-116, migration `0069`), testimonials with photos, shipping quotes with fewer provider calls, and an audit of orders, settings, invoices, roles and the Owner console with its repairs. Checks are in `BUILD-LOG.md` 2026-12-30.

**Merged with #97 (`0bd70434`, 2026-12-30), not deployed:** T-222: "Ubah pesanan" for an order nobody confirmed, paid or booked (D-117, migration `0070`), the faktur register by month and one rule for the month of subscription income (D-118, migration `0071`), an invoice CSV that equals the invoice, a notice when a person is moved to another store, and repairs of the theme screens. The owner confirmed D-117 and the month rule of D-118. Checks are in `BUILD-LOG.md` 2026-12-30.

**Local on `task/after-97` (worktree `bukalaris-wt/after-93`), not pushed:** tests and records only, after #97; no change to the application. Next: push, pull request and merge after the owner's approval.

**Production, prepared on 2026-12-24:** the server with Coolify, PostgreSQL 17 without a public port (five roles, 50 migrations, no data), hourly backups on the server with a proven restore, the application's settings, and the sender domain for mail (D-106). Procedure and order: `docs/DEPLOY-COOLIFY.md`.

**Review of T-204 to T-209:** two independent passes on 2026-12-26; findings and what was not covered are under T-209 in `docs/TASKS.md`. The owner confirmed D-110.

**Checks:** all eight CI checks passed on #97 at `3dc02aaa` before its merge (2026-12-30).

**Payment at launch:** bank transfer, confirmed by the owner on 2026-12-28; the gateway stays off (D-79).

**Deploys:** the server's automatic deploy is off, so a merge to `main` does not deploy; a deploy is started by hand after the owner approves it. No Bukalaris container runs on the server (seen on 2026-12-30; an earlier version of this file said it runs the build of #87, which was wrong). What Coolify shows as "running" is an empty development database, a leftover of the first attempt of 2026-12-24. The production database holds 50 migrations, no store and no user, so the first deploy applies `0050` to `0071`.

**Ready since 2026-12-30:** the mail token in Coolify (active; a real mail still has to prove it), Origin CA certificates for both zones on the server (to 2041-12-26), the proxy file, Full (strict), always HTTPS, and TLS 1.2 as minimum. The proxy shows the right certificate for `bukalaris.com`, `app.bukalaris.com` and a store on `bukalaris.id`, and answers 503 until the web service runs. The settings check, run outside the images with the values of Coolify, names only the two media folders, which exist inside the images.
1. Waits for the owner: approval of the first deploy, and after it of the proxied DNS records (apex and `*` of both zones), which open the site.
2. Waits for the owner: whether Workers Paid is active on the Cloudflare account of `bukalaris.com`; without it mail reaches verified addresses only.
3. Waits for the owner: an end date for the zone token `CLOUDFLARE_BUKALARIS_API_TOKEN` (local secrets file, never in Coolify), or its removal after the DNS step; the server also asks for a restart, which stops another live service on it for a moment.

**Resume here:** ask for the first deploy, then follow "First public deploy" in `docs/DEPLOY-COOLIFY.md` from step 2; steps 1, 4 and 5 are done. The firewall rules could not be read again (the Vultr API refuses this network); from outside, 80, 443 and 8000 do not answer. Load balancing, spare server and crawlers: "One server, and what a second one needs" there.

**Before the first store:** DNS, certificates and the first deploy, one proven mail, backups that leave the server encrypted, the console staff accounts, the adviser review of the seller terms, and a live proof of a Mengantar booking.

`main` is protected by the repository ruleset `main` (id 29667816):
- every change reaches it through a pull request with the required checks `verify` and `image` from GitHub Actions green;
- nobody can bypass it, admins included;
- no force push and no deletion.

The classic protection recorded on 2026-11-23 was found missing on 2026-12-16. The owner approved replacing it with this ruleset the same day. The owner asked for commit and push of all work on 2026-11-16. After that batch (item 10) no pull request was open.

This file owns the current state and the next task. Evidence: `BUILD-LOG.md`, `docs/TASKS.md` and the track reports in `docs/tracks/`. Earlier checkpoints: [2026-12-29](docs/archive/STATUS-history-2026-12-29.md), [2026-11-05](docs/archive/STATUS-history-2026-11-05.md).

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

1. The live steps of "Resume here" above, when the owner approves them.
2. Then `docs/RUNBOOK.md` "Opening the first store" with the first invited store.

Later work and what each waits for: the open-task index in `docs/TASKS.md` and `docs/design/DASHBOARD-NEEDS.md` section 7. Two major upgrades wait on purpose: postgres.js 4 (until a stable Drizzle supports it) and TypeScript 7 (until typescript-eslint does).

## Open items that need a person

| Item | Who | Blocks |
|---|---|---|
| Workers Paid, approval of the first deploy and of the DNS records | Owner | The site going online |
| R2 bucket, its token and the offline key pair of the offsite backup (`docs/RUNBOOK.md` "Offsite copy") | Owner | The first real store (D-19) |
| Names of three console people, and of who leads when data leaks | Owner | Opening a store |
| Subscription bank account, NPWP, address and PKP date (`/admin/settings`) | Owner | The first subscription payment and faktur |
| Seller terms v2, privacy position of D-33, affiliate terms | Privacy or legal adviser | Production shipping switch (T-116) |
| Questions on PPN and faktur (`docs/legal/README.md` section 5) | Accountant | Certainty, not the software |
| Retention periods for logs, clicks, callbacks and audit (Q-11), whether erasures get a journal outside the database (T-33) | Owner or adviser | Purge jobs stay off |
| AutoLaris payment-only facts | Provider | The gateway only, postponed (D-79) |

## Standing rules

Local only: no deploy, no DNS, no live provider call, no real secret. No commit or push unless the owner asks (asked on 2026-11-16 for the current work: pull requests into `main`, merged after green CI). Mengantar and AutoLaris are fake adapters. Known and accepted by the owner: the Mengantar Partner Secret pasted in chat on 2026-10-27 is not rotated, and the repository is public.
