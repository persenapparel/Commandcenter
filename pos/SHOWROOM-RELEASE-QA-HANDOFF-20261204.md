# Release QA handoff — December 4, 2026
NO-GO for expanded register. Isolated branch from parent 8f2d7f35fd33a4cae4707ededaa766912fff85b9. Parent subsequently advanced to a873eccd07a2e6107923f481f81c529e078f5b60 (receipt-only Epson control audit; no conflict in our three files). No merge, deployment, live payment, inventory, SQL or production writes.

## Actual repair
Parent canonical pos/showroom-navigation.js omitted mandatory loadRecovery and acknowledgeEstimate required by the actual estimate editor at estimate branch 4541381ef4113254bc70927591f9f5fde538bc1e. Also it treated a successful save as clear before server acknowledgement. Repair requires stable private callback getters getEstimateRecovery and getEstimateAcknowledge in addition to getEstimateSave; these must return the stable authenticated functions (not new bound functions each call). Connect to verified PersenPOSSwivel.estimateRecoveryStatus and acknowledgeEstimate via stable closures. No estimate opens without all callbacks. Save requires current server clear recovery; only exact request retry after uncertain save. Save or recovered confirmed document is held until matching request/invoice acknowledgement returns literal true in the same authorized view. Recovery read, save and acknowledgement serialized; old results after lock/reunlock rejected. Offline/malformed recovery or close before acknowledgement latches showroom. No credentials or customer details added to storage. This local gate is NOT durable or authoritative for retail/preorder. Do not enable features until private bridge and cross-transaction server checks are wired; do not replace canonical lifecycle with older transforms. An unknown recovery identity can be null; integrate as generic reconciliation requirement, never as permission to proceed.

Commits:
- 6bac2f295a024607e405700a67ec6ea9e2ac00d5 — recovery and acknowledgement contract
- 529cc1a2f64165579501dc1ef21c367cee4c20e3 — serialize recovery reads
- f3f2f6582b2caf30127816db080aa450b1bec99c — update lifecycle regression fixture
- d12cb2e5fbafaf6719f4f3d465e4356847ec4adc — four targeted regression cases
- 96a96ec25a37620c9c12d1c636b6e99cddabd95e — fail closed on offline/malformed recovery
- 4ec62e520b37a593f094ce6cacce85548d70b9a4 — fifth regression case

## Evidence
Re-fetched exact committed navigation, policy and two test files at 4ec62e520b37a593f094ce6cacce85548d70b9a4. Executed 16/16 tests, 82 assertion calls in isolated V8 with mock DOM/private transport and node:test/assert equivalents. This is NOT native Node, actual browser or database verification. Native CI for parent 8f2d7f35: draft success 47428920549; development failure 47428920505. Latest inspected parent a873eccd: draft success 47429329281, development in progress 47429329282. No claim of current staging success.
Parent changed files at first snapshot do not include editor, preorder modules, estimate SQL or website tracking. Other branches inspected: UI d567ededd9ec0b49ec5513a097cf7f8782e4a4e2; navigation 398dc9c29a5039da4760feac48da6c224184581f; recovery contract 1796b9893f38bff5bead4ef2c855b2a1cfc2ad68; estimate 4541381ef4113254bc70927591f9f5fde538bc1e; preorder backend c4fa7fe42ed6598a3fe95698c24ee4d8fe445d3b; checkout 6406f596afa8f83ed08bba363f347bf770865a09; paid guard 8022351c3bdc7463284656d77d9a5bc451cbc415; destination 4b4b2407f721457ff5d9ff118e42dfb79b479709; website tracking f2eeff3c70b8375ef2b7a169de7cf4bfd2bcfadb. Prior reports reviewed; not all branch source or tests independently audited.

## Release blockers
- Retail regression, 30s idle and post-sale lock, role/owner approvals, actual guest isolation and server-side stale shift denial need integrated browser/runtime tests.
- Estimates: fresh exact owner approval, durable register-wide recovery across refresh, server-wide gating of retail/preorder, SQL and cross-project scope, email/QR/print. Direct invoice and accepted-estimate conversion not established; require single destination invoice and replay/duplicate tests.
- Website tracking: no-account single-use email proof, cross-customer/replay/rate-limit/PII projection tests and email delivery. Prior developer reports no in-site acceptance/change mutations.
- Paid preorders: authorized full cash or independently verified Venmo, secure guest creator/settlement, shared POS/website incoming reservations, concurrency/idempotency, no legacy physical stock mutation, cancellation/recovery. Destination worker code is not deployed/scheduled; owner tracker and receipt sync not wired. Keep paid and inquiry disabled unless verified. No deposits.
- Run native integrated tests, disposable SQL fixtures/concurrency and real staging iPad check. No hardware recertification; only new workflow print/email QR and existing drawer/scanner compatibility. Preserve inventory.

## Owner acceptance (staging only, synthetic data)
1. Sign in employee; verify unauthorized actions denied; idle 30s and lock after sale. Test customer swivel privacy.
2. Scan synthetic retail SKU, full cash test, receipt; verify one sale and unchanged unrelated stock. Never collect real payment for QA.
3. Create estimate with wrong owner PIN (deny), valid owner approval (one save), alter details or new estimate (fresh approval). Print/email and scan tracking QR; correct email link permits own estimate, other customer denied.
4. Convert accepted test estimate twice, verify one invoice and correct totals. Test direct invoice permission and print/email.
5. Simulate verified incoming preorder: full cash and verified test Venmo only; unverified/partial/duplicate rejected. No physical inventory change; website/POS last-unit collision permits one reservation.
6. Interrupt save/settlement, refresh and reauthenticate; verify unresolved request blocks all new transactions, owner reconciliation clears only confirmed identity; exactly one destination order and receipt. Confirm all required gates before release.
