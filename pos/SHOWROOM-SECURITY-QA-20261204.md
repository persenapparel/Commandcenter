# Combined showroom QA release gate — 2026-12-04

Scope: tests and documentation only. Parent snapshot 940fd1c37c3a1f714db170c76142afecd48ea8ac (draft PR #291). Do not merge or deploy from this branch. No hosted RPC calls, production transactions, payment transfers, inventory writes, print jobs, or Cloudflare changes were made.

## Actual execution
Node v22.16.0 in isolated local directory:
`node --test pos/tests/showroom-security-policy.test.cjs` — 8 passed, 1 failed, 0 skipped. The tested showroom-policy.js Git blob f6a88dacebf4780edde497bc9eef15a169a93f5f matches the exact parent source. Test blob b15b5965896598be2c14ea590d3c88da95ae8d37 matches commit 01c1691bb47dd29f7d8b13fcf2abe890a91a2c32.
Pass: canonical $45 price, shipping 9999/10000/10001 cents boundaries, pickup, missing/unverified/zero allocations, canceled long sleeves, aggregate quantity cap, invalid data, fixture immutability, integer estimate totals and unpaid preview.
FAIL: duplicate allocation IDs rejected regardless of order. An unverified first record is not entered into variants map, so a following verified record with the same ID is accepted. Fix in policy/backend owner branch: use a separate seen-ID set before filtering; reject conflicting duplicates and canonicalize allocation rows server-side. Keep failing regression as a release gate.

Source checks against parent: build-pages.mjs includes display.js and display.js contains legacy customer RPC references; swivel-mode.js idle check uses 30000 ms; post-sale lock function exists; register.js checks canUseRegister and calls owner external-payment RPC. These are inspection results only, not security proof.

## P0 release blockers / repair owners
1. Legacy guest API: PR #282 (head 27ac568ecc8004ab34276c8f43668eaa06854010) documents five anonymous RPC grants. Its retired route and review-only revoke are not incorporated into the inspected parent. No current hosted grant verification performed; do not assume closed. Security/release owner must review retirement plan, test isolated customer origin, confirm old route unused, and verify zero legacy grants using the existing read-only audit. Never run its revoke script from QA.
2. Session lock: FINAL OWNER DECISION supersedes earlier 75-second requirement. Preserve 30 seconds; the inspected parent matches this threshold. Test exact 29999/30000 ms boundary, first returning tap after background suspend, lock on sale, manual lock, badge-only verified resume and expired/revoked session denial. Runtime checks remain pending.
3. Paid preorder: full payment upfront through authorized cash or Venmo only; no deposits, partial payments or premature paid status. Incoming allocations and physical stock must remain separate. Parent contains preview only. No server-backed allocation lock, online reservation sharing, idempotency, payment confirmation, or verified variant inventory has been demonstrated. Keep paid preorder disabled until proven. 38 hoodies/50 crewnecks are planning counts; 12 canceled hoodies and 50 canceled long sleeves must not become saleable; use approved exact variant counts, not guessed distribution.
4. Estimates: each employee-created estimate requires fresh owner badge AND PIN approval bound to the particular request, employee, register and canonical approved details. No reusable global approval. Any material edit invalidates approval; safe exact retries must not duplicate documents or jobs. Preview is not persisted. Existing Epson agent uses sale receipt payload and distinct drawer queue; no new estimate printer path proven. Require authorized Command Center estimate storage, unique numbers, exact server totals, no sale/payment/stock changes, no drawer job or pulse, and no real receipt masquerading as estimate.
5. Retail isolation: do not regress owner approvals, shift grants, secure guest worker, existing retail, cash/Venmo verification or hardware queues. Direct URL may serve an inert static shell, but staff data/actions must remain inaccessible without verified session.

## Reproducible integration checks (NOT EXECUTED here)
- Existing CI definition .github/workflows/pos-tests.yml: node pos/tests.cjs; node --test pos/tests/*.test.cjs; node pos/browser-customer-isolation-test.cjs; node pos/browser-full-flow-test.cjs; disposable PostgreSQL sequence and dry build. PR #282 notes legacy browser mock needs modernization; use its current guest-flow checks after integration rather than treating old mock failures as live evidence.
- New SQL test pos/tests/showroom-expired-staff-session.sql (commit d4d731ec20f03a67d79f6c80701ab41512b643ef): after applying the CI bootstrap and staging drafts to local disposable pos_test ONLY, run psql -v ON_ERROR_STOP=1 -f pos/tests/showroom-expired-staff-session.sql. Test has local database guard and transaction rollback; wrong PIN/badge, positive cashier auth, expiry/revocation, checkout side effects, anonymous staff grants. No psql installed here, so not executed. Never point it at a hosted database.
- Existing SQL fixtures pos/tests/staging-staff-authorized-begin-sql-test.sql, pos/tests/staging-register-scoped-resume-sql-test.sql, pos/tests/staging-handoff-bridge-sql-test.sql cover role/discount controls, cross-register grants, guest capability replay/expiry and existing cash lifecycle. Not executed in this run.
- Read-only legacy grant audit and review-only revocation source in PR #282: pos/sql/live_sales_release_audit_20261122.sql and pos/sql/retire_legacy_guest_anonymous_access_REVIEW_ONLY.sql. Inspect grants (including inherited PUBLIC), protected guest worker role, RLS, and retired route. No grant script applied.
- Run node --test pos/tests/showroom-security-policy.test.cjs on integrated source; all nine must pass.

## Required integration fixture matrix (not yet implementable against parent preview)
Use separate disposable DB/browser mock, fake customers, fake tenders, and no hardware unless supervised. Snapshot all relevant tables before/after. Endpoint names must be taken from actual merged developer contracts, not invented.
| Check | Expected |
| --- | --- |
| No staff session / expired / revoked / wrong register / nonowner override / direct staff API and URL | Deny without side effects; no private data or secret exposed |
| Valid owner and cashier badge/PIN | Open only authorized options, check role server-side |
| Idle boundary at 30s, resumed tab/tap, post-sale | Opaque lock; no action until same verified badge; retain legitimate cart only |
| Guest frame and isolated origin | No staff storage/DOM/API, no replay or cross-checkout token, no legacy RPC grant |
| Normal retail sale | Existing totals, decrement stock once after verified tender, lock after finish |
| Cash underpayment / duplicate confirm / lost response | Reject underpay, one sale and one drawer authorization; retry safely |
| Venmo unverified / wrong amount / nonowner approval / valid independent verification | No payment or completion until approved; no cash drawer |
| Preorder one/two/three garments shipped | 5395/9895/13500 cents; pickup 4500/9000/13500 cents; server ignores client price |
| Canceled and unverified incoming variants | Reject before payment/reservation; no guessed physical or incoming quantity |
| Two concurrent clients reserve last shared variant (online + POS) | Exactly one succeeds, no negative allocation, physical stock unchanged |
| Identical idempotency key, duplicate taps, network retry; mismatched payload | Same authoritative result once or reject mismatch; no duplicate order/payment |
| Estimate multiple lines, edits/removal, shipping | Correct cents, unique server estimate, unpaid; only estimate row changes |
| Employee estimate without approval, wrong PIN, nonowner approval, reused approval on another request or altered details | Deny save and print with zero side effects; new owner approval needed for edits; exact retries idempotent |
| Preorder deposit, underpayment, unverified Venmo or unsupported tender | No completed order or receipt; no paid reservation or physical stock decrement; reconcile uncertain tender before retry |
| Estimate print and retry | 80mm clearly labeled ESTIMATE — NOT PAID, no sale barcode or false tender; no drawer queue row or drawer command; inspect captured RAW commands and supervised physical output |
| Estimate conversion | Only authorized separate invoice workflow; never silently marks estimate paid |
| Existing refund/return/exchange | Keep unavailable if not proven, don't break retail |
| Browser iPad landscape, direct navigation and guest transition | Real browser regression; verify UI never substitutes for server authorization |

## Handoff
Integrate tests after developer branches; rerun exact committed tests and full existing CI on the combined SHA. Record output, failures and staging hardware checks. Do not interpret preview arithmetic or source inspection as proof of payment, authorization, reservations or physical printing. Do not clear release on missing or failing checks.

## Final owner decision verification — additional executed tests
- Run `node --experimental-strip-types --test pos/tests/showroom-owner-approval-gate.test.mjs` after integrating the estimate branch (Node v22.16.0). Executed locally with copied source verified by git hash-object: Edge Function blob 254f105927013fc760f82eb7391b644541e6ef6a, shared model blob b3fab6d9860767c3a5a89b9a04d5471b0f00c2eb, test blob 0e1c035106072a76ac0fb77b8faaee95c9cc1b26. Result: 0 passed, 2 failed. Both scenarios (missing owner approval and self-asserted approval) produced 2 mocked write calls instead of zero, including an estimate save and print queue request. No real network calls or writes. This is a P0 blocker for enabling estimates, not evidence of a live vulnerability.
- Estimate developer must replace general cashier grant-only authorization with server-verified owner badge/PIN scoped to immutable canonical details and request identity. Test positive approval, altered item quantity/price/size/design/customer/shipping, another employee/register/request, expired/revoked approval, concurrent use and safe exact retry once final API is available. No credentials in logs or persistent client storage.
- Preorder backend inspected blob c7026a08e71f268fd485a1df0bb7007a9e0ffaba explicitly returns paid_enabled=false and has no paid settlement adapter. Nonbinding inquiry must not be presented as paid or reserved. Keep paid checkout disabled until full-tender verification (cash or independently verified Venmo), shared inventory reservation and idempotency pass. No deposits. Preserve physical stock quantities for all showroom flows; existing physical retail sales retain normal stock decrement.
- 30-second idle timeout is now the approved requirement. No mismatch blocker; runtime integration tests still required.
