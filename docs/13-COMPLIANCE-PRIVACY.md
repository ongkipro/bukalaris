# Bukalaris Privacy and Compliance Applicability

This is an engineering applicability map, not legal, tax, payment, or privacy
advice. `JUR-ID-1` is a candidate Indonesia review based on the official UU
27/2022 entry recorded in `CONTEXT-RECORD.md`. A qualified privacy/legal owner
decides applicability. Bukalaris is an online-store platform whose sellers run
their own stores; for the startup phase the applicability of UU PDP, PP 80/2019
and PSE registration stays UNVERIFIED and is an advisor item, not a startup
blocker (ADR-0011, ADR-0012). Privacy engineering controls in this document
(masking, audit, access purpose) are not relaxed.

## PRIV-1 — Data inventory before implementation

> **Direction change (D-27 to D-39, 2026-11-14, ADR-0013 to ADR-0016):** implemented locally on `main` across T-104 to T-117 (fake provider adapters; nothing is deployed). Each store connects its own Mengantar and AutoLaris account, and buyer payments and COD cash go straight to the seller, so Bukalaris no longer holds buyer payment money or a seller balance for a `seller_owned` store; the only money it holds is its own subscription revenue. The affiliate programme is run by each seller, who pays commission outside Bukalaris; the affiliate privacy boundary (PRIV-2, PRIV-7) is unchanged. Digital products are delivered by seller-hosted access links; the platform stores no file. The rows marked D-27 to D-32 at the end of the table are the data classes these decisions add (implemented locally); the rows above them describe the earlier model and still apply where unchanged.

- Owner: Bukalaris privacy owner

| Data class | Purpose | Access | Status |
|---|---|---|---|
| Seller identity/contact | Onboarding, support, membership | Seller + limited platform roles | Proposed |
| Buyer contact/address | Checkout, delivery, support | Relevant store + limited platform roles | Proposed |
| Global buyer profile/identifiers/address book | Cross-seller buyer association and verified self-service | Platform-controlled; authenticated buyer only through own scope; seller cannot browse global profile | Proposed (PRIV-8, ADR-0010) |
| Order/payment references | Reconciliation, service, audit | Restricted finance/operations roles | Proposed |
| Affiliate account/contact | Platform affiliate approval and service | Own affiliate + restricted platform roles; never seller-owned | Proposed |
| Store tax data (`tax_identity`, subject `store`): perorangan or badan usaha, NPWP or NIK, registered name and address | Make the faktur pajak of the store's own subscription | Given by the owner of the store, who reads back kind and last four digits only; no staff, other store or affiliate. Opened only for the faktur list, by `tax.manage`, purpose `tax_filing_export`, a reason, an access event and an audit row. Sealed with AES-256-GCM (`tax_identity` keyring) | Implemented locally (T-202); PRIV-10 |
| Sender name of a subscription transfer (`subscription_transfer_claim.sender_name`, T-204) | Find the transfer in the bank statement | Given by the owner of the store, who reads it back; no staff. In the console only `billing.manage`, while the claim is open, purpose `transfer_check`, with an access event. Not in audit rows, events, mails or logs. Erased 90 days after the claim ended (retention class `transfer_claim_sender`, `cleanup.ts`), the period of a proof of transfer (D-33) | Implemented locally (T-204) |
| Affiliate click/attribution | Referral evidence and seller-funded commission | Platform processing; affiliate aggregate outcomes only | Proposed |
| Affiliate tax/bank identity, payout and earnings statements | Bank transfer audit; optional voluntary tax identity (startup), tax gate and withholding evidence (Phase 2, PRIV-10); earnings statements | Own submission/masked view + dedicated platform finance/tax roles | Proposed |
| Diagnostics/audit | Security and operations | Restricted operators | Proposed |
| Owner console records (DATA-14: cases and notes, support actions, status history, approvals, `personal_data_access_event`, break-glass grants, verification records, operator grant history) | Support, governance, audit | Owner console staff by capability only; no seller, affiliate or buyer access | Proposed (PRIV-9) |
| Issue reports and captured context (`issue_report`, "Lapor masalah") | Platform operations, function health | `ops.issues.manage`; scrubbed text and allowlisted technical context only; **no screenshots or attachments in Phase 1 (decided)**; a Phase 2 attachment option needs the PRIV-9 purpose rules, a PII warning, caps, scrubbing, finite retention and its own capability (UX-22) | Proposed |
| Buyer identity columns (`buyer_identifier.canonical_value`, `buyer_address.recipient_name`, `buyer_address.phone_canonical`, `buyer_address.address_text`) | Identity resolution, address book | Platform services and the own buyer only; never browsed by sellers or support | Proposed (PRIV-8) |
| Affiliate storefront profile (`affiliate_storefront` presentation fields) | Public promotion page | Own affiliate edits; public when published; suspension unpublishes (IAM-13) | Proposed |
| Shipping-account consent evidence (`shipping_account_consent.email_shown`) | Evidence of the registration text shown | Seller owner and audited operator | Proposed |
| Public report reporter contact (Phase 2, SF-13) | Report follow-up | Restricted; optional; finite retention OPEN; never fetched or shown to the reported seller by default (12-SECURITY SEC-21) | Proposed |
| Seller provider credentials: the store's own Mengantar API key, Mengantar Webhook Secret (T-115) and AutoLaris H2H API key, with `environment`, `key_id`, fingerprint, masked hint and last check result | Run quotes, bookings, tracking, webhook verification, payment instructions and status checks on the seller's own accounts | Entered, replaced or removed by the store owner (`integrations.manage` plus fresh step-up); never read back by anyone; opened only inside the server-side provider client; sealed with AES-256-GCM under the `shipping_credentials` and `payment_credentials` keyrings; never in a page, DTO, log, audit row or export (12-SECURITY SEC-26) | Implemented locally (D-27, ADR-0013; T-104, T-115) |
| Buyer proof of transfer for a `bank_transfer` order: up to three images uploaded by the buyer, which may show the buyer's name, bank and account number | Lets the seller match the transfer before confirming the payment by hand | The uploading buyer through the signed order-status page (`HTTP-34`) and the store's finance role (`HTTP-35`) only; private storage (`PRIVATE_MEDIA_DIR`) outside the public media route; deleted 90 days after the order closes (`JOB-02` `cleanup.ts`, Owner-configurable; D-33); the only buyer upload on the platform | Implemented locally (D-32, ADR-0013 section 10 decision 39; T-113) |
| Seller bank accounts for bank transfer: bank, account number, holder name, up to five per store | Destination shown to the buyer for a `bank_transfer` order | Listed and changed by the store owner (`integrations.manage` plus fresh step-up, audited); shown by design to the buyer of such an order on the confirmation and order-status pages and in the order e-mail; store-scoped | Implemented locally (D-31, ADR-0013 section 10; T-113) |
| Affiliate store membership and commission obligation: membership state per store, frozen base, rate and commission per attributed order, obligation state | Seller approval of applicants; the shared seller and affiliate statement | The store (Seller Admin `SC-30`) and the own affiliate (`AF-01`) read the same per-store figures; the affiliate sees no buyer name, phone, e-mail, address or order number (PRIV-2, PRIV-7 unchanged) | Implemented locally (D-29, ADR-0015 decisions 1, 4 and 6; T-108..T-110) |
| Affiliate bank details (`affiliate_bank_account`) | Let the paying seller transfer commission outside Bukalaris | Stored on the platform; shown unmasked only to a seller owner (`affiliate.payments.manage`, audited) while the store owes a `payable` commission; masked everywhere else; changed by affiliate on `AF-06` with TOTP step-up (`RL-AFF-STEPUP`); no platform payout uses them (ADR-0015 decision 9, former OPEN-A4) | Implemented locally (D-29, D-31, D-39; T-109, T-110) |
| Affiliate payment record (`affiliate_payment`, `affiliate_payment_item`, `affiliate_payment_response`, `affiliate_correction`): amount, date, method, covered commissions, and bank transaction data typed by the seller (banks, payer account name, masked receiving account, transaction reference, date and time) | Evidence that the seller paid; affiliate confirmation or dispute | The paying store and the paid affiliate; immutable, corrected only by a reversing record or append-only correction. No file is uploaded (owner, 2026-11-15, D-32 C-A2, ADR-0015 decision 5). Retention of the record is OPEN for the privacy owner | Implemented locally (D-29, D-32; T-109, T-110) |
| Buyer e-mail on a digital order | The order-status link, through which a digital purchase is reached, is sent there | Same access as buyer contact today (the store's order screens; mail recipient). Optional for a physical-only order, required when the order has a digital line (ADR-0016 decision 8) | Implemented locally (D-30; T-111) |
| Digital access grants (`digital_grant`, `product_access_item`, `product_access_note`): store, order line, the order's platform buyer identity (ADR-0010), state, optional expiry | Single source of who may see a product's access links and access note | The store (`orders.fulfill` to extend or revoke, audited); the buyer only through the signed order-status page (`resolveOrderDigitalGrants`); revoked when the order is redacted (T-112); the access links and note themselves are seller content and never appear in storefront HTML, the Storefront API, feeds, e-mails or logs (12-SECURITY SEC-27) | Implemented locally (D-30, ADR-0016 section 4; T-112) |
| Store visit totals (`store_traffic_daily`, `product_traffic_daily`, `landing_traffic_daily`; one source word on `cart.source` and `order.source`, the store's own landing page on `cart.landing_page_id` and `order.landing_page_id`): counts per store, day, source and device class, and per product and day, and per landing page and day | Show the seller how many visits, product views and carts led to orders | The store's Seller Admin. Not personal data as stored: no visitor id, IP address, browser string, referrer or page address; of a landing page only the store's own id of it; the address feeds only the shared rate limit and the browser string only the device class. The visit itself lives in the buyer's own tab (`sessionStorage`) and ends with it; `bl_from` is a one-minute cookie holding the word `affiliate` | Implemented locally (T-180, T-204, D-96) |
| Platform notices (`platform_notice`; cookie `bl_notice_away`, path `/seller`, 30 days) (T-191) | Tell every seller about maintenance or a change | Plain text by an operator, the same for every store, no buyer or store data. The cookie holds only the ids of notices put away in that browser |

Retention, deletion, rights request, legal basis, processor list, storage,
backup, support-access locations, and cross-border transfer status are Unknown.
They must be recorded before production data processing; absent evidence is not
permission to keep data indefinitely.

Classification rule: the inventory and the export/redaction scans are driven by
the table registry of the ADR-0005 amendment with an explicit class per column
(`email`, `name`, `phone`, `address`, `bank`, `tax_identity`, `network`,
`free_text`, or none), not by column-name heuristics, which miss
`canonical_value` and `recipient_name`. A table or column without a declared
class fails the test. `personal_data_access_event.field_class` includes `email`
and `name` (DATA-14).

### Buyer personal-data inventory (implemented, T-43 / SEC-19)

Engineering inventory of every column that holds or can hold buyer personal
data, as of M2 wave 4. It is mirrored by `BUYER_DATA_INVENTORY` in
`packages/db/src/seller/commerce/privacy.ts`; `packages/db/test/privacy.test.ts` scans the
Drizzle schema for columns named like phone/email/address/ip/user-agent/click
ids and fails when one is missing from the code inventory or from this table.
"Redaction" is the owner action on `/seller/privacy` (capability
`privacy.manage`, owners only) and the retention job in `cleanup.ts`
(`BUYER_DATA_RETENTION_DAYS`, unset = disabled). Redaction writes the fixed
placeholder `[dihapus]`, never deletes an order, and leaves amounts, lines,
statuses, courier/route and catalog snapshots intact (financial record). This
is a mechanism, not a statement of UU PDP compliance; the privacy owner decides
retention periods (Q-11) and when a request is honoured.

| Field | Table.column | Purpose | Where shown | Retention today | Redaction behaviour |
|---|---|---|---|---|---|
| Buyer name | `order.buyer_name` | delivery label, seller contact, mail salutation | Seller orders list + detail, buyer status page `/o/<token>`, order mails | indefinite | overwritten with `[dihapus]` |
| Buyer phone | `order.buyer_phone` | COD confirmation call, courier contact, repeat-buyer risk signal | Seller order detail (`tel:` link) | indefinite | overwritten with `[dihapus]`; no longer matches any risk/lookup query |
| Buyer e-mail | `order.buyer_email` | optional order notifications (T-36) | Seller order detail; mail recipient | indefinite | set to NULL |
| Shipping address | `order.shipping_address` | delivery, address-completeness risk signal | Seller order detail, buyer status page | indefinite | overwritten with `[dihapus]` |
| Meta click ids | `order_signal_context.fbp`, `order_signal_context.fbc` | match a delayed (prepaid) Purchase signal | never shown | 30 days (cleanup `purgeSignalContext`) | row deleted |
| TikTok click ids | `order_signal_context.ttclid`, `order_signal_context.ttp` | same | never shown | 30 days | row deleted |
| Google click ids | `order_signal_context.gclid`, `order_signal_context.gbraid`, `order_signal_context.wbraid` | same | never shown | 30 days | row deleted |
| UTM parameters | `order_signal_context.utm` | attribution context | never shown | 30 days | row deleted |
| Client IP, user agent | `order_signal_context.client_ip`, `order_signal_context.user_agent` | signal matching quality | never shown | 30 days | row deleted |
| Signal event user block | `signal_event.payload` (`user`: hashed phone/name, raw click ids, IP, UA) | server-side ad conversion delivery | never shown (health counts only) | `user` stripped after 30 days | `user` key removed for the order's events; value/contents stay |
| Shipment tracking text | `shipment.tracking_history` (jsonb: provider lines `{at, desc}`, last 50), `shipment.provider_status`, `shipment.last_error` (T-47) | tracking timeline and failure message of the booked parcel; the provider's free text can carry receiver names or address fragments | Seller order detail, buyer status page `/o/<token>` (timeline text) | with the order (indefinite) | each line's `desc` replaced by `[dihapus]` (the timestamp `at` stays), `last_error` replaced by `[dihapus]` when present, `provider_status` kept while it is a category the courier documentation names (e.g. `ON DELIVERY`; T-147, D-71) and replaced otherwise, upper-case free text such as `DITERIMA OLEH <NAMA>` included; status, resi, courier, amounts and every timestamp stay; a later tracking poll of a redacted order stores its lines already stripped, and so does a booking answered after the redaction (its status kept as a documented category only, its error as `[dihapus]`; T-142, T-147); a retried booking's job error (`job.last_error`, the worker's log line) carries the HTTP status only, never the courier's text (T-142 review) |
| Checkout session contact | `checkout_session.buyer_name`, `checkout_session.buyer_phone`, `checkout_session.buyer_email`, `checkout_session.shipping_address` (T-45, PR-25) | what the buyer typed into hosted checkout before ordering, kept for seller follow-up (WhatsApp recovery) under the notice on the checkout form; nothing is captured before a field has a value, never sent as an ad event | Seller Admin `/seller/customers/carts` (SC-26, owner and staff) | 30 days from creation (`cleanup.ts` purge); a completed order empties the session's copy | overwritten with `[dihapus]` (name, phone, address) and NULL (e-mail) by the order redaction (sessions matching the order's cart, phone or e-mail) and by the session-only redaction on `/seller/privacy`; exported by phone or e-mail match |
| Product review | `product_review.buyer_name` (shortened to the first name and an initial when written), `product_review.body`, `product_review.reply` (T-170) | the buyer's own review of a received product and the seller's answer, which may name the buyer | public product page while the seller shows it, Seller reviews list, buyer status page | indefinite | name set to NULL, text emptied, answer removed; the rating stays and counts without a name; no new review or answer on a redacted order |
| Store notes | `order_note.body` (T-191) | free text a store member writes about an order or its buyer, for colleagues | Seller order detail and customer page (`orders.read`); never the buyer, a mail, the order CSV or the audit log, which names the note id only | indefinite | the notes on the order are deleted by the seller's erasure, the retention job and the restore replay; a customer note hangs on one order and goes with that order; no new note on a redacted order. The buyer export holds the text, without the author |
| Seller domain | `store_domain.host`, `store_domain.created_by` (T-15) | the web address a seller connects, which may carry a person's name; sent to Cloudflare to issue its certificate | Seller Admin (owner), Owner console SA-19 (`tenants.manage`); public once connected | indefinite: a removed claim stays, so a later claim by another store must prove the domain again | not buyer data; not touched by order erasure |
| Notification recipient | `order_notification.to_email` | at-most-once mail per order/event/address, and per refund for a refund mail (T-138) | never shown | indefinite | buyer rows overwritten with `[dihapus]`; seller (owner) rows kept; the worker reads the order under a share lock and every redaction locks the order first, so a mail it records while a redaction runs is either overwritten by it or finds no address (T-141) |
| Mail recipient | `mail_outbox.to_email` | dev-only mail sink (no provider yet) | dev outbox viewer | indefinite | buyer copies overwritten with `[dihapus]`; owner copies keep their address |
| Mail bodies | `mail_outbox.text_body`, `mail_outbox.html_body` | rendered order mail (names the buyer, lists the order) | dev outbox viewer | indefinite | body replaced by `[dihapus]`, HTML set to NULL, for every copy about the order |
| Rate-limit key | `rate_limit.key` (`order:phone:<keyed fingerprint>` since T-57, `order:ip:<keyed fingerprint>` since T-132) | checkout abuse counters (T-30) | never shown | windows swept after 1 day by cleanup | not touched (expires); the phone and IP parts are HMACs under `KEYRING_BUYER_FINGERPRINT`, never the number or the address (T-57, T-132, D-62) |
| Voucher buyer usage | `discount_buyer_usage.phone_fingerprint` | per-buyer voucher cap (T-46): `<key_id>.<HMAC-SHA256>` of the canonical phone under `KEYRING_BUYER_FINGERPRINT`, purpose `promotion.buyer_usage` | seller never reads it (the store sees only the voucher's total `used_count`) | with the voucher row (no purge class: an expired voucher keeps its counters so a code cannot be reused) | not touched by seller redaction; it is a keyed fingerprint, never the number, and cannot be reversed without the key ring |
| Status note | `order_status_history.note` | tracking number / seller reason | Seller order detail | indefinite | not touched — free text; sellers must not type buyer data into reasons |
| Own waybill end | `order_own_waybill_end.reason` (T-193) | why the owner ended an order shipped with an own waybill; repeated in the status note, never in the audit reason | Seller order detail | indefinite | not touched — same rule |
| COD payout note | `order_cod_payout.courier_ref`, `order_cod_payout.reason` (T-204) | the courier's name for a payout; why the store took a note back; neither is in the audit reason | Seller order detail and COD list (owner) | indefinite | not touched — same rule |
| Stock reason | `stock_adjustment.reason` | restock/adjustment reason (`… #<order>: <reason>`) | Seller inventory | indefinite | not touched — same rule |
| Audit reason | `audit_log.reason` | redaction/export audit (`privacy.redact`, `privacy.redact_sessions`, `privacy.export`, `order.export`, `customer.export`, `income.export`, `inventory.export`; `privacy.redact_replay` after a restore, T-33, D-52) | Owner console | indefinite | holds order ids, internal checkout-session ids, counts, the list filter and a hashed lookup key only; never the raw phone/e-mail |
| Seller account e-mail | `user.email`, `user.email_verified` | seller/operator sign-in | Seller members, Owner console | account lifetime | seller data, outside buyer redaction |
| Seller session IP/UA | `session.ip_address`, `session.user_agent` | Better Auth sessions | account security page | session lifetime | seller data |
| Store WhatsApp | `store.whatsapp` | storefront contact | storefront | store lifetime | seller data |
| Store public address and e-mail (T-182) | `store.public_address`, `store.public_email` | storefront contact, optional; typed for publication, never copied from the pickup address or a login e-mail | storefront | store lifetime | seller data |
| Invitation e-mail | `store_invitation.email` | member invitation | Seller members | invitation lifetime | seller data |
| Pickup address | `store_pickup_area.address_text` | courier pickup | Seller shipping | store lifetime | seller data |
| Global buyer primary-phone reference | `buyer.primary_phone_identifier_id` | id of the buyer's anchoring phone identifier (a reference, not a value) | never shown | with the buyer | not personal data; see the identifier row below |
| Global buyer profile name | `buyer.display_name` | buyer-managed profile name (T-58); checkout never writes it | buyer portal only (T-58) | undecided: global deletion/closure is OPEN (ADR-0010) | not touched by seller redaction (platform data, handling `global`) |
| Global buyer identifier | `buyer_identifier.canonical_value` | canonical phone `628…` / e-mail used to associate checkouts (T-57); sensitive restricted data, never a public lookup key | own buyer only under RLS (T-58 portal); no seller, affiliate or platform-login table access | undecided: recycling/deletion OPEN | not touched by seller redaction; a seller-redacted order snapshot is never resurrected from it |
| Global buyer address book | `buyer_address.recipient_name`, `buyer_address.phone_canonical`, `buyer_address.address_text` | buyer-managed address book (T-58); checkout addresses stay order snapshots and are never copied here | own buyer only under RLS | undecided: deletion OPEN | not touched by seller redaction (platform data) |

Not in the table because they hold no personal data by construction: `job.payload`
(ids only, T-32), `system_log.fields` (allowlisted keys, T-23), `cart`/`cart_line`
(no buyer fields), `order_line` (catalog snapshot and amounts).

`shipment` (T-47) and `checkout_session` (T-45) are in the table above, in `BUYER_DATA_INVENTORY`, in the buyer export (`orders[].shipment`, `checkoutSessions`) and in redaction. The booking payload sent to
Mengantar still carries the buyer's name, phone and address; that is the provider's copy and outside this mechanism (processor list and retention are owner decisions, Q-11).

> **Working position (D-33, 2026-11-15, ADR-0013; built in T-116 as draft, 2026-11-23):** for a `seller_owned` store the provider account is the seller's. The seller is responsible for its store's buyer data, including the copy in its own Mengantar and AutoLaris accounts, and for the terms, retention and deletion at each provider. Bukalaris sends buyer data only on the seller's instruction with the seller's key and answers for the copy stored on the platform. A redaction here does not reach the provider's copy; the seller privacy screen (SC-24) and the versioned seller terms (`seller_terms_version`, SC-32) now state this. This stays marked as draft until a privacy/legal adviser review is recorded in `seller_terms_review` (`recordSellerTermsReview`), which gates the T-105 and T-106 production switches (Q-11 stays open).

Planned inventory additions (2026-10-26 specification pass):
- `payout.{bank_code,bank_account_number,bank_account_holder}` (PR-23, T-37): seller financial data (like `store_pickup_area`), retained as part of the platform financial audit record and excluded from buyer redaction.

Inventory additions delivered by D-27 to D-39 (implemented locally on `main`, T-104 to T-117):
- The legacy `payout` row above is unused for a store on seller-owned accounts: no payout is written for it (ADR-0013 section 8, T-107). The code and the row stay (D-31).
- `store_payment_account`, `store_shipping_sync` (T-115) and the `seller_owned` kind of `store_shipping_account` (T-104): sealed seller provider keys and webhook secret; seller data, never buyer data, excluded from buyer export and redaction.
- `store_mengantar_consent` (T-241, ADR-0018): name, verified login e-mail and phone of the store owner, exactly as shown when the owner asked for a Mengantar account, with the time and the text version. Append-only evidence; seller data, never buyer data, excluded from buyer export and redaction. The app role can read back who agreed and the e-mail, which the screen shows only to that owner (D-135); the name and the phone it cannot. **How long it is kept is not decided** (it goes with Q-11), so nothing deletes it yet.
- `store_bank_account` and `order_bank_transfer` (T-113): seller financial data shown to buyers of bank-transfer orders; `payment_proof` holds buyer-uploaded proof images stored in `PRIVATE_MEDIA_DIR` and purged after retention (`JOB-02`, `cleanup.ts`).
- `order.buyer_email` is required for an order with a digital line (T-111); its purpose, display and redaction rows above are otherwise unchanged.
- `digital_grant` (T-112) references the order line and platform buyer identity, not contact values; redacting an order revokes its active digital grants (implemented in T-112, `test/t112-digital-delivery.test.ts`).
- `affiliate_membership`, `affiliate_commission`, `affiliate_payment` and `affiliate_bank_account` (T-108..T-110): affiliate and seller financial data with no buyer contact data and no order number in any affiliate projection.

Redaction record: each redacted order gets one `order_redaction` row (store,
order, actor, `seller`/`retention`, override flag + reason) and each batch one
`audit_log` row `privacy.redact` with the counts; both are append-only for the
app role. Orders not yet completed/cancelled are refused unless the owner
confirms an override with a reason. Exports (`/seller/privacy/export`) are
generated on request, downloaded with `Content-Disposition: attachment` and
`Cache-Control: no-store`, never stored, and audited as `privacy.export` with a
hashed key. A buyer who never ordered is erased from the checkout sessions
alone (`redactCheckoutSessions`), audited as `privacy.redact_sessions` with the
same hashed key. Backups taken before an erasure still contain the data: a
restore must re-apply every erasure (PRIV-4). `packages/db/src/erasure-replay.ts`
does this with the redaction's own code for order redactions, session erasures
(matched again by the hashed key) and the checkout sessions the source holds
empty, refuses a source that does not match the restored copy or is older
than it (the two databases swapped), and
`scripts/db-restore-rehearsal.sh` runs and verifies it (T-33, D-52). Erasures
made after the restored dump exist only in the source database; when that
database is lost the run fails unless the loss is acknowledged, and where such
erasures should live instead is an open owner decision (T-33, `docs/RUNBOOK.md`
"Restore rehearsal").

## PRIV-2 — Buyer and affiliate boundary

> **Direction change (D-29, 2026-11-14, ADR-0015):** implemented locally on `main` (T-52, T-108 to T-110). The boundary itself is unchanged: one platform affiliate identity, and no buyer name, phone, e-mail, address or order number in anything an affiliate sees. What changes is the money wording: there is no platform wallet or payout; "own wallet/payout history" below becomes the affiliate's own commission lines and the per-store statement shared with the seller (`AF-01`/`SC-30`), and "opted-in stores" becomes stores where the affiliate holds an `active` membership. One new disclosure is added: the affiliate's bank details are shown unmasked only to the paying store's owner (`affiliate.payments.manage`, audited) while a commission is payable, and masked elsewhere (decision 9). The text below describes the superseded ADR-0009 wallet model where it mentions wallet/payouts.

- Status: Proposed (refined by owner decision 2026-10-27)
- Owner: Bukalaris privacy owner
- Source: PR-7, PR-28, PR-29; IAM-3, IAM-13; ADR-0009.
- Statement: Affiliate tracking uses a first-party opaque click reference and
  only the fields necessary to apply the approved attribution/commission policy.
  Affiliate accounts and tracking are platform-owned, not seller-owned.
  Affiliate reports expose own aggregate counts and commission amounts only,
  never buyer name, phone, email, address, payment information, order id/number,
  individual order history, raw clicks or cross-affiliate private data.
- Acceptance: An affiliate can see its own aggregate outcomes across opted-in
  stores and its own wallet/payout history without access to underlying orders.
  Buyer PII and order identifiers are absent from HTML, RSC/API responses and
  exports, not merely hidden by UI masking. A seller's own order operations
  retain their existing store scope; affiliate reporting adds no cross-store
  buyer access. Automatic buyer association under ADR-0010 grants no affiliate
  access and no buyer session; private history requires verified account binding.
- Constraints: PRIV-1, PRIV-4, PRIV-5, PRIV-6, PRIV-7, DATA-11, BILL-8.

Self-referral compares canonical buyer/affiliate phone values server-side via
the ADR-0010 buyer-identity contract (or canonical submitted order phone while
automatic identity sync is pending). It silently suppresses commission, never
rejects the order or reveals buyer/affiliate identity. Referral URLs and
handoff payloads contain no buyer profile, private order data, tax/bank details
or portal credentials. Role-based bank/phone masking occurs
in the data layer before serialization, including exports. Own wallet entries
may expose financial references to the affiliate's own payouts, but never their
underlying buyer order identifiers. Aggregate views must not provide drill-down
or raw exports that reconstruct an individual buyer/order; grouping granularity
and small-count disclosure controls require privacy-owner approval.

## PRIV-3 — Provider and telemetry minimization

> **Direction change (D-27, D-33, 2026-11-14, ADR-0013):** implemented locally on `main` (T-104 to T-106, T-115, T-116). Order data is sent to Mengantar and AutoLaris on the store's own provider accounts, under the seller's agreement with each provider; the platform's own AutoLaris account is used for subscription invoices only. The minimization rule below is unchanged. Under the D-33 item 3 working position implemented as draft in T-116 (`seller_terms_version` on `SC-32`, redaction notice on `SC-24`), the seller is responsible for its buyer data including the copies at its own Mengantar and AutoLaris accounts; adviser review (`seller_terms_review`) remains a gate before production switches turn on.

- Owner: Bukalaris privacy owner

Only data necessary for Mengantar/AutoLaris transaction processing is sent to
each provider under a reviewed contract. Telemetry receives no raw request body,
payment credential, token, or unnecessary delivery address. Provider terms and
data locations require current review before implementation.

## PRIV-4 — Data lifecycle and access requests

- Status: Proposed
- Owner: Bukalaris privacy owner
- Source: PR-2, PR-4, PR-7; PRIV-1, PRIV-2, PRIV-3.
- Statement: Before processing production personal data, approve a record for
  each class covering purpose, fields, accountable owner, lawful-basis review,
  access roles, storage/processor locations, retention trigger and duration,
  deletion/anonymization behavior, backup handling, and holds/exceptions.
- Acceptance: A verified request can be located across live data, exports,
  processors, caches, and backups without disclosing another person's records.
  Deletion and financial-record retention conflicts are escalated to the
  qualified owner rather than resolved by an engineer's legal assumption.

Store closure and buyer requests are separate workflows. Do not cascade-delete
paid orders merely because a seller account closes. Restrict stale exports and
expire download access. Restores must reapply deletion/restriction records so
previously removed personal data is not silently reintroduced: after a restore,
reapply the grant registry and every erasure and restriction record (order
redactions, buyer erasure, click purges, tax crypto-erasure) and verify both
before service resumes (12-SECURITY SEC-23).

## PRIV-5 — Analytics, notices, and incident ownership

- Status: Proposed
- Owner: Bukalaris privacy owner
- Source: PR-12, PR-13, NFR-4; PRIV-1, SEC-11.
- Statement: Keep functional checkout processing distinct from optional
  advertising/analytics disclosure. Document enabled trackers, event fields,
  destinations, retention, seller/platform responsibilities, and consent/notice
  requirements following qualified applicability review. A product content ID
  is not permission to transmit buyer identity or contact information.
- Acceptance: Where consent is required by the accepted policy, browser and
  server events honor that same state; absence/revocation suppresses optional
  disclosure. URL/query strings, logs, and ad payloads do not acquire unapproved
  order/contact data. Domain/theme/LP changes preserve the applicable policy.

Before launch, name an incident coordinator and privacy escalation contact.
Determine notification decisions and deadlines through qualified legal review
(an advisor item, not a startup blocker);
this document sets no statutory deadline or jurisdiction conclusion. The
operational incident process lives in 14-SLA-DISASTER-RECOVERY.md.

## PRIV-6 — Affiliate tax identity and platform withholding

> **Direction change (D-29, D-32, 2026-11-14, ADR-0015):** implemented locally on `main` (T-108 to T-110). Bukalaris pays no affiliate commission, so it withholds nothing: the T-53 payout tax hook, the 72-hour payout-destination hold and four-eyes payout approval do not apply to affiliate commission (decision 9), and tax withholding on commission is a non-goal of ADR-0015. The sentence "Sellers do not pay affiliates off-platform" is reversed: the seller pays the affiliate outside Bukalaris and records the payment (decision 5). The seller still obtains no affiliate tax identity through Seller Admin. Closed by D-32 (C-A5): affiliate tax-identity capture and monthly/annual earnings statements (PRIV-10, ADR-0012) are deferred to T-121. The text below describes the superseded ADR-0009 platform-payout model.

- Status: Proposed (refined 2026-10-27: policy-controlled, startup-phase relaxation)
- Owner: Bukalaris finance owner with qualified tax/privacy advisors
- Source: Owner decisions 2026-10-27; PR-28, PR-31, BILL-8, BILL-9, DATA-11, DATA-15, ADR-0009, ADR-0012.
- Statement: Tax identity collection and tax withholding are policy-controlled by
  `tax_setting` (DATA-15). Startup defaults: no tax identity is required for a
  payout (`tax_identity_required_for_payout` OFF), nothing is withheld
  (`withholding_enabled` OFF), and capture is voluntary, offered only when
  `identity_capture_enabled` is switched ON after the PRIV-10 notice is approved.
  The earlier owner wording (collect the applicable NPWP/KTP before the first
  payout; the platform acts as withholding agent; payout blocked until identity
  and an advisor-confirmed, versioned policy exist) is **superseded for the
  startup phase** and remains the Phase 2 behaviour that the platform owner (Owner console staff holding the tax activation capability) activates under
  the ADR-0012 criteria. Identity is never a condition of public catalog
  discovery. Sellers do not pay affiliates off-platform or obtain their tax
  identity through seller administration.
- Acceptance: With defaults, a payout without any tax identity proceeds with
  tax 0 and writes no tax computation. With `tax_identity_required_for_payout` ON,
  missing or unreviewed identity creates no payout debit or transfer. With
  withholding activated, missing identity, unconfirmed policy or policy/identity
  mismatch creates no payout debit or transfer, and every accepted payout
  preserves gross commission, taxable base, policy version/effective date,
  identity category, withholding amount and net transfer as an immutable
  `tax_computation` snapshot. Later identity, flag or policy edits cannot
  rewrite history.
- Constraints: IAM-13, PRIV-1, PRIV-4, PRIV-10, BILL-8, BILL-9, DATA-15,
  ADR-0012; tax-policy, notice and retention approval are launch gates for the
  corresponding mode, not implementation or statutory-compliance evidence.

Candidate tax treatment is UNVERIFIED against primary regulation: secondary web
summaries suggest PPh 21 for individual non-employees and PPh 23 (approximately
2%) for entities. Neither classification nor rate is an accepted computation
rule. A qualified tax advisor must confirm applicability, bases, rates,
thresholds, rounding, effective dates, proof-of-withholding requirements and
reporting/remittance responsibilities. Do not hard-code a rate, infer exemption
from missing identity, or use this document as legal advice.

Tax identity and bank fields use restricted storage and purpose-bound access;
ordinary account/profile/catalog responses carry no raw tax identifier.
Only the affiliate's own protected submission flow and separately authorized
finance/tax review can handle full values. Logs, audit reasons, analytics,
fixtures and support screens never contain raw identity documents or account
numbers. Document images are not collected unless qualified review establishes
their necessity and a separate storage/access/retention policy.

Financial, tax and payout records are distinct from buyer tracking data.
Approved statutory retention periods, legal holds, lawful basis, processor and
storage locations are OPEN/UNVERIFIED until advisor/privacy review; no duration
is asserted here. Identity correction/erasure requests restrict or redact what
is permitted while retaining only required financial evidence under PRIV-4.
Account closure and buyer redaction must not cascade-delete wallet/payout
records or silently alter tax snapshots.

> **Direction change (D-27, D-29, D-31, 2026-11-14, ADR-0013, ADR-0015):** implemented locally on `main` (T-104, T-107, T-110, T-113). The premise of the legacy paragraph below no longer holds for a `seller_owned` store, the only mode in the first release: Bukalaris does not manage order payments, holds no seller or affiliate balance and makes no seller or affiliate payout, and the seller enters their own Mengantar and AutoLaris keys. The controls below apply only to legacy `platform_held` money. Their counterpart for the active model is the change control on the seller's provider keys and bank accounts (`integrations.manage` plus fresh step-up, audit entry and owner notification, with no waiting period; ADR-0013 decisions 6 and 36) and on the affiliate's own bank details (`AF-06` TOTP step-up, T-110).

*(Legacy `platform_held` D5 controls — superseded for `seller_owned` stores and seller-paid affiliates by the Direction change note above:)* Under the earlier unified platform-managed system (ADR-0007), Bukalaris held seller and affiliate balances before payout and enforced three anti-fraud controls on every platform payout destination: holder-name check, a **72-hour hold** on new/changed bank destinations with old-contact notice, and fresh step-up proof (IAM-9).

## PRIV-7 — Affiliate click retention and minimization

> **Direction change (D-29, D-31, 2026-11-14, ADR-0015):** implemented locally on `main` (T-52, T-108, T-109, T-110). The click minimization rules are unchanged. The attribution window is decided at 7 days, Owner-configurable (former OPEN-A2); the raw-click retention duration stays OPEN. In the inventory below, "Wallet/payout/tax snapshot" and "payout audit" no longer exist for the seller-run programme: the financial evidence is the commission obligation per attributed order (`affiliate_commission`) and the seller's payment record (`affiliate_payment`), and the affiliate's bank details (`affiliate_bank_account`) are shown unmasked only to the paying store's owner (`affiliate.payments.manage`, audited) while a commission is payable.

- Status: Proposed
- Owner: Bukalaris privacy owner
- Source: PR-7, PR-28, DATA-11, ADR-0009; PRIV-1, PRIV-4, PRIV-5.
- Statement: Before collecting production referral clicks, approve a bounded
  retention policy with a numeric raw-click duration, trigger, cleanup cadence,
  aggregate retention and legal-hold exception. Attribution-window length is a
  separate product setting, not permission to retain raw tracking forever.
  Both the attribution window and raw-click retention duration remain OPEN;
  no Tokophi/Shopify default is imported.
- Acceptance: Under an approved synthetic clock, expired raw click rows and
  browser references are purged/anonymized within the approved cadence, while
  financial attribution/ledger evidence and non-identifying aggregate counts
  remain consistent. Deleting a click does not void an earned commission or
  break payout audit. Restore procedures reapply erasure/restriction records.
- Constraints: T-52, T-53; retention/notice approval gates production click
  collection, independently of whether the code has been implemented.

Planned DATA-11 inventory (not additions already present in the implemented
buyer inventory above):

| Data class | Minimum fields / purpose | Access and lifecycle |
|---|---|---|
| Referral click | Opaque click id, affiliate/link, target store/offer, server capture/expiry timestamps, minimal first-party continuity reference | Restricted platform resolver; delete raw row under approved click retention, leave only unlinkable aggregates |
| Attribution evidence | Internal order/store/affiliate references, selected method, capture/decision time, frozen rate/base/policy and commission | Platform finance; store funding projection and affiliate aggregate projection only; detach expired raw click reference without deleting financial evidence |
| Abuse counters | Bounded operation-scoped counters, not copied buyer profiles | Existing restricted abuse controls; network/browser detail only when separately approved with its own short retention |
| Affiliate identity and bank | Contact for account/self-referral; applicable tax identity and transfer destination | Own protected operations and restricted platform review; data-layer masking; PRIV-6 retention/legal holds |
| Wallet/payout/tax snapshot | Signed amounts, reason/reference, policy version, withholding and net transfer | Own financial history without buyer order references; restricted finance/tax audit retention |

No full referrer URL/query, arbitrary page URL, raw IP, user agent or fingerprint
is required in the default click model. Any additional fraud signal requires a
documented purpose, access and finite retention approval first. A first-party
click reference is still pseudonymous tracking data, not automatically anonymous.
PRIV-5 notice/consent applicability must be resolved for referral capture and
cross-origin handoff; optional advertising pixels receive no affiliate portal,
tax, bank or raw click data.

## PRIV-8 — Global buyer profile and rights

- Status: Proposed (owner decision 2026-10-27)
- Owner: Bukalaris privacy owner with qualified legal/security review
- Source: PR-7, DATA-4, DATA-12, IAM-4, IAM-14, ADR-0010; T-57, T-58.
- Statement: Bukalaris takes controller responsibility for the platform-owned
  cross-seller buyer identity/profile, identifiers, address book and order links.
  Checkout automatically associates an order using canonical phone first,
  otherwise email, otherwise silently creates a provisional buyer. A buyer has one
  live canonical phone: a different phone/email account match goes to the phone
  buyer without automatic merge, and an email match to a buyer that already has a
  different phone creates a new buyer (ADR-0010 §4).
  This processing is not proof of possession, account authentication, optional
  marketing consent or permission to disclose stored profile/order data.
- Acceptance: Before possession proof and authorized account/link binding,
  checkout and sign-in requests reveal no stored name/address/history, existing
  account signal or cross-seller activity. The verified buyer reads only its own
  authorized global profile and confirmed order links. Seller A sees only A's
  existing order snapshots and cannot infer another seller relationship;
  affiliates never receive buyer identity/profile/history (PRIV-2).
- Constraints: PRIV-1, PRIV-2, PRIV-4, PRIV-5, IAM-14, ADR-0005, ADR-0010.
  UU PDP legal basis/notice/consent applicability is UNVERIFIED until qualified
  review; no production-compliance claim or statutory retention period is made.

### Notice, consent and account-access separation

The reviewed checkout notice must explain automatic global association, purposes,
controller/contact, seller/platform responsibilities, affected identifiers and
order links, retention, rights, and how to access the buyer portal. Determine
whether consent or another lawful basis applies through qualified UU PDP review;
the owner's zero-friction product decision does not itself establish that basis.
Optional marketing consent stays separate. If applicable law requires affirmative
consent, resolve its lawful checkout interaction before launch rather than
recording silent consent or bypassing a required notice.

`verified_at` records possession proof, not historic ownership of every order.
An observed alias is not trusted for login/recovery until separately account-bound.
A checkout using a victim phone and an attacker email must not permit that email's
magic link to reveal the victim's orders. A later holder of a recycled/shared
number does not automatically receive a prior holder's history. Shared/recycled
phone/email, disputed identifiers and historical-link confirmation need an
accepted policy before production history release; do not resolve them by
automatic account merge or unrestricted contact-based order search.

### Global rights versus store redaction

| Operation | Proposed boundary |
|---|---|
| Buyer global export | Require verified own-account/session and confirmed link access; include own profile, applicable identifiers/address book and authorized linked-order projection. No other buyer's records or raw identity-conflict counterpart IDs. Generate no-store, short-lived/download-controlled output and audit without raw contact/token payloads |
| Seller T-43 export/redaction | Retains its existing own-store scope and snapshot lookup. It cannot query/export/delete the global profile or another seller's order. A store's redaction is reflected in portal/history/export DTOs and invalidates affected caches; never reconstruct redacted snapshots from profile/address data |
| Global profile correction | Buyer-authenticated profile/address edits do not rewrite immutable per-store order contact/delivery snapshots. New trusted identifiers require fresh possession/account-binding checks; merging existing accounts requires proof of both |
| Global closure/deletion request | OPEN semantics: decide erasure/restriction of profile, identifiers, address book, links, conflict/audit records, re-registration and re-checkout behavior. Review seller financial retention/holds and processor/backup obligations. Never cascade-delete seller orders, affiliate commissions or payout evidence; never equate a store redaction with platform-wide erasure |
| Existing T-36 signed link | Remains one-order access, not global identity proof, merge consent or portal login. Current link expiry/revocation limitations stay separately visible; global deletion policy must decide their treatment |

Only the buyer may ordinarily read the global profile. Restricted platform
identity/privacy services process the minimum needed for explicit resolution,
recovery or rights operations; support/admin status alone gives no profile
browsing entitlement. Conflicts use restricted internal IDs and safe audit
metadata, not raw contact values in logs. Profile/address data is never silently
overwritten or saved from an unverified checkout.

### Retention and migration gates

Before production processing, approve finite duration/trigger/cleanup and
legal-hold rules separately for provisional accounts, observed/bound/revoked
identifiers, addresses, profile, order links, conflicts/audits, challenges,
sessions and global exports. Financial-order retention does not justify keeping
all identity/address data forever. Define processor delivery logs, storage/
cross-border locations, backup/restore reapplication and deletion receipts.
Production cleanup must respect restrictions and cannot automatically reattach
erased/revoked keys or resurrect historical data on the next checkout.

No production data exists according to the owner context; existing M2 snapshots
and synthetic fixtures are not evidence of a production backfill. T-57 must
decide whether/how to backfill, collision-review canonical phone/email forms,
preserve redaction records and leave retrospective associations unverified until
authorized proof. Do not infer ownership from an old signed link or notification
recipient. Number recycling, global deletion, minors, merge UX, channel/provider,
delivery costs/availability and authenticated prefill remain explicit OPEN gates
in ADR-0010; statutory interpretations remain UNVERIFIED.

## PRIV-9 — Owner console access to personal data

- Status: Proposed (owner decisions 2026-10-27; startup-phase relaxation applies)
- Owner: Bukalaris privacy owner with the security owner
- Source: PR-30; IAM-10, IAM-15; ADR-0011; PRIV-1, PRIV-2, PRIV-4, PRIV-8; DATA-14.
- Statement: Owner console staff reach personal data of sellers, affiliates and
  buyers only for a recorded purpose, through masked read-only projections, and
  every disclosure of a protected value is logged. This is a platform control
  and applies in the startup phase; it does not depend on the optional
  Compliance center. UU PDP 27/2022 applicability and detail remain UNVERIFIED
  and an advisor item, not a startup blocker; no statutory duty is asserted here.
- Acceptance: With synthetic accounts of every kind, (a) default account, store,
  payout and diagnostic views return masked phone/email/bank/address values in
  HTML, RSC, JSON and exports, not merely hidden by the UI; (b) a reveal request
  without an open case and a purpose code is refused with no side effect; (c) a
  granted reveal returns exactly the requested field for the requested target,
  writes one `personal_data_access_event` (actor, target, field class, purpose
  code, case, reason, expiry) in the same transaction, and a repeat read after
  expiry is masked again; (d) an operator without the reveal capability, with a
  foreign target or with an expired grant gets no value and a denial audit row;
  (e) no password, session token, recovery link, OTP, API key or raw tax
  identifier is ever rendered, returned, logged or placed in an audit reason;
  (f) free-text case notes and audit reasons are scrubbed of phone, email and
  URL shapes before storage; (g) break-glass access expires automatically,
  needs a second approver and triggers a review record (see below); (h)
  break-glass confers only allowlisted read and reveal capabilities and never
  satisfies a four-eyes approval; (i) a buyer search without an open case and a
  purpose returns no buyer hits, and the per-store breakdown of a buyer's linked
  orders is refused without them; (j) an identity with a `platform_operator` row
  is never a reveal or account-support target.
- Constraints: IAM-5, IAM-10, IAM-15, SEC-11, PRIV-2, PRIV-8, DATA-14. Break-glass
  lasts one hour at most (D-129). The reveal window, review deadline and any retention period
  are OPEN and set by the privacy owner; tests use the configured value.

### Purpose catalogue and default exposure

A **purpose code** is required on every reveal and is stored with it. Proposed
codes (a fixed list, not free text): `support_case`, `verification_review`
(optional startup flow), `fraud_or_abuse_review`, `finance_reconciliation`,
`payout_review`, `legal_request` (Phase 2 or advisor-directed), `privacy_request`
(Phase 2), `incident_response` (Phase 2), `tax_identity_review` (Phase 2),
`tax_filing_export` (used since T-202 by `tax.manage`, for the faktur list only) and
`transfer_check` (T-204, `billing.manage`, the sender name of an open transfer claim). Each console capability maps to the
purposes it may use; a purpose outside that map is refused.

> **Direction change (D-27, D-29, 2026-11-14, ADR-0013, ADR-0015):** implemented locally on `main` (T-104, T-109, T-110). In the "Affiliate contact and bank" row, the legacy platform payout processing flow (BILL-8) does not exist for the seller-run programme; outside the console, the affiliate's bank details are shown unmasked only to the paying store's owner (`affiliate.payments.manage`, audited) while a commission is payable (ADR-0015 decision 9). The purposes `payout_review` and `finance_reconciliation` apply only to money Bukalaris holds. A seller's sealed Mengantar or AutoLaris key is never a revealable field: no console view, reveal or break-glass grant returns it (ADR-0013 decision 5).

| Data class | Default in console | Reveal | Never shown |
|---|---|---|---|
| Seller team member contact | Masked email and phone; role, status, last sign-in time, MFA yes/no | Field-level reveal with `support_case` or `verification_review` | Password, session or recovery material |
| Buyer identity (ADR-0010) | Internal buyer reference, status, masked identifiers, **total** count of linked orders (no per-store breakdown: it would reveal the buyer's relationships across sellers) | Field-level reveal only with a case; the per-store breakdown of linked orders is a reveal (field class `buyer_store_links`) needing a case and a purpose; the platform identity services stay the only resolvers | Conflict-counterpart identifiers, other buyers' data, OTP/magic-link material |
| Buyer order content | Store name, order reference, status, payment state, dates, totals | Delivery address or phone of one order with `support_case`, one order at a time | Order lines of unrelated stores; payment credentials |
| Affiliate contact and bank | Masked phone, bank name and last digits | Full bank value only inside the payout processing flow that needs it (BILL-8), logged | Tax identity values outside the tax capabilities (PRIV-6, PRIV-10) |
| Store owner/business identity (optional verification record) | Status, type, reviewer, dates | Field reveal for the reviewer with `verification_review` | Document images unless a separate storage and retention policy is accepted (PRIV-6) |
| Diagnostics and audit | Allowlisted structured fields only (OBS-5) | Not revealable | Raw request bodies, payment data, tokens |

### Rules

- **Masking is a data-layer function.** DTOs are produced masked by the owning
  service before serialization; page code never masks a raw value. An export
  carries the same masking unless a four-eyes approved export names fields.
- **No bulk personal-data export** of accounts exists in the Owner console. A
  per-subject privacy export (Phase 2) needs a verified request, a second
  approver and a short-lived no-store download.
- **Search** by phone or email uses the canonical form (ADR-0010) and returns
  only masked hits and internal references; the query string is never written to
  logs or audit (a keyed fingerprint may be). Buyer-kind hits are returned only
  when the search carries an open case and a purpose code; without them the
  search returns seller and affiliate hits only and says that buyer results need
  a case and purpose, whether or not any buyer matches.
- **Break-glass** is an approved, time-boxed elevation for an incident, legal
  request or lock-out where normal grants do not suffice. A different staff
  member with the approver capability approves; it expires automatically; every
  use is an access event; all audit-capability holders are notified at grant;
  a review record is completed after expiry (deadline OPEN). A one-person team
  cannot approve its own break-glass; the fallback is OPEN. Its capability list
  is an allowlist of read and reveal capabilities only (`accounts.read`,
  `accounts.reveal`, `finance.read`, `tax.read`; enforced by a database CHECK,
  DATA-14); it never confers `staff.*`, `break_glass.*`, `audit.*`,
  `ledger.adjust` or any write capability, and an active break-glass grant never
  counts as holding a capability when approving a four-eyes action (IAM-15).
- **Scrubbing classes.** The shared text scrubber (`scrubText`: Log System, case
  notes, audit reasons, issue reports) removes URLs (query strings dropped),
  e-mail and phone shapes, bearer and token shapes, and, added by this pass, NIK
  (16 digits), NPWP (15 or 16 digits, with or without separators) and bank
  account numbers (digit runs of 8 to 20, with or without spaces or hyphens).
  Placeholders replace matches; a scrubbed field is flagged. Synthetic canaries of
  each class are part of the test (T-62, T-68).
- **Credential-bearing mail.** Support-issued recovery links and buyer magic links
  stay disabled until the `mail_outbox` fix (`CRSEC-04`, T-73) lands: real
  mailer, bodies purged after delivery, no app-role `SELECT` (12-SECURITY SEC-24).
- **Recovery and merge (decided, D6: disabled in Phase 1).** Store-ownership
  recovery and buyer merge execution by staff would change who owns a store or
  join two buyers' histories; the abuse scenario is a staff member socially
  engineered into handing a store, its payouts or a buyer's order history to the
  wrong person. Both staff-executed actions are **decided disabled in Phase 1**
  (routes return not-found). Locked-out sellers use **self-service recovery
  only** (registered email or phone OTP, MFA recovery codes) and buyers merge
  only via **self-service proof of both identifiers** (phone and email). If a
  future phase ever enables a staff-executed path, it must first record an
  evidence standard with notice to the verified contact, a cooling-off period,
  and a freeze on bank changes and payouts afterwards.
- **Issue-report attachments (decided).** Phase 1 issue reports carry no
  screenshot or attachment, so no image of revealed personal data can be stored.
  A Phase 2 option requires a PII warning, the purpose rules above (opening needs
  a purpose code, a case and an access event), byte and pixel caps checked before
  decoding, re-encoding that strips metadata, scrubbing, a finite retention
  (PRIV-4) and a dedicated capability (`ops.issues.attachments`).
- **Purpose limitation.** Data revealed for one case is not copied into another
  case, note or export; notes hold references and non-identifying facts.
- **Contractor and staff off-boarding** revokes grants and sessions in the same
  transaction; the access events remain for the retention period approved under
  PRIV-4.
- **Data subject requests** (access, correction, erasure, consent withdrawal) are
  tracked as cases in Phase 1 and by the Phase 2 privacy-request queue when the
  Compliance center is active. Response periods, erasure scope and retention
  conflicts with financial records follow PRIV-4 and PRIV-8 and are advisor
  decisions; statutory periods are UNVERIFIED and not hard-coded.
- **Incidents** involving personal data follow PRIV-5 and DR-1; the Phase 2
  register records the awareness timestamp and tracks whatever notification
  period the advisor confirms. A 3x24-hour notification duty is reported in
  secondary sources and is UNVERIFIED.

## PRIV-10 — Tax identity and tax evidence data handling

> **Direction change (D-29, D-32, 2026-11-14, ADR-0015):** implemented locally on `main` (T-65 tax foundation; T-108 to T-110 seller-run affiliate programme). Bukalaris pays no affiliate commission and withholds nothing on it (decision 9; withholding on commission is a non-goal). Closed by D-32 (C-A5): affiliate voluntary tax-identity capture and monthly/annual affiliate earnings statements are deferred to T-121 (seller-paid programme has no `affiliate_ledger_entry`; seller and affiliate use the shared per-store statement on `SC-30`/`AF-01`). Rows and sentences below that depend on a platform payout or on "the affiliate ledger" describe the superseded ADR-0009 model. The handling rules for tax identity values themselves remain unchanged when T-121 or Phase 2 runs.

- Status: Proposed (2026-10-27; startup voluntary capture, Phase 2 dormant)
- Owner: Bukalaris privacy owner with the finance owner and qualified tax/privacy advisors
- Source: PR-31, PRIV-6, PRIV-9, BILL-9, DATA-15, ADR-0012.
- Statement: Tax identity values (NPWP/NIK, registered name), the platform's own
  taxpayer profile, earnings statements, tax evidence documents and filing
  exports are restricted data classes with purpose-bound access. In startup mode
  only voluntary affiliate identity capture and earnings statements exist; the
  evidence and filing classes are specified for Phase 2 and collect nothing until
  activation. Capture is offered only after the privacy owner approves the notice
  (OPEN-T9) and the platform owner (Owner console staff holding the tax settings capability) switches `identity_capture_enabled` ON.
- Acceptance: No log line, audit reason, analytics event, fixture, ordinary DTO,
  statement or support screen contains a full tax identifier; a payee sees only
  the last four characters of their own stored identifier and replaces rather
  than reads back a value; a full-value read or filing export cannot return data
  unless its `personal_data_access_event` row committed first (PRIV-9); a
  withdrawn, unreferenced voluntary identity is crypto-erased (sealed columns
  and fingerprint removed) and no payout, statement or invoice depends on it;
  Owner `tax.read` without a reveal grant never receives an unsealed value.
- Constraints: PRIV-1, PRIV-4, PRIV-6, PRIV-9, IAM-13, IAM-15, DATA-14, DATA-15,
  ADR-0012. Not legal advice; every legal basis, retention duration and notice
  wording below is OPEN or UNVERIFIED until the privacy owner and advisors decide.

| Data class | Phase | Minimum fields | Storage and masking | Who reads | Lifecycle |
|---|---|---|---|---|---|
| Payee tax identity | S voluntary; D reviewed | Class (individual/entity), id kind, identifier, registered name | Sealed (AES-256-GCM, AAD bound to subject, version and kind; key outside the database), keyed fingerprint for duplicate detection, last four characters for masking | Own affiliate (masked); Owner `tax.identity.review` (masked, D); full value only by PRIV-9 break-glass or the export service | Immutable versions; withdrawal erases if unreferenced; referenced versions follow the tax-record retention below |
| Seller PKP/tax profile | D only, when `pkp_gate_enabled` | PKP status, since date, evidence reference, identifier as above | Same | Own store owner (masked); Owner tax roles | Same; no seller tax KYC exists in startup mode |
| Store tax data for the subscription faktur (T-202) | S, given by choice | Class, id kind, identifier, registered name, registered address | Same sealing; keyed fingerprint; last four digits | Own store owner (masked); `tax.manage` through the faktur list, which holds it in full | Immutable versions, a new entry supersedes the old one; a version named by a faktur cannot be erased (trigger); see retention below |
| Platform taxpayer profile | D prerequisite | Legal name, entity label, NPWP, PKP status, accountant label, access-confirmation timestamps, deposit-account label | NPWP sealed; account numbers and credentials never stored (label only) | Owner `tax.read`/`tax.manage` | Versioned, confirmed rows immutable |
| Earnings statement | S | Amount totals per period from the affiliate ledger | Frozen payload and hash; PDF/CSV are renders; no identifier beyond the optional last four, no buyer, order, click or bank number | Own affiliate; Owner `tax.read` (audited export) | Financial record retention under PRIV-4; replaced, never edited |
| Tax evidence document and filing pack | D | Slip/invoice fields, computation figures, identity reference | Payload holds an identity reference, not the value; unsealing only in the export service; downloads are no-store, short-lived and hashed in `tax_export_run` | Owner `tax.documents.issue`/`tax.read` with a purpose; payee gets own slips | Statutory retention (below) |
| Ledger, remittance and evidence references | D | Amounts, billing code and receipt number as opaque text, evidence reference | No account numbers, credentials or document images stored | Owner `tax.read`, `tax.remit` | Statutory retention (below) |

### Notice for voluntary capture (startup)

Before the switch is ON the notice states: the purpose (preparing the affiliate's
own statements and readiness for a possible later tax mode, nothing else); that it
is optional and no payout, statement or access depends on it; what is stored and
how it is masked; who can see it and that every full-value access is logged;
how to withdraw; and the retention approach. Notice text, lawful-basis review and
any consent mechanics are OPEN-T9, decided by the privacy owner. If the privacy
owner prefers not to collect anything until Phase 2, `identity_capture_enabled`
stays OFF and the capture screens stay hidden with no other change.

### Access and purpose

- Two purposes are requested as additions to the PRIV-9 list (Phase 2):
  `tax_identity_review` and `tax_filing_export`. A reveal or export without one
  of them and a case is refused.
- The data-layer DTO for every role is masked before serialization; the filing
  export names its identity columns in the export template and still requires the
  purpose record, and four-eyes approval (`approval_request`) when it contains
  unsealed identifiers. Exception (T-202): the faktur list of subscription invoices
  needs no second person, like the other exports of the console; one person makes the
  fakturs. It keeps the capability, the reason, the access event and the audit row.
- Test fixtures use synthetic, deliberately invalid identifiers; real values never
  enter fixtures, screenshots, bug reports ("Lapor masalah" scrubs identifier
  shapes and, in Phase 1, accepts no screenshot or attachment, PRIV-9) or evidence folders.

### Store tax data and the faktur (T-202)

- Purpose: the faktur pajak of the store's own subscription. The page says so next to the form. Not needed to pay.
- The full values leave the database only in the faktur list, which an operator types into Coretax. That file then lives outside the product: the panel asks to delete it after use.
- Kept: a version named by a recorded faktur, as long as the tax rules require it. **How many years is OPEN (OPEN-T18): no source was checked, so no number is written here.**
- A version no faktur names may be erased (`withdrawn` clears the sealed values and the fingerprint). There is no button for it: a request is handled by hand (PRIV-4).
- The registered address of the company itself is business data and is stored readable; its NPWP is sealed.

### Retention versus erasure

Tax records and evidence may carry a statutory retention that overrides an
erasure request. The duration and the scope are UNVERIFIED and no value is
asserted here (OPEN-T18); a qualified advisor and the privacy owner must decide.
Until decided: referenced identity versions, computations, ledger rows, issued
documents and exports are retained, not erased, and the conflict is escalated to
the qualified owner under PRIV-4 rather than resolved by an engineer. Account
closure and buyer redaction never cascade into tax or statement records; a
restore reapplies erasure and restriction records; unreferenced voluntary
identities are erased on withdrawal as above.
