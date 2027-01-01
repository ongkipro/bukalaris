# Production: go or no-go (2026-12-31)

For the owner. Checked on 2026-12-31 at night, read only; part A brought up to date on 2027-01-01. Nothing here is an approval: a deploy, a live call, a token, an account or a restart still needs a yes for that step.

**Recommendation: go for one deploy, no-go for the first store.** Deploy once after the owner tried the checkout on staging. Rounds 3 and 4 are merged (#101 to #110). It had two independent reviews; the last repair after them, the guard on voucher counters, had none, and the owner accepted that. In Round 4 the flash sale quota (#108), the end of automatic registration (#107) and the request for a Mengantar account (#110) were reviewed; the repairs of their last pass were not, and the owner accepted that too. The request for an account is switched off and has a fake behind it only. No store exists in production, so the risk of that deploy is small. The first store waits for part B.

"Not verifiable from here" means that only the owner or a provider can see it.

## A. The deploy

| # | Item | State now | Recommendation | Who | Step | Check that closes it |
|---|---|---|---|---|---|---|
| A1 | Production is behind `main` | Verified: production runs `0bd70434` with 72 migrations, 0 stores and 1 operator; web, worker and cleanup are up | One deploy of `main` with everything of Rounds 3 and 4, not two | Owner says yes for the commit | Answer in one line (below) | 78 migrations in the database, `/api/ready` 200, probe 30 of 30 |
| A2 | Migrations `0072` to `0077` | Verified on copies with data (up to 626 orders): they add and widen, no amount changed; `0076` also closes shipping accounts that still waited for a registration (none can exist in production without a store). The old version was not run against the new schema | Backup, then the migrate job, then web and worker | Agent, after A1 | — | The dump opens with `pg_restore --list`; `migrate` ends with 0 |
| A3 | Checkout on staging | Rounds 3 and 4 are on staging, up to #109 (`66d65ad7`), tried at 390 px: COD order with a voucher, cancellation, voucher used again, bank transfer. The result for #110 is noted on that PR | The owner tries it once on a phone before the deploy | Owner | — | COD order, bank transfer, cancellation by the buyer and a voucher used again, all on `stag-on` |
| A4 | Way back | The schema can stay. Without stores nothing else is needed; with stores the old version breaks custom themes, blog links and the Indonesian addresses | Go back only while there is no store; afterwards repair forward | Agent | — | — |

## B. The first store, in the order in which it blocks

| # | Item | State now | Recommendation | Who | Step | Check that closes it |
|---|---|---|---|---|---|---|
| B1 | Two more operators (D-85) | Verified: one exists | Create both in one run. One at a time does not work: a sensitive permission takes three people | Owner, then agent | Send two e-mail addresses, outside the repository | Three accounts with two-factor on `/admin/staff`, two holders for each sensitive permission |
| B2 | Workers Paid | Not verifiable from here | Switch it on. Without it no seller or buyer receives a mail | Owner | Cloudflare, Workers & Pages, Plans; and read the daily e-mail quota under Manage account, Limits | A mail reaches an address that is not verified |
| B3 | Mail identity | Verified in DNS: SPF for the bounce name, a DKIM key, DMARC `p=reject`. The headers of a received mail were not read | Keep `p=reject`; read one mail | Operator | Open one mail of Bukalaris, "show original" | SPF or DKIM, and DMARC, say `pass` |
| B4 | Seller terms v2 | Open: no review recorded | Have the terms, the privacy text and the return rules read in one go. Ask who owes the buyer the two working days for a complaint (PP 80/2019 article 69) | Owner, adviser | Send the adviser `docs/legal/` | The review is recorded on `/admin/settings` |
| B5 | Date of the legal pages | Verified: `/syarat-ketentuan` shows a sentence where the date belongs | Use the day of the first store, not today: until then nobody buys | Owner | Name the day with B4 | The page shows a date |
| B6 | One live Mengantar booking | Open; never done | One parcel between two addresses of our own, cancelled after the waybill came back | Owner approves; a seller key is needed | Approve one booking with its cost | Waybill and status return, the cancellation is accepted |
| B7 | Copies of the backup key | Open. One copy, on the owner's computer. If it is lost, the copies outside the server cannot be opened | Two more places before the first store | Owner | Copy the key file to a password manager and to a stick that stays elsewhere | The owner names both places |
| B8 | Who leads when data leaks, and who gets alarms | Open; today nobody is told when the site stops | The owner leads; an outside monitor mails all three operators | Owner, agent | Name the person; approve one free monitor | A test alarm arrives |
| B9 | Zone token on the owner's computer | Open; not verifiable whether it still works | Remove it once `cname.bukalaris.id` and the mail records need no more change, at the latest at the first store | Owner | Cloudflare, My Profile, API Tokens, delete the zone token | A call with it is refused |
| B10 | Server restart | Verified: the system asks for one. It stops every service on the server for some minutes | Do it at night, right after the deploy of part A has proven itself, before the first store | Owner names the hour | Answer in one line | All services healthy again, probe 30 of 30 |

Not needed for the first store: bank account for subscriptions, NPWP, address and PKP date (before the first trial ends), affiliate terms (before a store opens the programme), HSTS, sellers' own domains.

## C. Decisions of the TASKS and ADR pass

On the owner's instruction of the same night the reversible ones were taken: C1 is built (D-127), C2 has its test (D-128), C5 is accepted (D-130), C8 is built (D-129), C9 and C10 stay as recommended. **Still open: C3, C4 and C6 (privacy, or an outside person) and C7 (its own deploy).** What was built is merged, not in production.

| # | Question | Recommendation | Reason |
|---|---|---|---|
| C1 | T-46: may a store with an unpaid subscription stop a running promotion? | Yes: stop, but not start or change | Otherwise a store that is behind keeps giving discounts it cannot end |
| C2 | T-19, IAM-11: a sales channel is revoked; may a cart it handed off still be ordered? | Yes, until the cart expires | The buyer did nothing wrong, and price and stock are checked again at checkout |
| C3 | Q-11: how long are logs, clicks, callbacks and audit rows kept? | Logs, clicks and callbacks 90 days, audit 5 years; the adviser confirms with B4 | Long enough for a dispute, and less personal data to lose. The numbers are a proposal, not a legal minimum |
| C4 | T-33: a journal of erasures outside the database? | Yes, a small one beside the offsite backup | A restored backup would bring erased people back |
| C5 | ADR-0001 to 0003 still say Proposed | Accept them | The code has followed them for months |
| C6 | ADR-0004 asks for a review before sign-in is public; none is recorded | One outside review of sign-in and recovery before the first store | Sign-in is already public; no seller uses it yet |
| C7 | T-59: take the broad database rights away from the platform role | Yes, as its own deploy a week after part A | The new version must run everywhere first, and one risk at a time is easier to undo |
| C8 | How long may emergency access last? | At most 60 minutes | Long enough to repair, short enough not to be forgotten |
| C9 | May a buyer find a lost order with its number and phone? | Not at launch | It widens who can read an order; the seller can send the link again |
| C10 | T-10, T-135 and T-66 were closed or deferred on an agent's judgement | Leave it so | Later redesigns replaced the first two; T-66 has no use without T-121 |

## Noise in the working tree

Browser tests rewrote the pictures in `docs/evidence/**`. They are not part of any commit of Round 3. Restoring them is the owner's choice; recommended: restore them, because nothing reads the new ones.

## Jawab satu baris per nomor

1. Deploy satu kali sesudah kamu coba di staging: ya / tunda?
2. Dua email operator baru: (kirim lewat jalur pribadi, bukan repo)
3. Workers Paid sudah aktif: ya / belum? Kuota email hariannya berapa?
4. Syarat penjual dikirim ke penasihat hukum: tanggal berapa?
5. Tanggal berlaku halaman legal = hari toko pertama buka: setuju?
6. Satu booking Mengantar sungguhan lalu dibatalkan: setuju? Pakai akun siapa?
7. Dua tempat simpan kunci backup: di mana?
8. Penanggung jawab kalau data bocor: Gus Ongki sendiri?
9. Token zona Cloudflare dihapus sesudah urusan DNS selesai: setuju?
10. Restart server: malam apa, jam berapa?
11. C3, C4, C6 dan C7 ikut rekomendasi, atau ada yang beda? (C1, C2, C5, C8, C9 dan C10 sudah dijalankan; bilang kalau mau dibalik)
12. Gambar `docs/evidence` dikembalikan ke versi lama: ya / biarkan?
13. Kuota flash sale ikut kembali kalau pesanan dibatalkan (T-235 nomor 10): ya / tetap hangus?
