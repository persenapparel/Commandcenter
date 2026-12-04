# Acknowledged preorder receipt projection — 2026-12-04

REVIEW ONLY; paid preorder release remains NO-GO. Based on paid-destination commit 4b4b2407f721457ff5d9ff118e42dfb79b479709. Parent PR #291 remains draft. No production data, payment, stock, deployment, merges or sibling writes.

## Changes
- Private source SQL reader `pos_internal.showroom_acknowledged_receipt(uuid)` joins paid batch, immutable outbox and destination acknowledgment, verifies the exact payload hash and source IDs/full tender evidence, and returns zero rows until acknowledged. All existing client roles denied. Requires trusted server-only caller; acknowledgment is still only as trustworthy as the existing authenticated private delivery worker.
- Proposed unique display order number CP-<full uppercase destination UUID>, stable receipt ID CPR-<full uppercase sale UUID>. No truncation, counters, or retry-generated identities. Owner has not selected a display numbering format; review before release.
- `pos/showroom-paid-receipt-projection.cjs` validates canonical nonstock lines, reservation quantity match, amounts, shipping, date, tender, identity and recipient; adapts exact source payload to existing sibling `pos/preorder-receipt.js` contract. Printable order omits email, name, phone, address and employee data; private server envelope contains recipient and deterministic print/email keys. These keys are NOT a durable print/email job or proof of delivery. No browser access or side effects.
- Disposable POS fixture extended to check no receipt before ack, same identity after ack, missing request denial, corrupt evidence rejection, and role grants. Runner applies new review-only SQL in correct order.

## Commits
- 8dcf79d000f95c76b0e87b0f7b3d0df0a7d79a0e — private SQL reader.
- 7bc422eaf4f7f2c37617423ccaa8398d752f9220 — receipt adapter.
- a45e1375c96193cccac6d208211b4cd6c039c384 — JS regression and sibling contract tests.
- 812c60b776f924f67653575448254f8281220450 — SQL fixture.
- 948c82f42d411fdb1f9d4a5ae9638495a8079ae0 — disposable runner wiring.

## Verification
43 assertions passed using exact fetched committed adapter and test plus actual checkout sibling receipt formatter (blob 4b7366bf96563f9d5591e815a73cc05c6a054886) in isolated JS with mocked database, including cash/Venmo format, partial payment rejection, duplicate lines, amount and identity changes, PII removal, stable keys and absent ack. Existing paid worker test re-executed: 18 mocked assertions passed. Combined native Node command: node pos/tests/showroom-paid-receipt-projection.test.cjs (requires checkout sibling receipt formatter in combined worktree). SQL test authored, not executed: no local PostgreSQL/psql/Docker. No real guest, payment, print, email or hosted test.

## Integration gates
Keep paid_enabled=false. Dedicated authenticated checkout creator, guest capability projection, paid settlement wrapper routing and finish/cancel/refund guard verification remain blocking. One authoritative shared incoming ledger across website/POS, actual supplier allocations and online verified-payment adapter not completed; do not seed planning caps or touch physical stock. The existing destination table/worker requires trusted identity mapping, least-privilege role provisioning, actual DB execution, worker scheduling, queue starvation/backoff monitoring and Command Center owner UI wiring. Receipt adapter is NOT delivery: implement durable channel-specific jobs and acknowledge actual printer/email outcomes without duplicate side effects; reconcile existing POS auto-print/email timing so paid preorder receipts are not sent before destination persistence, while preserving retail. Confirm tax/shipping policy and customer-facing order numbering. Resolve real browser and register regression tests. Do not merge or deploy.
