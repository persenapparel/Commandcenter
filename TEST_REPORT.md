# Test Report

Only tests that were actually run are marked as passing. Anything not run is listed with the reason.

## Run 3: 2026-12-08 (live check after the approved Phase 2A deploy)

**What was deployed:** merge `ac13817` to `main`, with your approval. Cloudflare served the new `admin.js` about 40 seconds after the push. Checks were read-only (GET requests, plus one POST without sign-in). Nobody signed in and no data was read or changed.

| Check on admin.persenapparel.com | Result |
|---|---|
| New `admin.js` served (matches commit) | PASS |
| `/`, `/robots.txt`, all 15 dashboard `.js`/`.css` files, `/assets/persen-logo.png` | PASS: 200, each with `X-Frame-Options: DENY` |
| `/PROJECT_STATUS.md`, `/CHANGELOG.md`, `/TEST_REPORT.md`, `/README.txt`, `/V5_3_HOLIDAY_INSTALL.md`, `/_routes.json`, `/_headers`, `/functions/_middleware.js`, a `/supabase/migrations/*.sql` file, `/tests/*.sql` and `.mjs`, both `/.github/workflows/*.yml` | PASS: 404 (before the deploy, repository files like these returned 200) |
| Bypass attempts: `/%73upabase/...`, `/tests%2F...`, `//tests/...`, `/TESTS/...`, `/Project_Status.MD` | PASS: 404 |
| Bypass attempt `/assets/%2e%2e/tests/...` (and 4 similar forms) | 200, but the body is the dashboard page (`index.html`), the same as for any missing `/assets/` file. **No file content is exposed.** It differs from the local simulator, which returned 404 |
| `GET /api/seasonal-store/dashboard`, `POST /api/seasonal-store/manage` without sign-in | PASS: 401 "Please sign in." (API still reached) |
| Sign-in screen in Chromium at 1366px and 390px | Loads with email and password fields. "Backend not connected" appeared only because this test environment's network blocks `cdn.jsdelivr.net`, where the page loads the Supabase library. `index.html`, `config.js` and `backend.js` were not changed by this deploy |
| GitHub "Command Center checks" on the merge commit (run 48124112271) | PASS |

**Not tested:** signing in and using the live dashboard with real data. Please do this once on your own device.

## Run 2: 2026-12-08 (Phase 2A Command Center fixes, branch `claude/busy-rubin-vn3guy`)

**Environment:** cloud Linux container, Node 22.23.5, Chromium via Playwright 1.63.0, wrangler 3.114.17 (`pages dev` simulator). Fake Supabase client only: no live data read or written, no deploys.

### A. Automated tests added in this phase

| Test | Fixed branch | Unfixed `main` (`af733cc`) |
|---|---|---|
| All 19 sections render, no JS errors, no sideways scrolling, at 1366px | PASS | PASS |
| Same at 390px (phone) | PASS | PASS |
| Only customer accounts fail: banner with Try again; customers and orders still load | PASS | FAIL (P1-2 confirmed) |
| Customers fail: Overview shows "—", not "0 customer records"; Try again clears the banner once the source works | PASS | FAIL |
| New Customer submitted twice quickly: one insert | PASS | FAIL (2 inserts, P1-3) |
| Duplicate email (different capitals): asks first; Cancel saves nothing, OK saves one | PASS | FAIL (no warning, P2-3) |
| Duplicate phone (different formatting): asks first; Cancel saves nothing | PASS | FAIL |
| Order payment after another device recorded $450 of $480: refused, shows $30.00 balance, nothing saved | PASS | FAIL (overpayment saved) |
| Order payment submitted twice quickly: one insert | PASS | FAIL |
| Invoice payment after the balance dropped to $80 elsewhere: refused, nothing saved | PASS | FAIL (overpayment saved) |

**Totals:** `tests/command-center-browser.test.mjs` 10/10 pass on the branch. On `main` the same file fails 8 of 10, which shows the tests detect the original bugs.

| Test | Result |
|---|---|
| `tests/command-center-routes.test.mjs` (7 tests): 9 allowed paths, 33 blocked paths including 13 bypass forms (encoding, double encoding, capitals, `//`, a backslash, `..`), every root doc/data file blocked, 404 response and headers, pass-through keeps existing headers, `_routes.json` covers every dashboard file and doesn't touch `/api/*` | PASS 7/7 |
| `tests/holiday-guest-edge.test.mjs` | PASS 5/5 |
| JS syntax of all root `*.js` and every file in `functions/` | PASS |
| New workflow `.github/workflows/command-center-checks.yml`: each step run locally in order | PASS |
| Same workflow on GitHub's servers (run 48123712347, commit `6fc3692`): syntax, routes, holiday Edge Function, Playwright install, browser tests | PASS (all steps) |

### B. Cloudflare simulator (wrangler `pages dev`, local only, final files)

Run twice: once with the exact committed files, and once with a copy whose middleware also stamps a test header on responses that pass through it. The stamped copy shows which requests ran the Function.

| Request | Result |
|---|---|
| `/`, `/robots.txt`, `/admin.js`, `/config.js`, `/styles.css`, `/invoice-receipts.js?v=…`, `/assets/persen-logo.png` | 200. Served without the Function, with the `X-Frame-Options: DENY` security header from `_headers` |
| `/index.html` | 308 redirect to `/` (normal Cloudflare Pages behavior, unchanged) |
| `/PROJECT_STATUS.md`, `/README.txt`, `/CHANGELOG.md`, `/_routes.json`, `/_headers`, `/functions/_middleware.js`, `/supabase/migrations/`, `/tests/…` (`.sql` and `.mjs`), `/.github/workflows/…` | 404 "Not found" |
| Bypass attempts: `/%73upabase/…`, `/tests%2F…`, `//tests/…`, `/assets/%2e%2e/tests/…`, `/TESTS/…`, `/Project_Status.MD` | 404 (the first `_routes.json` draft could be bypassed this way; fixed before this run) |
| `GET /api/seasonal-store/dashboard` and `POST /api/seasonal-store/manage`, no sign-in | 401 "Please sign in." from the API's own code, so it is still reached |
| `/api/seasonal-store/list` | 404 "Page unavailable." from the API's own code (`list` isn't a valid action) |

### C. Not tested (and why)
- **Live admin.persenapparel.com with these changes:** not deployed. The routing must be rechecked on the real site after an approved merge (list in `PROJECT_STATUS.md` §5).
- **Real Supabase permissions and real concurrent saves from two devices:** fake client only. The fresh balance check narrows the window but can't close it; only a database guard can.
- **Every other form's double-submit behavior:** the lock is in the shared handler used by all dashboard forms. New Customer and order payment were tested directly; invoices, tasks, manual orders and activities share the same code path but were not each tested.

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
