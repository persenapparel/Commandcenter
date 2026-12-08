# Test Report

Only tests that were actually run are marked as passing. Anything not run is listed with the reason.

## Run 1: 2026-12-08 (Phase 1 audit baseline)

**Environment:** cloud Linux container, Node 22.23.5, PostgreSQL 16.15 (disposable local server, destroyed after the run), Chromium via Playwright. No live payments, no Supabase writes, no deploys.

### A. POS: branch `pos-domain-hostname-20261119` @ `d02adc7` (production source)

Offline steps from `.github/workflows/pos-tests.yml`:

| Step | Result |
|---|---|
| JS syntax checks (13 files incl. `pos-guest/guest.js`) | PASS |
| `node pos/tests.cjs` | PASS |
| `checkout-optional-contact-test.cjs` | PASS |
| `no-tax-checkout-regression.cjs` | PASS |
| `scan-confirmation-regression.cjs` | PASS |
| `live-cart-structure-test.cjs` | PASS |
| `node --test pos/tests/*.test.cjs` | PASS |
| Showroom estimate edge tests (`--experimental-strip-types`) | PASS |
| `preorder-durable-recovery.test.cjs` / `preorder-view-recovery.test.cjs` | PASS / PASS |
| `staging-access-guard.cjs` | PASS |
| `experience-tests.cjs` | PASS |
| `receipt-worker-smoke.cjs` | PASS |
| `wizard-dom-check.cjs` | PASS |
| `sql-draft-check.cjs` | PASS |
| `verify-hosted-guest-pairing.mjs --self-test` | PASS |
| Build guest pages (`build-guest-pages.mjs`), no secret keys in output | PASS |
| Build POS pages (`build-pages.mjs`, CI dry run) | PASS |
| Build guard rejects the storefront database | PASS |
| `responsive-viewport-smoke.cjs` | PASS |
| `button-control-audit.cjs` | PASS |
| `browser-customer-isolation-test.cjs` (guest can't read owner session) | PASS |
| `browser-full-flow-test.cjs` (four-station mock flow) | PASS |

**Node test-runner totals:** 292 tests, 292 pass, 0 fail.

Other workflows:

| Step | Result |
|---|---|
| POS SQL integration chain: 22 files, bootstrap through staff shift auth, handoff bridge, owner badge enrollment, register-scoped resume and estimate authorization | PASS (on a fresh database; the first attempt failed because of a quoting error in my own test script, not the code) |
| `showroom-paid-destination-sql-test.sql` | PASS |
| Epson owner retry (`epson-queue-owner-retry.test.cjs`) | PASS |
| Guest touch-focused tests, including browser test | PASS |
| All `pos/*.js/.cjs/.mjs` syntax (draft checks) | PASS |
| Draft-check contract tests and `deployment-guest-origin.cjs` | PASS |
| `run-showroom-preorder-disposable.sh` (+ `--retail-only`) | **NOT RUN**: needs Docker with a `postgres:17` image, not available here. Its static portion ran: 43 + 85 assertions passed |
| `retail-production-pairing.test.cjs` | PASS (2/2) |

### B. Command Center: `main` @ `af733cc`

| Step | Result |
|---|---|
| JS syntax of all root `*.js` and the Pages Function | PASS |
| `tests/holiday-checkout-fixture.sql` (isolated holiday checkout assertions) | PASS (on a fresh database; the first attempt shared a database server with the POS run and failed on a role name clash) |
| `node --test tests/holiday-guest-edge.test.mjs` | PASS |
| Browser smoke test, empty data: 19 sections × desktop (1366px) and phone (390px) | PASS: 0 JS errors, no horizontal overflow |
| Browser smoke test, sample data: same 38 views | PASS: 0 JS errors |
| Fault injection: only `customer_account_directory` fails | **FAIL (finding P1-2):** entire dashboard empty, counts show 0 |
| Double submit: New Customer form submitted twice quickly | **FAIL (finding P1-3):** 2 inserts into `customer_contacts` |
| Double submit: New Invoice form | Inconclusive: the test didn't fill line items, so the form rejected both submits (0 inserts) |
| Heuristic scan for unescaped customer text in `admin.js` HTML | PASS: no unsafe interpolation found |

The browser tests use a **fake** Supabase client served in place of the CDN library. They prove the screens render and wire up, not that live data, permissions or the network behave. Expected network errors appear for `/api/seasonal-store` (the static test server has no Pages Functions) and the marketing edge function (blocked on purpose).

### C. Live read-only checks (no data read, nothing written)

| Check | Result |
|---|---|
| admin.persenapparel.com files vs `main` (`admin.js`, `config.js`, `invoice-receipts.js`, `seasonal-tracker.js`) | Identical |
| Storefront project: public key against 23 private tables, requesting 0 rows | All refused (42501). `products` and `site_content` are public (by design). `guest_quote_requests` missing (PGRST205) |
| Storefront Auth settings | Email login only; signups open (expected for customers) |
| POS project reachable | Yes (auth health responds) |
| pos.persenapparel.com and persen-pos-staging.pages.dev | Both redirect to the same Cloudflare Access login, so the app couldn't be reached from here |
| Repo files served publicly by admin.persenapparel.com | `.md`, `.sql`, `/tests/`, `/.github/workflows/` all return 200 (finding P2-1) |
| Storefront free-shipping threshold | Storefront uses 10001 cents and the database uses `> 10000`. Consistent ("over $100") |

### NOT tested (and why)
- **Live owner/employee POS login, session persistence, logout, lockout:** behind Cloudflare Access with no credentials here. Must be tested on the device.
- **Real checkout, payments, refunds, returns, exchanges against a live database:** no access, and not permitted without approval.
- **Epson TM-T20IV printing, cash drawer kick, barcode scanner, iPad touch:** physical hardware.
- **Supabase RLS policies for core Command Center tables:** definitions are not in the repo (finding P1-5).
- **Resend email delivery:** no sending performed.
