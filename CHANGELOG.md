# Changelog

Significant changes to the Persen Apparel Command Center and POS. Newest first.

## 2026-12-08: Phase 2A Command Center fixes (branch `claude/busy-rubin-vn3guy`, not deployed)
- **Loading (P1-2):** one failing data source no longer blanks the dashboard. Each source loads on its own and keeps its last good data. A banner in each affected section names what failed and offers Try again. Overview shows "—" instead of a misleading 0. (`admin.js`, `admin.css`)
- **Double saves (P1-3):**
  - Forms ignore a second submit while saving, and buttons are disabled until the save finishes. (`admin.js`, `marketing-ui.js`)
  - Invoice and order payments re-read the current balance just before saving and refuse an overpayment. (`admin.js`)
- **Duplicate customers (P2-3):** a warning appears before creating a customer whose email or phone already exists. (`admin.js`)
- **Public repo files (P2-1):** `_routes.json` and `functions/_middleware.js` return 404 for SQL, tests, docs, workflows and server source. Dashboard files are served as before.
- **Checks (P2-6):**
  - New `.github/workflows/command-center-checks.yml`.
  - New `tests/command-center-browser.test.mjs`, `tests/command-center-routes.test.mjs` and `tests/helpers/command-center-harness.mjs`.
- No database, Supabase, Cloudflare or POS changes. Nothing deployed.

## 2026-12-08: Phase 1 audit
- Added `PROJECT_STATUS.md` (architecture, prioritized findings, proposed repair order), `TEST_REPORT.md` (actual test results) and this changelog.
- No application code, database, Cloudflare or Supabase changes.
