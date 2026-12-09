# Persen Apparel: Project Status

Last updated: 2026-12-08.
- Phase 2A Command Center fixes **deployed to admin.persenapparel.com on Dec 8 with your approval**: merge `ac13817`, verified live.
- Customers screen (P2-7) **deployed Dec 8 with your approval**: merge `8a5e7c2`, verified live.
- POS feature and button audit done (offline, nothing deployed): P2-8 and TEST_REPORT.md Run 5. On-device checklist given to the owner.

This file tracks the state of the Command Center, POS and supporting systems. The phases in the recovery plan update it as work progresses. Test evidence is in `TEST_REPORT.md` and changes are logged in `CHANGELOG.md`.

> **Note:** the Command Center Cloudflare project serves this repository's root folder. Since the P2-1 fix went live on Dec 8, repository files such as this one return "Not found" on admin.persenapparel.com. Still keep secrets, passwords and customer data out of every file in this repo.

---

## 1. Current architecture

### Deployables and where their code lives

| System | Live address | Cloudflare Pages project | Source branch | Database (Supabase project) |
|---|---|---|---|---|
| Command Center (owner dashboard) | admin.persenapparel.com | `commandcenter` (production) | `main` | Storefront project `icxeuh…` |
| Public storefront | persenapparel.com | separate repo `persenapparel/website` (not in this audit) | n/a | Storefront project `icxeuh…` |
| POS cashier register | pos.persenapparel.com, behind Cloudflare Access | `persen-pos-staging` (production deployment) | `pos-domain-hostname-20261119` | POS project `naaqcs…` |
| POS customer checkout screen (iPad) | `<hash>.commandcenter-4yg.pages.dev/pos-guest/` (pinned preview) | `commandcenter` (preview deployment) | `pos-domain-hostname-20261119` | POS project `naaqcs…` via edge function `pos-guest-checkout` |
| Christmas online store backend | edge function `holiday-store` | n/a | `main` (`supabase/functions/holiday-store`) | POS project `naaqcs…` (schema `holiday_shop`) |
| Store Tracker (Command Center tab) | admin.persenapparel.com/api/seasonal-store | `commandcenter` Pages Function | `main` | proxies to `holiday-store` on `naaqcs…` |

Evidence:
- **Production branch:** the `[CF-Pages-Skip]` commit convention and the build guard in `pos/build-pages.mjs` require production builds to come from `pos-domain-hostname-20261119`.
- **Branch-to-project mapping:** GitHub check runs for commit `d02adc7` show deployments to all three Cloudflare projects.
- **Live Command Center matches `main`:** `admin.js`, `config.js`, `invoice-receipts.js` and `seasonal-tracker.js` served by admin.persenapparel.com are byte-identical to `main`.

### Two Supabase projects
- **Storefront project `icxeuh…`:** customer accounts, quotes, orders, invoices, payments, customer records (CRM), site content, marketing, inventory hub tables.
- **POS project `naaqcs…`:** the POS register, staff badges and shifts, POS sales, cash drawer, Epson print queue, and the Christmas holiday shop.
- **Separate logins:** each project has its own Auth users and its own `admin_users` allowlist. Owner and staff logins in one project do not exist in the other.

### Branch state
- 344 branches on GitHub.
- `main` and the POS line last shared a commit on 2026-11-02 (`bb51a4a`). Since then `main` has 48 commits of its own and `pos-domain-hostname-20261119` has 986.
- The POS branch also carries an **older copy** of the Command Center files: `admin.js` differs from `main` by 126 lines, and `invoice-receipts.js`, `seasonal-tracker.js` and the holiday store are missing.

### Entry points (on `main`)
- **Owner portal:** `index.html` loads `config.js` → `backend.js` (shared Supabase client, `window.PA`) → `intelligence.js`, `seasonal.js`, `agreement-client.js`, `marketing-ui.js`, `admin.js` (main app), `invoice-receipts.js`, `bulk-media.js`, `inventory-hub.js`, `seasonal-tracker.js`.
- **Pages Function:** `functions/api/seasonal-store/[action].js`
- **Edge Function:** `supabase/functions/holiday-store/index.ts`
- **Migrations:** `supabase/migrations/` (2 files, holiday shop only); `inventory/*.sql` (inventory hub)
- **Tests:** `tests/holiday-checkout-fixture.sql`, `tests/holiday-guest-edge.test.mjs`. CI: `.github/workflows/holiday-checkout-regression.yml`, which runs on pull requests only.

### Entry points (POS, on `pos-domain-hostname-20261119`)
- **Build:** `node pos/build-pages.mjs` → `pos-dist`. The build refuses to run unless the Cloudflare project is `persen-pos-staging`, the database is the `naaqcs…` project, the key is a publishable key, a guest checkout URL is set, and a production build comes from the production branch.
- **Pages:** `register.html` (cashier), `index.html` (device dashboard), `display.html`, `admin.html` (laptop back office), `inventory.html`, `staff-test.html`
- **Customer checkout:** `pos-guest/`, built by `pos/build-guest-pages.mjs`
- **Edge Functions:** `pos-guest-checkout`, `pos-receipt-email`, `pos-showroom-estimate`, `pos-estimate-destination`
- **Windows print agent:** `pos/epson-station/`
- **About 280 POS files** and 24 handoff or audit documents.

### Environment variables (names only, values never recorded here)
- **POS Cloudflare build:** `POS_DEPLOYMENT_ENV`, `POS_SUPABASE_URL`, `POS_SUPABASE_PUBLISHABLE_KEY`, `POS_GUEST_ENTRY_URL`, plus Cloudflare's own `CF_PAGES`, `CF_PAGES_BRANCH`, `CF_PAGES_PROJECT_NAME` and `CF_PAGES_COMMIT_SHA`.
- **Edge function `holiday-store`:** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_TRANSACTIONAL_API_KEY`, `RESEND_RECEIPTS_FROM`, `HOLIDAY_GUEST_CHECKOUT_APPROVED`, `HOLIDAY_GUEST_ID_SECRET`, `HOLIDAY_GUEST_MAX_UNITS`, `HOLIDAY_GUEST_TURNSTILE_SECRET`, `HOLIDAY_GUEST_TURNSTILE_SITE_KEY`
- **Edge function `pos-guest-checkout`:** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `POS_PRODUCTION_GUEST_ORIGIN`
- **Edge function `pos-showroom-estimate`:** `POS_ESTIMATE_ALLOWED_ORIGIN`, `POS_ESTIMATES_ENABLED`, `COMMAND_CENTER_LIVE_ESTIMATE_APPROVED`, `COMMAND_CENTER_ESTIMATE_PROJECT_URL`, `COMMAND_CENTER_ESTIMATE_SERVICE_ROLE_KEY`, `POS_DRAFT_INVOICES_ENABLED`

---

## 2. What works, partially works, or is broken

| Area | State | Evidence |
|---|---|---|
| Command Center: all 19 sections render | **Works** (with healthy data) | Headless browser test: desktop and phone, empty and sample data, no JS errors |
| Command Center: data loading | **Fixed (live Dec 8).** One failing source no longer blanks the dashboard | P1-2 |
| Command Center: save forms | **Fixed (live Dec 8).** A double tap saves once | P1-3 |
| Customer manager (CRM) | **Improved (live Dec 8).**<br>• Add customers, duplicate warning, account search.<br>• Search the customer list, select one customer to open their record, edit details, log conversations, add follow-ups, see their full history, start an estimate/invoice, and delete a customer (with safeguards).<br>• Still missing: categories/filters, automatic follow-up reminders.<br>• Delete not yet tried against the real database (P2-7) | browser tests, live file check |
| Quotes → estimates → invoices | **Partial.** Estimate-to-invoice conversion is guarded in the UI only | code review |
| Invoice payments / receipts | **Works.** Since Dec 8 the balance is re-read just before saving. Two devices saving at the same instant still need a database guard | code review, browser tests |
| Guest quote requests | **Not enabled.** Table missing in production, so a permanent warning shows on Quotes | live probe (PGRST205) |
| Christmas online store | **Works in tests.** SQL fixture and edge-function tests pass | TEST_REPORT.md |
| Database permissions (public key) | **Works.** Every private table refuses the public key | live probe: 42501 on all private tables |
| POS offline test suite | **Passes.** 23/23 steps, 292/292 node tests, 22 SQL files | TEST_REPORT.md |
| POS buttons (offline click audit, Dec 8) | **Work.** 136 controls on 15 screens clicked one by one against a fake database: no button caused an error. 10 need the real database (returns, exchanges, badge setup, customer handoff) | TEST_REPORT.md Run 5 |
| POS features switched off or blocked | **Not ready:** discounts block the customer handoff; Pre-orders, Custom Estimates and Invoice Management are switched off; no card payments | P2-8 |
| POS production login | **Working again (owner, Dec 8).** It failed at the badge + PIN step on the iPad; cause not confirmed, most likely the 15-minute pause after 5 wrong tries | P1-1 |
| POS hardware (Epson TM-T20IV, cash drawer, scanner, iPad) | **Not verifiable from here** | needs on-site testing |
| POS refunds / returns / exchanges | **Wired to RPCs (Dec 6). Not tested end-to-end** | commit `0d93a4a`; no live test performed |

---

## 3. Findings (prioritized)

Severity: **P0** critical security/data integrity · **P1** core business function broken or at serious risk · **P2** important functionality/usability/hardening · **P3** minor/polish.

**No P0 issue was found** in what could be inspected: no secret keys in code, private tables locked against the public key, and no unescaped customer text in the owner dashboard. The biggest unknown is the database permission rules for the core Command Center tables. They are not in the repo (P1-5), so they could not be reviewed.

### P1-1: POS production login failure (root cause NOT confirmed)
- **Update, Dec 8:** the owner reports it fails at the **badge + PIN** step, on the cashier iPad, at pos.persenapparel.com. Later the same day it worked again, with no change on our side.
  - **Most likely cause:** the sign-in pause. After 5 wrong tries in 15 minutes, `pos_staff_start_shift` refuses every badge on that owner account (not only the badge that was mistyped) for 15 minutes. It shows the same "SHIFT-DENIED" message as a wrong PIN (`pos/sql/staging_scoped_badge_rpc_alignment_20261118.sql`).
  - **Other possibilities:** a brief connection drop (shows "SHIFT-CONNECTION"), or a badge enrolled while a different owner account was signed in. A badge only works under the owner account it was enrolled with.
  - **Change prepared (local POS branch, not deployed):** the "SHIFT-DENIED" message now says that badge sign-in pauses for 15 minutes after 5 wrong tries.
- **Problem:** the owner reports production POS authentication failing. I could not observe it directly. pos.persenapparel.com and persen-pos-staging.pages.dev both sit behind Cloudflare Access, the POS project's key isn't in the repo, and I have no Cloudflare or Supabase dashboard access.
- **What is ruled out (evidence):**
  - **Builds succeed:** Cloudflare reports successful deploys of all three projects for the production commit `d02adc7` (2026-12-06).
  - **Cashier and customer checkout agree:** they use the same origins, database and CSP `frame-ancestors` in code (`pos/build-pages.mjs`, `pos/swivel-mode.js`, `pos-guest/guest.js`, `pos-guest/_headers`).
  - **POS database is up:** the POS Supabase project answers.
  - **Offline tests pass:** all auth-related tests pass, including staff badges, shifts, the handoff bridge and register-scoped resume.
- **Code-level contributors found. Each could produce "can't log in" on its own:**
  1. **A network error looks like a logout.** `backend.js` `me()` returns `null` on *any* `getUser()` error, so a Wi-Fi drop or timeout shows the sign-in screen instead of a connection error.
  2. **Misleading prompt.** `pos/register.js` says "Sign in with your Command Center account", but the POS authenticates against the *POS* Supabase project, which has separate users and passwords. A password changed or reset in the Command Center (the storefront shipped account recovery on 2026-12-05) does not change the POS password.
  3. **Two login layers.** Cloudflare Access (an email code or identity login) comes before the app's own login. An expired Access session, or an email not on the Access policy, blocks before the app loads.
  4. **Badge/PIN lockout.** After 5 wrong attempts the account is locked for 15 minutes (`pos_staff_auth_attempts`, `pos/sql/owner-badge-register-enrollment.sql`).
  5. **30-second idle lock.** The register relocks after 30 seconds without activity (`pos/swivel-mode.js` `armIdleDeadline`), which can look like being logged out.
  6. **Strict origin check.** A production build only allows the customer handoff from `https://pos.persenapparel.com`. Opening the same build at persen-pos-staging.pages.dev fails the handoff, and the login session is stored per address.
- **Needed from the owner to confirm the root cause:** the exact URL used, which screen fails (Access email page, owner email/password, or badge/PIN), the exact error text or a screenshot, the device and browser, and when it last worked.
- **Affected files:** `backend.js`, `pos/register.js`, `pos/register.html`, `pos/swivel-mode.js`, Cloudflare Access policy, POS Supabase Auth users.
- **Recommended fix:** confirm the failing step first. Code fixes that are safe regardless of cause:
  - make `me()` tell "signed out" apart from "network error";
  - correct the sign-in wording to "Sign in with your POS owner account";
  - show the exact Supabase auth error instead of a generic notice.
- **Risk of fixing:** low for the wording and error handling. Any POS change requires a production POS deploy, which needs your approval.
- **Testing required:** owner login, employee badge/PIN, refresh persistence, logout, expired session, wrong password, wrong badge ×5 (lockout), offline/online. All on pos.persenapparel.com, on the real iPad.

### P1-2: One failing data source blanks the whole Command Center
- **Problem:** `refresh()` loads 15 tables in one `Promise.all` and throws on the first failure. One permission error, missing table or timeout leaves *every* section empty. Overview shows "0 customer records · 0 open follow-ups", Orders shows "No orders yet", and the error notice disappears after a few seconds.
- **Evidence:** reproduced in a headless browser by failing only `customer_account_directory`, the table added on Dec 7. The notice read "Could not load live records: permission denied for table customer_account_directory", and all counts showed 0.
- **Affected files:** `admin.js` (`refresh()`, `overview()`, `msg()`)
- **Recommended fix:**
  - load with `Promise.allSettled`;
  - keep every source that loaded;
  - show a persistent banner per failed source;
  - show "unavailable" instead of 0 for counts that depend on a failed source.
- **Risk of fixing:** low. It changes loading and messages only, with no database change.
- **Testing required:** browser test with each table failing in turn; normal load unchanged.
- **Status: fixed and live (deployed Dec 8, merge `ac13817`).**
  - Every source loads independently. A failed source keeps its last good data.
  - A banner stays on screen in each affected section, naming the failed source with a Try again button.
  - Overview counts that depend on a failed source show "—" instead of 0.
  - Tested in `tests/command-center-browser.test.mjs`. These tests fail on `main` and pass on the branch.

### P1-3: No double-submit protection on Command Center saves
- **Problem:** the shared form handler has no "saving…" lock, so tapping Save twice creates two records.
- **Evidence:** two rapid submits of the New Customer form produced **two inserts** into `customer_contacts` (headless browser test). Invoices (`new-invoice`), invoice payments (`new-payment`), manual orders, tasks and activities use the same handler. Invoice payments have no confirmation dialog and check the balance against data loaded earlier, so two quick submits could double-record a payment. That case uses the same code path but was not separately demonstrated.
- **Affected files:** `admin.js` (shared `submit` handler)
- **Recommended fix:**
  - disable the submit button and ignore re-entry while a save is in flight;
  - re-check the outstanding balance immediately before inserting a payment;
  - later, add database uniqueness (see P1-5).
- **Risk of fixing:** low.
- **Testing required:** a double-submit test for every form type; normal saves still work; the button re-enables after errors.
- **Status: fixed and live (deployed Dec 8).**
  - Every dashboard form, and the Marketing campaign form, ignores a second submit while a save is running. Buttons are disabled during the save and re-enabled afterwards, including after an error.
  - Invoice and order payments re-read the invoice or order and its payments just before saving. A payment larger than the current balance is refused.
  - Tested: double-submitting New Customer and an order payment now saves once. A payment recorded elsewhere after the page loaded is caught, for both invoices and orders.
  - **Remaining risk:** two devices saving at the same instant can still both pass the check, because only the database can fully prevent that. A database guard needs the P1-5 baseline and your approval.

### P1-4: Code is split across two diverged lines; fixes don't reach production
- **Problem:** the Command Center ships from `main` and the POS from `pos-domain-hostname-20261119`, and the two last shared code on Nov 2.
  - Two Dec 5–6 fixes are not on the POS production branch: `850fe51` "Scope production POS document authorization to Command Center" and `7c16d45` "Automatically acknowledge confirmed estimates".
  - The POS branch carries a stale Command Center copy, which Cloudflare publishes as a public branch preview connected to the production database.
  - There are 344 branches.
- **Affected:** repository structure, Cloudflare `commandcenter` preview settings.
- **Recommended fix:** do **not** mass-merge. Agree a written source-of-truth rule:
  - `main` holds the Command Center;
  - the POS production branch holds the POS;
  - POS-only changes go to the POS branch, Command Center changes go to `main`, and shared files (`backend.js`, `config.js`) are synced deliberately.

  Then decide case by case whether `850fe51` and `7c16d45` belong in production.

  **If `main` is ever merged into the POS branch:** `main` now has `functions/_middleware.js` and `_routes.json` (P2-1), which return 404 for paths they don't recognise. The POS build's `/pos-guest/*` and `/pos-guest-production/*` paths must be added to their allowed list first, or the customer checkout screen will stop loading. In the Cloudflare dashboard, limit `commandcenter` preview builds to the branches that need them. Archive stale branches only with your approval.
- **Risk of fixing:** medium. Branch policy changes affect deploys, so they're done in the dashboard by you, with my checklist.
- **Testing required:** confirm each Cloudflare project builds the intended branch after the change.

### P1-5: Core database structure and permission rules — BASELINE DONE (2026-12-09)
- **Done:** read-only, structure-only snapshots of both projects are in `supabase/baseline/` (no customer data, no keys; blocked from the website by the middleware).
  - Storefront/Command Center: 46 tables, 246 constraints, 87 policies, 58 functions.
  - POS (`public` + `holiday_shop`): 46 tables, 223 constraints, 28 policies, 87 functions.
  - RLS is on for every table in both.
- **Review of the core tables:**
  - `customer_contacts`, `business_invoices`, `invoice_payments`, `customer_activities`, `business_tasks`: admin only (`is_persen_admin()`).
  - `quote_requests` and `customer_orders`: the customer sees only their own rows; the admin sees all.
  - `business_invoices.invoice_number` is already UNIQUE, so the database itself blocks duplicate invoice numbers.
  - Deleting a customer **deletes their activity log** (`ON DELETE CASCADE`). Invoices and manual orders are kept but unlinked (`SET NULL`).
- **Still open:** `source_estimate_id` is not unique (two invoices could come from one estimate; the screen checks for this). The baseline is a JSON description, not a restorable SQL dump, so the "restore into a disposable PostgreSQL" test remains open.

### P2-1: Repo internals are publicly downloadable from admin.persenapparel.com
- **Problem:** the `commandcenter` project serves the repo root, so SQL migrations, test fixtures, CI workflows, docs and edge-function source are public. Verified 200 responses for `/supabase/migrations/*.sql`, `/tests/*.sql`, `/inventory/*.sql`, `/.github/workflows/*.yml` and `/*.md`. No secrets are in them, but they reveal database internals and business rules.
- **Recommended fix:** add a Pages Functions middleware that returns 404 for `/supabase/`, `/tests/`, `/inventory/*.sql`, `/.github/`, `*.md` and `*.sql`. Alternatively, build into a dedicated output folder.
- **Risk:** low. Must confirm every app file still loads.
- **Status: fixed and live (deployed Dec 8).**
  - `_routes.json` sends every path except the dashboard's own files through `functions/_middleware.js`.
  - The middleware returns 404 for repository folders (`/supabase`, `/tests`, `/inventory`, `/.github`, `/functions`, `/scripts`, `/.git`) and for root `.md/.txt/.sql/.json/.yml/...` files except `robots.txt`.
  - It decodes and normalizes paths first, so encoded, doubled-slash or `..` forms are caught.
  - The dashboard files bypass the Function and keep the `_headers` security headers. `/api/*` still works.
- **Verified in the local Cloudflare simulator (wrangler `pages dev`) and in `tests/command-center-routes.test.mjs`.** **Confirmed on the live site after the Dec 8 deploy** (TEST_REPORT.md Run 3). On the live site, `/assets/%2e%2e/...` addresses return the dashboard page (Cloudflare's normal response for a missing asset), not the file.
- **Notes:**
  - A new dashboard `.js`/`.css` file must be added to `exclude` in `_routes.json`; the test fails if it isn't.
  - Requests to unknown paths now count as Pages Functions requests (100,000 a day on the free plan). That is well above this site's traffic.

### P2-2: POS "staging" and "production" are very likely the same deployment
- **Problem:** the Cloudflare deployment for `d02adc7` on `persen-pos-staging` has no branch-preview alias, which indicates a production deployment. If so, persen-pos-staging.pages.dev is the default address of the production build, not a separate staging environment. Both currently redirect to the same Cloudflare Access app.
- **Recommended fix:** confirm in the Cloudflare dashboard (Settings → Builds → Production branch). Then create true staging: preview environment variables with `POS_DEPLOYMENT_ENV=staging`, or a separate project.
- **Risk:** medium, because it is deploy configuration. Owner action with my checklist.

### P2-3: No duplicate-customer detection
- **Problem:** creating a customer doesn't check for an existing email or phone.
- **Recommended fix:** warn and offer "open existing record" before insert. Later, add a database-level guard.
- **Risk:** low.
- **Status: fixed and live (deployed Dec 8).**
  - Before creating a customer, the dashboard looks for an existing record with the same email (ignoring capitals) or the same phone number (last 10 digits, ignoring formatting).
  - It checks loaded records, then the database by email. If it finds one, it asks before creating another; Cancel creates nothing.
  - If the database lookup fails, the save is not blocked.
  - A database-level guard is a later, approval-gated step.

### P2-7: Customers screen: no way to find, open or delete one customer (owner request, Dec 8)
- **Problem:** every customer was shown as an open edit form on one long page (up to 300). There was no search, no single-customer view and no delete.
- **Status: live on admin.persenapparel.com since Dec 8** (merge `8a5e7c2`, your approval).
  - A searchable list (name, email, team, tag, or phone digits in any format). Selecting a customer opens their record.
  - The record has: details to edit; Email, Call and Text buttons; log a conversation; add a follow-up; history (conversations, follow-ups, estimates/invoices, manual orders, quote requests, website orders); "New estimate / invoice" with the customer filled in; and delete.
  - **Delete safeguards:**
    - It always asks first, and Cancel changes nothing.
    - Customers with linked estimates, invoices or manual orders can't be deleted, so financial records keep their customer.
    - If the database refuses, the screen says nothing was removed.
  - **Verified from the baseline (P1-5):** deleting a customer removes their logged conversations; their invoices and manual orders stay but are unlinked. The screen reports whichever happens, and never claims success unless the database confirms the row was deleted.
  - Follow-ups link to a customer by name (the follow-ups table has no customer ID), so renaming a customer separates their older follow-ups.

### P2-8: POS features switched off, blocked or still labelled as staging (audit, Dec 8)
- **Problem:** the offline audit of the live POS code (`d02adc7`) found every button wired up, but several features are not ready to use:
  - **Discounts block checkout.** The 5/10/15% buttons change the total, but Hand to Customer then refuses with "Secure customer handoff requires a 0% discount in this staging build." (`pos/register.js` line 316).
  - **Pre-orders, Custom Estimates and Invoice Management are off.** They are greyed out on Employee Home ("Not available · awaiting …"). They switch on only when the database reports the feature as available (`pos/swivel-mode.js` lines 90 and 115–117).
  - **No card payments.** The customer screen offers Cash, Venmo and Apple Cash, and the cashier confirms the money by hand.
  - **The live POS may be set to cash only (unconfirmed).** A Dec 5 change, `pos/sql/retail-production-cash-only.sql`, makes the database refuse any payment choice except cash. Its screen half only takes effect at `/pos-guest-production/`, but the live register opens `/pos-guest/` (`pos/build-pages.mjs` requires that path). So customers still see Venmo and Apple Cash. If that database change was applied, choosing either fails at submit with "Only cash is available for retail checkout". Not checked, because there is no database access from here; step 27 of the on-device checklist shows which it is.
  - **Staging wording on the live POS** (extends P3-4): "Register (Development)", "Not approved for live selling", "Inventory refreshed from staging database.", "Sign in with your staging POS account.", "Owner-only drawer access — Epson (staging)" and "Recover unfinished test checkout".
- **Affected files:** `pos/register.js`, `pos/register.html`, `pos/admin.js`, `pos/swivel-mode.js` (POS branch `pos-domain-hostname-20261119`).
- **Recommended fix (needs your approval, POS branch only):**
  1. Relabel the staging wording. Text only; low risk.
  2. Allow discounts through the customer handoff. This touches the checkout path and may need a database function change, so it would follow the migration process.
  3. Turning on pre-orders, estimates and invoices is a separate project for each.
- **Status, Dec 8: items 1 and 2 done and LIVE with your approval.** Merged into `pos-domain-hostname-20261119` as `ed766a8`. Cloudflare `persen-pos-staging` built it successfully, and pos.persenapparel.com still requires the Cloudflare Access sign-in. The screens behind the sign-in were not seen from here. Rollback: Cloudflare → `persen-pos-staging` → Deployments → the `d02adc7` deployment, or revert `ed766a8`. The source branch `claude/pos-wording-discounts` is also on GitHub.
  - **Wording:** about 80 text changes. The four release warnings are kept for staging builds and hidden by the production build.
  - **Discounts:** no database change was needed. The database function `pos_staff_begin_checkout` (in the repo) already allows a discount on an owner-badge shift, refuses one on a cashier shift, and computes the total itself.
- **Venmo and Apple Cash (Dec 8, your decision: accept Cash, Venmo and Apple Cash).** **LIVE** with your approval: merged into `pos-domain-hostname-20261119` as `776c4f4`; the Cloudflare build succeeded. Rollback: redeploy `ed766a8`. Source branch `claude/pos-venmo-applecash` (`71642da`). When a customer picks Venmo or Apple Cash, the cashier's approval panel now shows the amount and where to send it (Venmo `@persenapparel`, Apple Cash (631) 644-0633) with a Copy button. The sale is recorded only after the owner badge **and PIN** approve it (the database requires the PIN). You chose to include Apple Cash knowing it is meant for personal payments.
  - Not covered: the customer screen still says "Your cashier will confirm the transfer". Showing the handle there needs a customer-screen redeploy plus a change to `POS_GUEST_ENTRY_URL` in Cloudflare. The cashier turns the iPad to show the customer instead.
  - Still unconfirmed: whether the live database is set to cash only (see above). Test one $1 Venmo sale after going live.
- **Customer screen shows the Venmo/Apple Cash details (Dec 9, built, needs one Cloudflare setting from you).** Branch `claude/pos-guest-payto` (`2dd41cf`), built on `0e21c82`, the exact commit the live customer screen is pinned to, so only the payment text changes. Preview: `https://7b04ef14.commandcenter-4yg.pages.dev/pos-guest/`. To switch it on: Cloudflare → `persen-pos-staging` → Settings → Variables (Production) → set `POS_GUEST_ENTRY_URL` to that address → Deployments → retry the latest production deployment. To undo: set it back to `https://7d86da09.commandcenter-4yg.pages.dev/pos-guest/` and retry again. Tests: the 27 customer-screen unit tests and the browser isolation test pass; rendered in Chromium and checked by eye.
- **Command Center: Print receipt on 80 mm Epson (Dec 9, LIVE with your approval).** Merged into `main` as `4237d3b`; the Cloudflare `commandcenter` build and the `checks` workflow passed. Rollback: redeploy `8a5e7c2`. Only Command Center dashboard files changed (no shop, database or order code). The `persen-pos-guest-staging` build fails on every `main` push (it also failed on `8a5e7c2` and `ac13817`); it is a preview of the POS customer screen and does not affect the shop or orders. Source branch `claude/cc-receipt-print` (`89e1ecf`). A "🧾 Print receipt" button on web orders, manual orders, quotes, guest quotes, invoices/estimates, and the selected customer (details plus recent invoices, orders, quotes and open follow-ups). It opens an 80 mm receipt and the print dialog; it uses data already on screen and sends nothing. Tests: Command Center browser suite 23/23 and routes 7/7 pass, including a new receipt test.
- **Daily sales summary (Dec 9, LIVE with your approval).** POS back office: totals for any day, split by Cash / Venmo / Apple Cash, cash kept, items sold, 80 mm print. Read-only. Merged as `1bb08c8`; Cloudflare build and GitHub POS checks passed. Rollback: redeploy `8a75a6b`'s deployment (`dfea89b` build). Source `claude/pos-daily-summary` (`d938afa`). Local suite 23/23, 308/308 unit tests.
- **Production-readiness review (Dec 9).** Results in TEST_REPORT.md Run 10.
  - **LIVE (your OK):** merged into `main` as `cd5f59c`; Cloudflare build and checks passed; live `receipt-print.js` confirmed. Rollback: redeploy `4237d3b`. Fixes: order receipts no longer print private internal notes; quote, order and invoice-line quantities are escaped like every other field.
  - **LIVE (your OK):** merged into the POS branch as `8a75a6b` (no POS rebuild; CI ran and passed on it). the POS tests now also run on GitHub whenever the live POS branch changes (CI only, no deploy). Passed on GitHub.
  - Checked, no action needed: the two fixes missing from the POS branch (P1-4) only touch Custom Estimates, which is switched off. Guest quotes are off on the shop, so no quote requests are lost.
- **Standing rule (Dec 9, your request):** nothing may stop customers buying or stop you receiving orders. Every change is checked against that before it goes live.
- **New-order alerts (approved to plan and test on a test copy; live database change needs your OK).** The Christmas web shop already has a "New Christmas order" email to you through Resend (`supabase/functions/holiday-store`). Emailing you for other new orders and quotes needs a database trigger and a sending function. That is a database change, so it goes through the migration steps and a test copy first. Phone notifications: later, with the Command Center app.
- **Clean Square-style register look (Dec 9, LIVE with your approval).** New `pos/clean-look.css`: white cards, Persen navy buttons, larger tiles; December keeps the garland, tree and a thinner string of lights; the automatic holiday look now runs in December only. Simple black mode unchanged. Merged as `dfea89b`; Cloudflare build succeeded. Rollback: redeploy `42c23d0`. Source branch `claude/pos-clean-look` (`60dd290`). Next, as you asked: product photo tiles, quick custom amount, daily sales summary, and receipts by text/email.
- **Phone-style PIN keypad (Dec 9, LIVE with your approval).** Every PIN field (shift sign-in, Venmo/Apple Cash approval, badge set-up, Epson drawer) now opens a 1-9 / Clear 0 ⌫ dial when tapped, and the iPad keyboard stays closed. Laptop keyboards and scanners still work. Merged as `42c23d0`; Cloudflare build succeeded. Rollback: redeploy `776c4f4`. Source branch `claude/pos-pin-keypad` (`76e34ba`).
    - The register now sends the discount for an owner-badge shift.
    - A cashier badge is still refused, on the iPad and by the database.
    - Tax stays at zero.
  - **Not confirmed:** that the live database has this version of the function. If it doesn't, a discounted handoff fails before any checkout is created and the cart stays editable.
  - **Customer screen:** it shows the discounted total but no "Discount" line. Adding one needs a database change and a new customer-screen deploy. The printed and email receipts show the discount.
  - **Tests:** see TEST_REPORT.md Run 6.
- **Testing required:** the on-device checklist, plus the POS suite and click audit after any change.

### P2-4: Invoice numbers are generated in the browser
- **Problem:** `invoiceNumber()` returns `PA-<year>-<last 9 digits of the clock>`. That isn't sequential, and uniqueness isn't guaranteed by anything visible in the repo.
- **Recommended fix:** after the P1-5 baseline, move numbering to a database sequence or function with a unique constraint.
- **Risk:** medium. This is a database change and needs the approval process.

### P2-5: Owner and staff identities are split across two Supabase projects
- **Problem:** separate passwords and allowlists make sign-in confusing and access changes error-prone, for example removing an employee in one place only.
- **Recommended fix:** document clearly now. Unifying is a long-term architectural decision, not a quick fix.

### P2-6: CI gaps (POS push trigger added Dec 9, `8a75a6b`)
- **Problem:**
  - `main` has no general checks (syntax or browser tests), and its only workflow runs on pull requests.
  - POS workflows run on pull requests, not on pushes to the production branch.
  - Two "disposable" suites need Docker with a `postgres:17` image.
- **Recommended fix:** add a small `main` workflow covering JS syntax, the browser smoke test and the holiday tests.
- **Status: added on branch.**
  - `.github/workflows/command-center-checks.yml` runs on pushes to `main` and `claude/**`, on pull requests and on demand.
  - Steps: JS syntax, the routes test, the holiday Edge Function test and the dashboard browser tests (fake database, no live services).
  - It now runs on `main`; the first run on the merge commit passed. The POS workflow gaps are unchanged.

### P3 items
- **P3-1:** `holiday-store` uses the service-role key as the guest-ID signing secret when `HOLIDAY_GUEST_ID_SECRET` is unset. Set a dedicated secret.
- **P3-2:** `pos/sql/holiday_shipping_at_100_20261205_REVIEW_ONLY.sql` would make exactly $100 ship free. The live database and storefront both use "over $100" ($100.01+). Leave it unapplied unless both are changed together.
- **P3-3:** Quotes shows a permanent "Guest quote service not configured" warning because `guest_quote_requests` is missing. Either enable the feature or hide the warning.
- **P3-4:** the production register still shows "Register (Development)" in its title and includes a "Not approved for live selling" line. Verify on device and relabel.
- **P3-5:** error notices disappear after about 4.5 seconds. Important failures should stay visible until dismissed. Data-loading failures now get a banner that stays on screen (on branch, P1-2). Save errors still use the short notice.
- **P3-6:** documentation sprawl (24 POS handoff docs) and 344 branches. Consolidate after P1-4.
- **P3-7:** the Cloudflare project `persen-pos-guest-staging` also builds every `main` commit and fails each time (seen on `af733cc`, before this work, and on every commit since). It doesn't affect admin.persenapparel.com, but it adds a red mark to each commit. Fix in the Cloudflare dashboard: stop that project building `main`.
- **P3-8:** Back Office's "Windows Epson station setup guide" links to a file on a GitHub branch of this private repository, so only people with GitHub access can open it. Move the guide somewhere staff can read it.
- **P3-9:** `pos/RELEASE-GATE.md` is outdated: it describes two iPads, a NELKO printer and a Dell print station, and still says "STAGING ONLY".
- **P3-10:** the digital receipt shows a Google review link only if one is set in Receipt Studio (`pos/pos-receipt.js`). Not checked whether it is set; the on-device checklist covers it.

---

## 4. Repair order

**Phase 2A: safe Command Center fixes. Done and live: deployed Dec 8 with your approval.** Code only, no database or deploy:
1. P1-2: resilient data loading with per-section errors.
2. P1-3: double-submit lock on all forms, and a fresh balance check before payments.
3. P2-1: block non-web files from being served.
4. P2-3: duplicate-customer warning.
5. Add the browser smoke test and a `main` CI workflow (P2-6).

**Phase 2B: POS login (P1-1).** Working again as of Dec 8; a clearer lockout message is prepared (P1-1 update). Code fixes are prepared and tested on a branch; a production POS deploy only with your explicit approval.

**Phase 2C: foundations, needing your access.**
- P1-5 schema-only dumps.
- P1-4 branch and source-of-truth rule, Cloudflare preview settings.
- P2-2 true POS staging.

**Phase 2D: POS clean-up (P2-8). Approved and deployed Dec 8 (`ed766a8`).** Relabel the staging wording, then discount support. Work on the POS branch with tests; a production POS deploy only with your explicit approval.

**Later phases:** CRM build-out (categories, filters, follow-up reminders, communication history), invoice numbering (P2-4), design modernization, and integrations (Gmail and Calendar need server-side OAuth; they aren't available to the deployed app automatically).

## 5. Deployment status
- **Command Center, Dec 8:** Phase 2A merged to `main` as `ac13817` with your approval, and published by Cloudflare to admin.persenapparel.com about 40 seconds later.
  - Checked live: the new `admin.js` is served, every dashboard file loads, repository files return 404, `/robots.txt` loads and `/api/seasonal-store` still answers. Details in TEST_REPORT.md Run 3.
  - **Not checked from here:** signing in and using the dashboard with real data. Please sign in once and look at Overview, Customers and Invoices.
- **Rollback:**
  - Cloudflare dashboard → `commandcenter` → Deployments → roll back to the deployment before `ac13817`;
  - or revert merge commit `ac13817` on `main`.
  - No database change is involved, so a rollback restores the previous behavior completely.
- **Command Center, Dec 8 (second deploy):** Customers screen merged to `main` as `8a5e7c2` with your approval.
  - Checked live: `admin.js`, `admin.css` and the home page match `main` exactly, repository files still return 404, and the GitHub checks and the `commandcenter` Cloudflare build passed. Details in TEST_REPORT.md Run 5.
  - **Not checked from here:** using the Customers screen with real data. Deleting a customer has never been tried on the real database (P2-7).
  - **Rollback:** Cloudflare → `commandcenter` → Deployments → the deployment before `8a5e7c2`, or revert `8a5e7c2`. No database change is involved.
- **POS, Dec 8:** wording and owner-discount fixes deployed with your approval: merge `ed766a8` on `pos-domain-hostname-20261119`. The Cloudflare build succeeded and Access still protects both addresses. Not seen from here: the screens behind sign-in. Rollback: redeploy `d02adc7` in Cloudflare, or revert `ed766a8`. No database change.
- **Databases, Supabase settings:** unchanged.
- **Reminder:** Cloudflare publishes `main` to admin.persenapparel.com automatically, so any future merge to `main` is a production deploy and needs your approval.

## 6. Security concerns (summary)
- Core database permission rules can't be reviewed: P1-5.
- Repo internals were public: P2-1 (fixed, live Dec 8).
- Stale Command Center previews are connected to the production database: P1-4.
- No true POS staging: P2-2.
- Service-role key is reused as an HMAC fallback: P3-1.
- **Positive findings:**
  - Private tables refuse the public key.
  - Only publishable keys are in frontend code.
  - The POS build refuses wrong databases and secret keys.
  - The POS sits behind Cloudflare Access.
  - Database functions use `SECURITY DEFINER` with an empty `search_path`, and grants are revoked from public roles.

## 7. Database changes

- **Run Dec 9 (approved): new-order email alerts on the storefront project.**
  1. *Reason:* the owner gets no email for new quote requests or online orders (the Christmas shop already emails).
  2. *Affected tables:* new `owner_order_alerts` only. `quote_requests` and `customer_orders` are read, never changed; no triggers on them.
  3. *Affected records:* the 2 existing quotes and 0 orders are recorded as "existing" so they are not emailed.
  4. *Relationships:* none on purpose, so deleting a quote or order is unaffected.
  5. *Rollback:* unschedule the job; drop `owner_alert_check_secret` and `owner_order_alerts`. Order data untouched.
  6. *Tested:* throwaway Postgres, 11 checks; fake database and email service, 13 checks; GitHub CI passed. The 2-minute schedule (pg_cron/pg_net) can only run on Supabase itself.
  7. *Approval:* given Dec 9; applied and verified (job runs; waiting for the Resend secrets).

None made. See P1-5 and P2-4 for proposed future changes. Each will follow: reason → affected tables and records → relationships → rollback plan → staging test → your approval.
