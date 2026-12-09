# Test Report

Only tests that were actually run are marked as passing. Anything not run is listed with the reason.

## Run 10: 2026-12-09 (production-readiness review)
- **Live health (curl):** persenapparel.com 200; admin.persenapparel.com 200; `/receipt-print.js` 200; repo-only files (`/PROJECT_STATUS.md`, `/supabase/functions/...`) 404; pos.persenapparel.com 302 to Cloudflare Access sign-in.
- **Live = code:** live `admin.js`, `receipt-print.js`, `invoice-receipts.js`, `backend.js` and the home page are byte-identical to `main` (`4237d3b`).
- **Command Center:** browser suite 23/23 and routes 7/7 PASS on branch `claude/cc-review-fixes` (`f8e41c4`).
- **POS:** GitHub Actions "Persen POS development checks" PASS on `claude/pos-ci-on-push` (`22120a4`, run 48362327629). Local suite 23/23 on the live code (Run 9).
- **Shop quote form:** live `config.js` has `guestQuoteEnabled: false`; visitors without an account are asked to sign in, and signed-in quotes insert into `quote_requests`. No quote requests go to the missing guest table.
- NOT RUN: real orders, real payments, the iPad, the Epson printer, live database queries.

## Run 9: 2026-12-09 (POS clean look; branch `claude/pos-clean-look`; deployed as `dfea89b`, Cloudflare build success)
- Full local POS suite: **23/23 steps PASS**.
- New `pos/tests/clean-look.test.cjs` (3 tests, PASS): stylesheet loaded last and shipped by the build; every rule is scoped to the clean look (Simple black untouched); automatic holiday is December only.
- Before/after screenshots of the launch, shift sign-in, Employee Home and sales screens (test build, iPad landscape), checked by eye. Fixed during the check: Appearance picker covering Cancel checkout, holiday lights over the top buttons, unreadable countdown pill.
- NOT RUN: the real iPad.

## Run 8: 2026-12-09 (POS PIN keypad; branch `claude/pos-pin-keypad`; deployed as `42c23d0`, Cloudflare build success)
- Full local POS suite: **23/23 steps PASS**.
- New `pos/tests/pin-pad.test.cjs` (3 tests, PASS): digits, delete and Clear; length limit and disabled fields; every PIN screen loads the keypad and the build ships it; the keypad makes no network or storage calls.
- Browser check (Chromium, iPad size, touch): 9 PIN fields on the register each get a keypad; on the shift sign-in, 7 taps then delete gave a 6-digit PIN and focus stayed in the field. Screenshot checked by eye.
- NOT RUN: the real iPad.

## Run 7: 2026-12-08 (POS Venmo and Apple Cash details; branch `claude/pos-venmo-applecash`; deployed as `776c4f4`, Cloudflare build success)
- Full local POS suite (`run-pos-tests.sh`): **23/23 steps PASS**, including unit tests, wizard DOM check, CI dry-run build, button audit and the browser full-flow test.
- New `pos/tests/external-pay-to.test.cjs` (4 tests, PASS): Venmo shows `@persenapparel` and the amount; Apple Cash shows (631) 644-0633; Cash or a checkout still with the customer hides the panel; approval still calls `pos_owner_confirm_external_payment` with badge and PIN.
- `applecash-safety.test.cjs` and `wizard-dom-check.cjs` used to forbid the Apple Cash number. Changed on the owner's decision to require the exact approved details instead.
- Screenshot of the panel checked by eye (Venmo case).
- NOT RUN: a real sale against the live database, and the device check on the iPad.

## Run 6: 2026-12-08 (POS wording and discount fixes; local POS branch, not deployed)

**Source:** local branch `claude/pos-wording-discounts` (`6e8f693` wording, `8cacbf3` discounts), from live POS commit `d02adc7`. Fake database and disposable local PostgreSQL 16 only. Nothing reached a real service.

| Test | Result |
|---|---|
| POS suite (same 23 CI steps as Run 1) | 23/23 PASS |
| POS unit tests `pos/tests/*.test.cjs` | 294/294 PASS (includes the new `production-wording` and `handoff-discount-request` tests) |
| First run after the wording change | 3 FAIL: they checked the old wording ("staging register", "UNPAID test checkouts"). Updated to the new wording; same safeguards checked |
| `browser-full-flow` | PASS after updating one step. The old step expected every discount to be refused before the handoff. The owner's discount now reaches the server step, which the offline fake lacks, so the test now checks the fail-closed lock: no checkout, sale or receipt created |
| POS database chain plus new `staff-owner-discount-sql-test.sql` | PASS. Owner badge: 10% off $50.00 gives a $45.00 total (computed by the database). Out-of-range discount and tax refused. The existing test still proves a cashier badge can't give a discount |
| Holiday checkout SQL fixture | PASS (on its own server; the first attempt shared one and clashed on role names, a test-setup issue) |
| `retail-production-pairing.test.cjs` | 2/2 PASS |
| Preorder disposable suite | NOT RUN: needs Docker, as in Run 1 |
| Production build screen scan (15 screens) | No "staging", "development", "test build" or "not approved" text. Only the badge-test tool says "test", which is its purpose. A staging build still shows the four release warnings |
| Click audit on the production build (136 controls) | Same as Run 5: 104 worked, 10 need the real database, 7 no change as expected, 2 need input, 13 audit flags checked as not faults. No script errors |

**Not tested:** the live database's version of `pos_staff_begin_checkout`, a real discounted sale on the iPad, and the customer screen. That screen shows the lower total but no "Discount" line; the printed and email receipts do show the discount.

## Run 5: 2026-12-08 (Customers screen live check, and POS feature and button audit)

### A. Customers screen on admin.persenapparel.com (merge `8a5e7c2`, deployed with the owner's approval)

| Check | Result |
|---|---|
| `admin.js` and `admin.css` served live vs `main` | Identical (SHA-256) |
| Home page served live vs `main` `index.html` | Identical |
| Live `admin.js` contains the new delete action | Yes |
| `/PROJECT_STATUS.md` and `/tests/...` on the live site | 404 (P2-1 still in force) |
| `/robots.txt` | 200 |
| GitHub check "checks" on `8a5e7c2` | success |
| Cloudflare `commandcenter` build of `8a5e7c2` | success |
| Cloudflare `persen-pos-guest-staging` build of `8a5e7c2` | failure. **Not caused by this work:** it also failed on `af733cc` (before any change here) and on every commit since (P3-7) |

**Not tested:** signing in and using the Customers screen with real data, and deleting a customer in the real database.

### B. POS: offline feature and button audit (live POS source `d02adc7`, nothing deployed)

**Environment:**
- A production-mode build of the POS (`POS_DEPLOYMENT_ENV=production`, placeholder publishable key), served locally.
- The POS repo's own fake database (`pos/test-fake-supabase.js`), so nothing reached a real service.
- Printing, new windows, confirmation dialogs and the clipboard were intercepted and recorded.
- A staging-mode build gave the same list of screens and controls.

**1. POS test suite:** 23 of 23 steps PASS (same as Run 1).

**2. Click audit.** Every visible control on 15 screens was clicked, each from a fresh browser:
- device home, Back Office, inventory, Sales Products, customer display, staff test;
- register start, shift sign-in, Employee Home, Register Settings;
- sale with an empty cart, sale with items, returns, exchange, Inventory Check.

| Result | Count | What it means |
|---|---|---|
| Worked | 104 | Opened its screen or dialog, saved to the fake database, showed a message, printed or copied |
| Needs the real database | 10 | Asked the database for something the fake doesn't provide: returns/refunds and exchanges (`pos_manual_adjustment`), employee badge setup (`pos_owner_badge_slot_status`) and Hand to Customer (`pos_staff_begin_checkout`). Each showed a clear message, with no crash |
| No visible change, as expected | 7 | Clear cart on an empty cart, a tab or mode that was already selected, a filter with no data, and two confirmation tick boxes |
| Needs input first | 2 | Create event and Verify badge: the browser asked for the required fields |
| Flagged by the audit, checked by hand: **not faults** | 13 | 9 were background buttons behind the shift sign-in window, which blocks them on purpose. 4 were the owner-badge buttons inside a collapsed section. Opened, they work: "Generate" fills a 32-character code, and Save waits for the required fields |

**Result:** no control caused a script error.

**3. Features found switched off or blocked** (details in PROJECT_STATUS.md P2-8):
- Discounts block the customer handoff.
- Pre-orders, Custom Estimates and Invoice Management are switched off.
- No card payments.
- Staging/development wording on the live POS.

**Not tested (needs the real devices or database):**
- POS sign-in (P1-1).
- The full customer handoff and checkout.
- Cash, Venmo and Apple Cash confirmation.
- Epson receipt printing and the cash drawer.
- Email receipts.
- Returns, exchanges and badge setup against the real database.
- Barcode scanner hardware.
- Lockout after 5 wrong PINs, and the 30-second idle lock on the device.

An on-device checklist covering these was given to the owner.

## Run 4: 2026-12-08 (Customers screen: find, select, edit, delete; branch only)

**Environment:** as Run 2. Fake Supabase client only; not deployed.

| Test (`tests/command-center-browser.test.mjs`) | Result |
|---|---|
| All 20 earlier tests, updated for the new layout (the New Customer form now sits under "Add a new customer") | PASS |
| Search by name, team, tag, and phone digits typed with spaces; no-match message; search kept after opening and closing a record | PASS |
| Selecting a customer opens only that record. Edits save to that customer (checked by ID), and the record stays open | PASS |
| From the record: log a conversation (linked by customer ID) and add a follow-up (linked by name); both appear in History | PASS |
| Adding a new customer opens their record | PASS |
| Delete asks first, Cancel deletes nothing, OK deletes that customer by ID and removes them from the list | PASS |
| Customer with a linked invoice and a manual order: delete refused with an explanation, no dialog, nothing deleted | PASS |
| Database refuses the delete (no rows returned, or a linked-records error): the screen says nothing was removed, keeps the customer and re-enables the button | PASS |
| "New estimate / invoice" opens Invoices with the customer selected and their name and email filled in | PASS |
| Customer Accounts → open customer goes straight to that record | PASS |
| Phone (390px): no sideways scrolling; the open record shows above the list | PASS |
| Opened record isn't hidden under the sticky header (desktop and phone). Screenshots first showed it was; fixed with `scroll-margin-top` | PASS |
| Customer text containing HTML/script is shown as text and never runs | PASS |

**Totals:** browser tests 22/22. Routes 7/7 and holiday Edge Function 5/5 still pass. Syntax check passes.

**Not tested:** deleting against the real database (its delete permission and its handling of linked conversations are unknown; see PROJECT_STATUS.md P2-7). Using it with real data on your own device.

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
