# Christmas preorder checkout — integration handoff, 2026-12-04

Branch: feature/showroom-preorder-checkout-20261204; parent PR #291.
This is a frontend implementation, NOT a release approval. No cloud deployment, production data, real payment, migration or shared employee navigation changes.

## Final owner decision — binding release gates

Christmas preorders require full payment upfront by authorized cash or owner-verified Venmo; no deposits, split tender, partial payment, or unpaid confirmed orders. A nonbinding inquiry is NOT an order or reservation. A temporary checkout allocation is not a confirmed order. Only confirm an order when server-verified applied payment exactly equals the entire authoritative total, with zero balance due. Cash tender may exceed the total only if existing authorized change workflow reconciles the exact applied amount. Do not permit a partial Venmo transfer to confirm or fulfill an order. Resolve exceptions through existing owner recovery, never manufacture a payment or silently switch methods.

Preserve the exact 30-second inactivity lock and original badge/PIN security. Incoming reservations must not decrement or increment existing physical inventory quantities; shipment receiving is a separate authorized workflow.

Cross-team estimate handoff: each employee-created estimate must obtain fresh owner badge AND PIN approval for that specific estimate revision, including customer details, items, descriptions, quantities, sizes, design notes, unit prices, shipping and totals. Server must bind approval to canonical estimate ID/revision and digest of approved details, employee/register and purpose; single-use, expiring, atomic verification/consumption. Editing approved details invalidates approval; no reusable approval flag or elevation of cashier privileges. Estimate remains unpaid, separate from payments and inventory. This is a requirement for the estimates/backend owners, not an implementation in this checkout branch.

## Files / integration ownership

- pos/preorder-checkout-model.js — cents, normalized preferences, contact validation, quote gate, request lifecycle, nonbinding inquiry, opaque recovery identity.
- pos/preorder-checkout-view.js — scoped touch-friendly cashier form. No direct database calls or client credentials. Cashier-only; never include in guest build.
- pos/preorder-receipt.js — validated paid-order receipt payload and text lines. No independent print or drawer operation.
- pos-guest/preorder-summary.js, pos-guest/guest.js, pos-guest/index.html — existing isolated guest checkout with a preorder-specific review/payment/confirmation path. Retail path retains existing steps.
- pos/isolated-guest-frame.cjs — backwards-compatible retail handshake; preorder requires updated guest readiness and an explicit checkoutKind marker.
- pos/preorder-checkout.test.cjs — standalone test suite.

The register-navigation owner must add the three cashier JS modules to the cashier asset allowlist in pos/build-pages.mjs and load them via deferred scripts in pos/register.html, then mount the view in an empty host inside main when the employee chooses Christmas Preorder. Do not add an unauthenticated route or reuse the retail cart.

Example interface (adapter names below describe an integration contract, not existing RPCs):
```js
const view = PersenPOSPreorderView.mount({
  host,
  isAuthorized: () => PersenPOSSwivel.canUseRegister() === true,
  adapter: {
    quote: request => authenticatedPreorderBridge.quote(request),
    inquiry: request => authenticatedPreorderBridge.inquiry(request),
    handoff: request => authenticatedPreorderBridge.handoff(request)
  },
  onExit: () => PersenPOSSwivel.showEmployeeHome(),
  onRecoveryRequired: identity => {
    // Register-wide recovery block; do not permit a new sale until resolved.
    authenticatedPreorderBridge.requireRecovery(identity);
  }
});
```
Dispose view on lock, navigation, logout, shift revocation or successful handoff. Keep host inside existing opaque cashier lock. No PII or staff secret in URLs, session/local storage, logs or guest messages. An uncertain mutation must block subsequent checkouts even across remount/reload; persist the server transaction identity in the authorized server-side recovery workflow, not PII in the browser. Preserve normal retail unfinished cart blocker. Preserve existing 30-second inactivity behavior; checkout does not redefine the timer.

## Authenticated adapter/backend contract

Each method must derive the employee shift and register from the existing in-memory staff bridge; server verifies shift secret, permission, expiration, revocation, register/event and applicable owner approvals independently. Never pass secrets into the view. Requests below are not live RPC definitions. Backend owner should align actual RPC names/schema with this contract and explicitly map fields. Do not wire owner-only legacy retail RPCs to preorder.

Quote input:
```js
{request_id, items:[{family:"hoodie"|"crewneck",color:"red"|"green",size:"M",qty:1}],
 fulfillment:"pickup"|"shipping", customer:{name,email,phone,shipping?:{address1,address2,city,state,postal,country:"US"}},
 delayed_fulfillment_ack:true,payment_policy:"full_upfront"}
```
Quote must be non-mutating, without stock reservation or tender. Reply:
```js
{kind:"christmas_preorder_quote",request_id,quote_id,authorized:true,
 incoming_verified:true,payment_enabled:true,payment_policy:"full_upfront",amount_due_cents:total_cents,expires_at:"ISO date",
 items:[{family,color,size,qty,variant_id,unit_cents:4500,incoming_verified:true}],
 fulfillment,subtotal_cents,shipping_cents,tax_cents:0,total_cents,methods:["cash","venmo"]}
```
Unavailable/unverified variants, denied permission, canceled items, unconfirmed tax configuration or stale quotes must fail closed. The current frontend uses the previous zero-tax POS policy as a preview; if actual tax policy differs, revise the contract together, never silently override. Red/green and S–XXXL are selectable *preferences*, not verified stock. Confirm variant availability and sizes against supplier data. Shipping is US-only in this initial UI.

Inquiry input: same as quote. Reply:
```js
{kind:"christmas_preorder_inquiry",request_id,saved:true,inquiry_id,
 payment_status:"not_paid",fulfillment_status:"not_reserved"}
```
Persist nonbinding inquiry separately from paid orders, sales, payments, inventory, invoices and drawer. Do not claim a garment is reserved. Deduplicate request_id server-side. If inquiry endpoint not connected, leave Save disabled; cashier can review preferences without promising a reservation.

Handoff input: {request_id,quote_id,payment_policy:"full_upfront"}. Revalidate shift, owner approvals, quote binding to contact/cart, prices, fulfillment, payment availability and stock in a server transaction; reserve verified incoming allocation atomically with online reservations, not physical stock; reject duplicates with idempotent result. Use original cashier checkout coordinator and claim, capability, guest frame, resume badge and finish-order flow. New adapter must create a preorder-specific checkout with order kind persisted, not pos_staff_begin_checkout retail lines. Existing cash tender and owner-verified Venmo may be reused ONLY when server explicitly recognizes preorder checkout kind and performs correct preorder accounting. Revalidate before actual payment, don't trust customer preference or a screenshot; no Apple Cash in preorder.

Call existing isolated frame open with {checkoutId,capability,checkoutKind:"christmas_preorder"}. The new frame refuses old guest readiness for preorder; new guest refuses legacy/missing kind snapshot for explicit preorder. Never bypass that check or downgrade to retail. Return to UI only after actual protected handoff:
```js
{kind:"christmas_preorder_handoff",request_id,checkout_id,isolated:true,cashier_locked:true,payment_policy:"full_upfront"}
```
No payment is recorded by this response. Server must enforce one active mutation/request per register and atomic reservations, including retry/recovery after lost response. Recovery callback receives {request_id,operation}; authenticated server recovery resolves uncertainty and releases/retains reservations as appropriate. No blind retry or new request ID after uncertain submission.

## Guest endpoint and receipt

The current supabase/functions/pos-guest-checkout/index.ts customerSnapshot() strips all fields except checkoutId/items/total; current submit schema is retail-oriented. Backend owner must implement an explicit preorder-aware capability-scoped projection and submit allowlist. Until then no paid preorder handoff is ready. Existing guest transport still uses same origin-isolated endpoint and credentials omitted.

Preorder guest view projection (do NOT include PII, employee tokens, owner details, address or inventory details):
```js
{kind:"christmas_preorder",checkoutId,
 items:[{family,color,size,quantity,unit_cents:4500,line_cents}],
 fulfillment,subtotal_cents,shipping_cents,tax_cents:0,total_cents,
 payment_status:"not_paid",fulfillment_status:"reserved_incoming",
 payment_enabled:true,payment_policy:"full_upfront",paid_cents:0,amount_due_cents:total_cents,methods:["cash","venmo"]}
```
Reject incorrect checkout kind, stale/revoked capability, expired reservation, unavailable methods and invalid totals server-side. Guest review displays delayed fulfillment and totals; customer chooses allowed method and confirms. For preorder guest submit: {checkoutId,kind:"christmas_preorder",delayedFulfillmentAcknowledged:true,paymentPolicy:"full_upfront",marketingConsent,paymentPreference:"cash"|"venmo_info"}. Preserve staff-collected contact data; do not wipe it when phone/email omitted. Return {accepted:true} only after server confirms choices. Guest never records payment. Cashier resumption needs original badge; no receipt until independently verified tender and persisted order.

After authorized payment verification and persisted preorder, receipt adapter receives:
```js
{kind:"christmas_preorder",persisted:true,order_id,order_number,receipt_id,created_at,
 items:[{family,color,size,qty,unit_cents:4500,line_cents}],
 fulfillment,subtotal_cents,shipping_cents,tax_cents:0,total_cents,
 payment_status:"paid_verified",payment_policy:"full_upfront",paid_cents:total_cents,amount_due_cents:0,payment_method:"cash"|"venmo",fulfillment_status:"reserved_incoming"}
```
Use PersenPOSPreorderReceipt.prepare(order) or textLines(order) in existing authenticated print/email pipeline. Server owns receipt identity, authoritative order totals, duplicate print safeguards and print job creation. Never print unpaid inquiry as a paid receipt or pulse drawer from receipt UI. Actual Epson integration/receipt delivery still requires backend + hardware staging verification.

## Verification commands

Run node pos/preorder-checkout.test.cjs, node pos/preorder-handoff.test.cjs, node pos/showroom-policy.test.cjs, existing register/handoff and guest tests, CI dry-run cashier build, guest build, and staged iPad landscape checks. Check full payment exact amount, partial/deposit denial, no physical stock mutation, estimate-specific owner approval invalidation, post-sale and 30-second idle lock, payment verification, server concurrency, retry recovery, actual 80mm print and retail regression. Do not deploy on passing isolated unit assertions alone.

Owner-policy regression run: 88 assertions passed against fetched committed model, summary and receipt modules in isolated JavaScript execution; 36 assertions passed against committed guest/iframe code with synthetic DOM, mocked transport and fixed-origin URL fixture. These are not actual Node command outputs, browser, hardware or server verification. No deployment or data writes were performed. The previous URL API blocker was resolved for fixture execution; the Node suite uses the native URL implementation.
