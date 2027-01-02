# Bukalaris — status

Updated: 2027-01-02. `main` is at `git log -1 origin/main`; migrations up to `0078`. Repository PUBLIC on GitHub. **Online since 2026-12-31 at https://bukalaris.com, with one operator and no store yet.**

**Checkpoint 2027-01-02 (all development is on `main`; work continues on another device)**

- Merged after #100: #101 to #118. The last three: U8 buyer findings (#117), the step-up limiter repair (#118) and the public landing pages (#116, T-243).
- **Landing pages are merged but not yet approved by the owner.** The first version was rejected with geraiexpress.com named as the level to reach; the rework follows that (`docs/design/PUBLIC-SITE.md`). The owner judges it on staging before any production deploy.
- Production: not deployed in this work; a merge does not deploy. Staging (`stag-on.bukalaris.com`, demo data, no password; the Owner console and the dev mailbox need the secret link) runs the same code as `main`.

**Next tasks, in this order**

1. Owner: look at the public pages on staging (phone and desktop). Changes get their own PR. Known: `/fitur` is about 4,400 px high at 390 (aim 4,200); hero characters are generated art.
2. Owner: try cash on delivery, bank transfer, cancelling and the voucher on a phone.
3. One production deploy, asked first: `docs/reviews/2026-12-31-production-go-no-go.md`, including its open answers.
4. Then the list under "Resume here" below and the open-task index in `docs/TASKS.md` (T-241 against a fake and switched off, the rest of T-235, T-59 and older items).

Waiting for the owner, not started: any clean-up of old worktrees, build caches and previous staging folders.

**Continue on another device**

1. `git clone git@github.com:ongkipro/bukalaris.git && cd bukalaris` (or `git pull` on an existing clone of `main`).
2. Node 24, pnpm (version in `package.json`), Docker. Then the commands in `AGENTS.md` "Commands": `pnpm install`, `docker compose up -d db`, copy `.env.example` to `.env`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev`.
3. Not in the repository, move by a private channel when needed: server and deploy access, application secrets, backup key and private partner notes. Local development needs none of them.
4. The staging demo data (optional): someone with server access runs `STAGING_SSH=user@host scripts/staging-data.sh export`, and hands the bundle over privately; the receiver runs `docker compose up -d db` and `scripts/staging-data.sh load <bundle>`, without server access.
5. Read first: this file, `docs/TASKS.md` (open-task index), `BUILD-LOG.md` (end), `CODEMAP.md`.

**Merged with #95 (`223e6e83`, 2026-12-30):** T-211 to T-217: encrypted offsite backup, flash price and video on landing pages, quantity price (migration `0068`), the gaps of a page-by-page audit, and a checkout with less text and no affiliate code (D-113), and a phone view with a bottom bar and a sticky order button (D-114), and landing pages without a FAQ (D-115). Checks are in `BUILD-LOG.md` 2026-12-29. The owner confirmed D-112 (quantity price) on 2026-12-29.

**Merged with #96 (`d07b704b`, 2026-12-30):** T-218 to T-221: three storefront themes with their own settings (D-116, migration `0069`), testimonials with photos, shipping quotes with fewer provider calls, and an audit of orders, settings, invoices, roles and the Owner console with its repairs. Checks are in `BUILD-LOG.md` 2026-12-30.

**Merged with #97 (`0bd70434`, 2026-12-30):** T-222: "Ubah pesanan" for an order nobody confirmed, paid or booked (D-117, migration `0070`), the faktur register by month and one rule for the month of subscription income (D-118, migration `0071`), an invoice CSV that equals the invoice, a notice when a person is moved to another store, and repairs of the theme screens. The owner confirmed D-117 and the month rule of D-118. Checks are in `BUILD-LOG.md` 2026-12-30.

**Merged with #98 (`6a43b27e`, 2026-12-31):** staging for the server, two tests that depended on the clock, and the record of the first deploy.

**Merged with #99 (`fdd2666f`, 2026-12-31):** the logo and favicon (T-223, D-119), places for a custom theme of one store (T-224, D-120, migration `0072`), one set of measures for both consoles (T-225), and stage U1 of the review of every surface: the storefront (T-226, `docs/design/UX-PROGRAM.md`). All eight CI checks passed. Production still runs `0bd70434` without them.

**Merged with #100 (`81154b38`, 2026-12-31):** stages U2 to U6 of T-226 (catalogue and pages, orders, money and settings of Seller Admin, Owner console, buyer pages and Affiliate Portal), six demo stores with their own theme and content, a drive through every main flow with its repairs, Indonesian store addresses (T-227, D-121), pages at the root of a store with a blog (T-228, D-122, migration `0073`), and one look with everyday words for every mail (T-229, D-123). The home page of bukalaris.com is something visitors can try: a shop with their own name, one COD order from checkout to money, and the three themes (T-230). Staging has short demo logins (`docs/DEMO.md` "Quick logins"). Not on production.

**Merged with #101 (`f6125599`, 2026-12-31):** TASKS, ADRs and this file match what runs in production; documents only.

**Merged with #102 (`4f104310`, 2027-01-01):** a buyer cancels before the seller confirms and gets the voucher use back (T-231, D-124, migration `0074`), eight repairs of a bug sweep (T-232), a mail that outlives a spent quota (T-233), a message after a failed delivery (T-234), and D-127 to D-131.

**Merged with #103 to #105 (2027-01-01):** stage U7, every page looked at once more (T-236), and courier and payment in checkout stay a pair that can be ordered (T-237).

**Merged with #106 to #108 (2027-01-01):** cash on delivery that never changes by itself (D-132), a cancelled order that gives its flash sale quota back (T-238, D-133, migration `0075`), and no store registered with the courier aggregator by itself (T-239, migration `0076`). All three are on staging and were tried there.

**Resume point (Round 4, 2027-01-01).** The old Partner code left the repository (T-240, #109). A store can ask for a Mengantar account: part 1 (database, services, worker) works against a fake only and is switched off (T-241, ADR-0018, migration `0077`); part 2, the screens and the switch (D-135, migration `0078`), is merged (#112), reviewed once and repaired; the switch is off. For production, in order: (1) the owner tries cash on delivery, bank transfer, cancelling and the voucher on a phone; (2) one production deploy, asked first: `docs/reviews/2026-12-31-production-go-no-go.md`; (3) the owner's answers of that sheet. New findings go to `docs/TASKS.md` (T-235). Production still runs `0bd70434`.

**Production, prepared on 2026-12-24:** the server with Coolify, PostgreSQL 17 without a public port (five roles; 50 migrations then, 72 since the first deploy), hourly backups on the server with a proven restore and an encrypted copy outside it since 2026-12-31, the application's settings, and the sender domain for mail (D-106). Procedure and order: `docs/DEPLOY-COOLIFY.md`.

**Review of T-204 to T-209:** two independent passes on 2026-12-26; findings and what was not covered are under T-209 in `docs/TASKS.md`. The owner confirmed D-110.

**Checks:** all eight CI checks passed on #99 to #102 before their merges.

**Payment at launch:** bank transfer, confirmed by the owner on 2026-12-28; the gateway stays off (D-79).

**Deploys:** the server's automatic deploy is off, so a merge to `main` does not deploy; a deploy is started by hand after the owner approves it. Production runs `0bd70434` (#97) since 2026-12-31 with all 72 migrations. A backup from just before is on the server.

**Live:** proxied DNS for both zones, Origin CA certificates (to 2041-12-26), Full (strict), HTTPS only, TLS 1.2 or newer. The probe passed 30 of 30 from outside, and the server's address does not answer directly. Stores live on `<slug>.bukalaris.id`; the apex and `www` of `bukalaris.id` go to `bukalaris.com`; `cname.bukalaris.id` exists for sellers' own domains, which stay off until the worker's token, the second proxy rule and `CUSTOM_DOMAIN_PROVIDER` are set (T-15); the fallback origin on Cloudflare is active. Staging on demo data: `stag-on.bukalaris.com`, at `81154b38` (#100) with fresh demo data, behind a password (`docs/DEPLOY-COOLIFY.md` "Staging").
1. The first operator has signed in, so mail to a real inbox is proven. Waits for the owner: the address of a third operator. The second and third are created in one run: with two holders the command refuses, and a sensitive permission takes three people (D-85).
2. Waits for the owner: whether Workers Paid is active on the Cloudflare account of `bukalaris.com`; without it mail reaches verified addresses only.
3. Waits for the owner: an end date for the zone token `CLOUDFLARE_BUKALARIS_API_TOKEN` (local secrets file, never in Coolify), or its removal after the DNS step; the server also asks for a restart, which stops another live service on it for a moment.

**Resume here:** step 10 of "First public deploy" in `docs/DEPLOY-COOLIFY.md` (the second and third operator; the first signed in with a real mail), then "Opening the first store" in `docs/RUNBOOK.md`. HSTS stays off until sign-in has been used for some days. Load balancing, spare server and crawlers: "One server, and what a second one needs".

**Before the first store:** the console staff accounts, the adviser review of the seller terms, and a live proof of a Mengantar booking.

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
| D-31 | Recommended defaults accepted; bank transfer to the seller's own account added. Owner answers: the Partner path stays closed (superseded by D-134); the repository stays public for now; both domains are registered (owner statement); the AutoLaris payment-only profile is requested by hand per seller | DECISIONS |
| D-32 | Clarifications accepted: Bukalaris is a written record of platform transactions and reconciles nothing; shipping money is between seller and Mengantar; Mengantar is the only, locked aggregator on a new dedicated account with parcel sync; the buyer uploads a proof of transfer; affiliate links live on the store host | DECISIONS |
| D-33 | AutoLaris needs no IP allow-list (owner statement, payment gateway only); proof files kept 90 days after the order closes; the seller is responsible for buyer data in its own provider accounts (working position); starting rate limits for the new actions | DECISIONS, doc 16 |

## Next

1. The live steps of "Resume here" above.
2. Then `docs/RUNBOOK.md` "Opening the first store" with the first invited store.

Later work and what each waits for: the open-task index in `docs/TASKS.md` and `docs/design/DASHBOARD-NEEDS.md` section 7. Two major upgrades wait on purpose: postgres.js 4 (until a stable Drizzle supports it) and TypeScript 7 (until typescript-eslint does).

## Open items that need a person

| Item | Who | Blocks |
|---|---|---|
| Workers Paid; the address of a third operator (the second and third are created in one run) | Owner | Mail to addresses that are not verified; every step that needs a second or third person |
| Two more copies of the offline key of the offsite backup, away from the owner's computer (the hourly job runs since 2026-12-31) (`docs/RUNBOOK.md` "Offsite copy") | Owner | The first real store (D-19) |
| Names of the three console people, and of who leads when data leaks | Owner | Opening a store |
| Subscription bank account, NPWP, address and PKP date (`/admin/settings`) | Owner | The first subscription payment and faktur |
| Seller terms v2, privacy position of D-33, affiliate terms | Privacy or legal adviser | Production shipping switch (T-116) |
| Questions on PPN and faktur (`docs/legal/README.md` section 5) | Accountant | Certainty, not the software |
| Retention periods for logs, clicks, callbacks and audit (Q-11), whether erasures get a journal outside the database (T-33) | Owner or adviser | Purge jobs stay off |
| AutoLaris payment-only facts | Provider | The gateway only, postponed (D-79) |

## Standing rules

No deploy, DNS change, live provider call or real secret without the owner's approval for that step; daily work is local. No commit or push unless the owner asks (asked on 2026-11-16 for the current work: pull requests into `main`, merged after green CI). Mengantar and AutoLaris are fake adapters. Known and accepted by the owner: the repository is public.
