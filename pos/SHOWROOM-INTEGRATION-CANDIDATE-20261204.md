# Combined register source candidate — review only
Parent #291 at 0b654cd0b3ec6402803d5340c43665059ec05a68. This candidate imports exact, non-overlapping source blobs from completed sibling work, with a narrow cashier-only asset allowlist extension. No migrations, hosted functions, production deployment, real payments, physical stock changes, or hardware actions authorized or performed. New features remain OFF; no showroom editor or preorder adapter is mounted by this commit.

Source checkpoints:
- Estimate/direct unsigned draft invoice and conversion: f9cef3f671051c821569560c6eefe14cb64a885a
- Checkout standalone model/view/receipt/recovery: 6406f596afa8f83ed08bba363f347bf770865a09
- Incoming-backed preorder SQL, recovery, destination and receipt worker: 32cb767a513c396a8b08c1450b5e08dd1b795bf5

Deliberately excluded: conflicting swivel-mode transform, alternate navigation transforms and their own integration tests, modified isolated guest transport and guest site. Retain canonical navigation from parent and reconcile release QA before enabling. Do not run alternative transforms on this tree. SQL is review-only; use disposable POS and Command Center clones separately. No source imports seed stock or deploy functions.

Required next checks: native CI including estimate/bridge/worker tests; reconcile canonical lifecycle with stable private estimate status/save/ack getters and durable recovery across all transaction routes; secure direct draft invoice authorization and accepted estimate conversion; website tracking deployment and cross-customer isolation; dedicated paid preorder guest/settlement/confirmed shared reservation/destination and receipt wiring. Build both guest and cashier at pinned, verified revisions. User approval required before production. If staging fails, leave parent and previous known-good retail deployment untouched. Never roll back a paid ledger or stock by overwriting live records. Keep paid preorder and customer email disabled until verified.
