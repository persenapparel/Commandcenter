# Immediate showroom QA checkpoint — December 4, 2026

Parent draft PR #291, head `940fd1c37c3a1f714db170c76142afecd48ea8ac`. Five branches compared: register UI 8 commits ahead, preorder backend 27, estimates 9, security 6, preorder checkout 21. Snapshot prior to this documentation commit. No merges or deployment.

## Independently executed regression subset
Fetched estimate Edge Function blob `b930541d28ccea5d9d2e1ece2f4059406fe5c159` and shared model blob `b3fab6d9860767c3a5a89b9a04d5471b0f00c2eb`. Ran actual handler logic in isolated V8 after removing TypeScript annotations and module import/export syntax; synthetic request/response, mocked environment and a fetch stub that increments a counter and throws on any call. Valid estimate fixture with no owner badge/PIN: HTTP 403, zero fetch calls. Same fixture with client-asserted owner approval object: HTTP 403, zero fetch calls. Both denial scenarios passed; no network or data writes. This is a targeted independent retest, not execution of the complete Node regression suite, SQL permission checks, or proof of production safety. Keep positive approval, altered details, replay and actual DB checks as release gates.

## Integration review
- Only shared changed path detected among the five branch comparisons: `pos/swivel-mode.js` (register UI + estimates). Reconcile the navigation changes and estimate save API together; do not overwrite either version. Verify that mount/dispose and lock handling work in the combined version.
- Backend now includes private draft payment adapter `pos/sql/showroom_preorder_pos_payment_20261204_REVIEW_ONLY.sql` (blob `942fa1d4f189502c6b2ef34af6e00e62a288c53a`). Contains cash and Venmo settlement functions, private payment binding and transactional outbox. Not evidence of an installed or authorized public checkout endpoint. Complete shared online reservation adapter, actual tender path, Command Center outbox consumer and disposable SQL tests before enabling paid preorders. No guessed incoming allocations or physical stock changes.
- Estimate delivery choice/email and isolated swivel contact entry remain integration gates. Verify exact owner badge/PIN approval binding and no drawer/payment/revenue effects on integrated source.
- Checkout owner must align actual backend status/quote/inquiry/handoff shapes and isolated guest endpoint; avoid reusing retail stock-decrement path.
- Keep 30-second inactivity and post-sale locks, returns/exchanges lowest priority. Full integrated Node/SQL/browser and supervised hardware tests outstanding; paid preorders and estimates remain gated. No live data, inventory, credentials or hardware touched.

Do not alter other developer branches in parallel. Recheck latest commits before 2 PM Work handoff.
