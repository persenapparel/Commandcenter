# Changelog

Significant changes to the Persen Apparel Command Center and POS. Newest first.

## 2026-12-10 (late) — POS live: new customer checkout page

Live as `8c249c8` on `pos-domain-hostname-20261119`. The cashier now opens the clean Cash / Venmo /
Apple Pay customer page at `https://9eac52b3.commandcenter-4yg.pages.dev/pos-guest/` (built from `8b0b77b`).
The Cloudflare `POS_GUEST_ENTRY_URL` setting could not be changed, so the address is pinned in
`pos/build-pages.mjs` (`PRODUCTION_GUEST_ENTRY`); the setting is still checked and a bad value still stops
the build. Rollback: set `PRODUCTION_GUEST_ENTRY` back to `https://7d86da09.commandcenter-4yg.pages.dev/pos-guest/`
and merge, or redeploy `b774cf8`. Security rules for the page are unchanged except that they now allow
pos.persenapparel.com to show it and the page's own images to load. Not yet checked: a real swivel on the iPad.

## 2026-12-10 (evening) — POS live: clean Square-style look and show tools

Live on pos.persenapparel.com as `b774cf8` on `pos-domain-hostname-20261119` (owner approved Dec 10).
Includes everything below from `claude/pos-quickquote-20261210`, plus:

- **Clean look** (new default Appearance): white screens, big product tiles, cart on the right,
  Square-style Employee Home; back office and dashboard match. Holiday and Simple black still selectable.
- **Apple Cash is shown as "Apple Pay"** on screens and reports. Stored values unchanged.
- **Show tools:** hold / resume a sale, Venmo and Apple Pay scan-to-pay QR, today's sales + goal,
  end-of-show cash count (over / short), no-internet banner that pauses Hand to Customer.
- No database changes. Rollback: redeploy `71b9cdf` in Cloudflare Pages (persen-pos-staging).
- Checked after deploy: Cloudflare build OK; Access still required on every address; 25/25 local test
  groups on the live commit; production build loads all six pages with no script errors; signed-out
  callers can't read sales/checkouts/stock; no server errors in the logs. Not yet checked: a real sale
  on the iPad and scanning the QR with a phone.

## 2026-12-10 (night) — POS: Quick Quote, Settings, invoices, pre-orders

POS branch `claude/pos-quickquote-20261210` (now live, see above).

- **Quick Quote** (Employee Home tile + button on the sales screen): prices custom printing from the
  Command Center price list. Tee, full front + back, 12 pcs = $29.00 each / $348.00. Owner-only cost/profit line.
  Add to sale (owner shift), make an estimate, or print for the customer.
- **Settings page** (`settings.html`, owner sign-in): quick amount buttons, discount buttons, lock time,
  Quick Quote on/off + quantities, feature switches, full price list. Saving needs the owner PIN.
- **Christmas pre-orders**: pick product, sizes (sold-out allowed), quantity, customer → opens a filled-in
  invoice → Draft in Command Center → owner approves with PIN → customer pay link.
- Tests: 24/24 local groups pass; new unit, edge and mock-browser tests; GitHub checks green.

LIVE now (server functions, deployed tonight):
- New `pos-settings` (POS project) and `pos-pricing-source` (Command Center project). Checked live: other
  websites refused, non-owner refused, fake signatures refused.
- `pos-showroom-estimate` and `pos-estimate-destination` updated: the live register can save **draft invoices**
  (INV-POS numbers) after owner badge + PIN; never printed or emailed from the register. Smoke-tested live
  (fails closed on bad requests). A real invoice from the iPad has NOT been tested yet.

Not done: card payments (needs a card processor account), Epson hardware check (owner on site).

## 2026-12-10: Storefront checkout: account button was invisible (fix ready, not live)
- On the checkout choice screen ("How would you like to check out?") the "Sign in or create an account" button had dark green text on a dark green button, so customers could not see it. Fixed in `campaign/store.css`; the guest form's account link now also keeps the bag. Guest checkout unchanged.
- Branch `fix/checkout-account-button-20261210` (`05d3ede`) on `persenapparel/website`. Checked on the live site with the new files swapped in (phone size, no errors); storefront tests 6/6. Publishing to persenapparel.com was refused by the session's permission check; it needs the owner's OK.

## 2026-12-10: Estimates & invoices clean-up, PIN approval (LIVE)
- **Live (owner said "okay"):** database change `cc_owner_approvals` applied to the storefront project; owner PIN set (stored only as a hash); `main` fast-forwarded to `99e3419`. Live database check in a thrown-away transaction: wrong PIN refused, right PIN approved, edit returned it to Draft with the new total, delete worked. Live site: new files load (200), no page errors; the pay page loads the classic print.
- Branch `claude/cc-approvals-20261210` (from live `main` `762a5d6`).
- **Each estimate/invoice** shows a status ("Not approved yet", "Approved · waiting for the customer to sign", "Customer signed ✓") and the main buttons: Edit, Approve & send, PDF, Receipt PDF, Epson receipt, Make invoice (estimates), Delete. Every older button and form is kept under "More options".
- **Approve & send** asks for the owner's PIN. The PIN is Persen Apparel's signature; the customer then signs with their email on persenapparel.com (estimates too). Pick the deposit while approving: orders of $250 or more start at 50%, smaller ones at full payment. Then send it: Gmail opens a filled-in draft, or copy the link or the message. "Send from updates email" shows as not set up yet: it needs the email service key on the storefront project.
- **Edit any time.** If it was approved or signed, saving puts it back to "not approved": approve again and the customer signs the new version. Payments stay.
- **Delete with the PIN**, including payments, receipts, signatures and the pay link. A private backup copy is kept (owner-only log).
- **Pay page:** once approved, the link opens. It asks the customer to sign first, then shows the ways to pay. When the customer signs, the document becomes Sent by itself. New "Invoice PDF" / "Receipt PDF" buttons use the classic invoice look.
- **Receipts:** "Receipt PDF" in the classic invoice look on invoices and the Receipts page; the Epson receipt and the old print stay.
- **Database (`supabase/storefront/cc_owner_approvals.sql`)**: PIN stored only as a bcrypt hash (5 wrong tries = 15-minute lock); approve / edit / delete functions; one active agreement per document; estimates can be signed. Tested on a local copy of the production schema (`tests/sql`, 40+ checks). Rollback notes in `cc_owner_approvals_ROLLBACK.sql`.

## 2026-12-10: Pricing page (LIVE since `762a5d6`)
- **Update 2:** you can now price any design size. Each spot (front, back, left sleeve, right sleeve) takes a saved size (left chest 4.5×4.5, full front 10×10, oversized front 12×14, full back 10×10, oversized back 12×16, back neck 3×3, sleeve 3×3, down the sleeve 3×12) or a custom width × height. The cost uses the real area on the gang sheet, and the invoice line names each print and its size. The price sheet lets you pick the front and back sizes. Sizes can be renamed and resized on Costs & profit. Tests: unit 12/12, browser 70/70.
- **Update (`f600a10`, same branch, still not live), from the owner's notes:**
  - **Blanks to order:** link each garment to an inventory blank (My garments) or pick one on the quote. The quote lists each size's need, what Inventory has and how many to order, e.g. "Order 8 M, you already have 2". If inventory covers it, it says "Don't order blanks". Inventory counts are only read, never changed.
  - **Same price for the customer** whoever makes it. The price always comes from the in-house cost; choosing the bulk supplier only changes your cost and profit.
  - **No supplier details:** supplier fields start at 0 for the owner to fill in, the India flag on the price sheet is gone, and the wording is now "bulk supplier". Nothing about suppliers reaches invoices.
  - **Profit:** minimum profit per shirt raised from $5 to $6 (editable). Example (tee, front + back): 1 = $29, 12 = $24, 24 = $20.50, 100 = $17.50, 500 = $17.
  - Tests: pricing unit 11/11; browser 69/69; other units 36/36.
- Branch `claude/cc-pricing-20261210` (`cf762c5`, based on live `main` `16c10f3`). A new menu item, Orders & Money → Pricing, with five tabs:
  - **Quote a job:** garment, print locations and sizes; the cheapest way to make it (Ninja DTF or the supplier in India); price, cost and profit. It creates a draft estimate or invoice. The cost is saved privately and is never on the invoice.
  - **Price sheet:** price per shirt at 1, 6+, 12+, 24+, 48+, 100+, 250+ and 500+. The price per shirt never rises with quantity. Every price covers cost plus a $5 minimum profit. Shows "your price" next to each, plus print and copy.
  - **My garments:** blank cost for S–XL, 2XL and 3XL+, the India price, and your current prices.
  - **Costs & profit:** Ninja gang-sheet rates per sq in (starting numbers from S&S Activewear's Ninja list: 2 ft $0.034 … 20 ft $0.022); shipping; usual sheet; spacing; print sizes (front 4.5×4.5, back 10×10); pressing and supplies. India: minimum quantity, extra location, shipping, duty %, order fee. Profit % by quantity (55% at 1 down to 30% at 500+), minimum profit, rounding, 2XL/3XL extra.
  - **Profit check:** each sent invoice, charged vs cost, with losses and thin jobs flagged.
- Small jobs share a gang sheet (they pay for their own area); big jobs get the cheapest mix of sheet lengths.
- Database: `cc_pricing` (storefront project), owner-only, applied after a local test. If it can't load, the page saves in the browser and says so.
- Tests: pricing unit 8/8; browser 68/68 (3 new); other units 29/29; routes 7/7. Production publish was refused by the session's permission check until the owner says go.

## 2026-12-09: Website menu fix live; v6 features live in the Command Center
- **Website (owner approved):** `persenapparel/website` main fast-forwarded to `e7695c1` (Cloudflare Pages). Live check 48/48 (/, /events/, /#/about at 16 widths). Rollback: redeploy `0335a60`.
- **Command Center (owner approved, "finish everything"):** merge `16c10f3` on `main` (branch `claude/cc-v6-port-20261209`) brings the features from `claude/command-center-v6-20261209` into the live layout:
  - follow-up reminders; Persen Rewards on customer records; invoice filters and money summary;
  - deposits; checkout-style invoice page and shareable pay links (`checkout.html`); receipt-printer tickets and print station;
  - Tools & Plug-ins page (new "Tools" menu group); Marketing growth plan; money tiles and a needs-attention list on Today; home-screen app icon.
  - Kept the live grouped menu, Today tiles, All Orders, Fix it and receipt buttons. Left out v6's sidebar, top bar and search (`cc-shell.css` reduced to `cc-features.css`).
  - Checks: browser tests 65/65 (3 tests for the left-out v6 search/menu counts removed; one selector updated); unit tests 36/36; routes 7/7.
  - Rollback: redeploy `95f019f`.
- **Storefront database (`icxeuh…`):** three migrations applied after a local PG16 test (13 checks: owner-only access, customers and anon blocked, pay page hides notes/email/drafts).
  - `invoice_numbering`: next_invoice_number(), counters table. Existing unique index already present; 0 duplicates; 13 invoices.
  - `cc_print_station`: cc_print_jobs.
  - `invoice_checkout_links`: links table, checkout_invoice/checkout_mark_sent for anon.
  - Live check in a rolled-back transaction: pay page OK, no internal notes or email, "I paid" recorded, anon cannot read the table. Tables empty afterwards.
  - Rollback SQL is in the comments of `supabase/storefront/*_REVIEW_ONLY.sql`. The dashboard falls back to "not set up yet" if they are dropped.

## 2026-12-09: Christmas price editing live; website menu fix ready; v6 branch reviewed
- **Christmas prices (owner approved; live).**
  - The POS database function had not changed since testing (md5 78e4ed8b…). Migration `holiday_price` was applied; the live function now matches the tested one (md5 e4a3ae47…), still executable only by postgres and service_role.
  - The holiday-store `manage` endpoint passes the action through unchanged; no edge function change.
  - Command Center merge `95f019f` on `main` is live (`seasonal-tracker.js?v=20261209-prices`).
  - Live check in a transaction that was rolled back: Crewneck 4500 → 4600 worked, a stale second edit was refused, and all prices are back at Crewneck 4500, Hoodie 4500, Long Sleeve 3000.
  - Rollback: `supabase/rollback/20261209230000_holiday_manage_before_price.sql`, then redeploy `c4f7877`.
- **Website menu (repo `persenapparel/website`, branch `claude/nav-fit-20261209`, `e7695c1`; NOT live).**
  - Desktop header overflowed from 1241px to ~1440px.
  - Fix: full-width header at 1241px and up; menu button at 1241–1320px; tighter links at 1321–1519px; Call Us hidden at 1321–1459px. styles.css cache-buster bumped.
  - Checked with the new CSS swapped into the live site: 48/48 width/page checks (/, /events/, /#/about at 16 widths from 375px to 1920px), no page errors. Repo tests 6/6.
- **Review of `claude/command-center-v6-20261209` (not merged).**
  - 10 commits, 29 files: follow-up reminders, Persen Rewards, invoice numbering, a second sidebar/Today redesign, growth plan, tools, checkout pay links, deposits, thermal tickets and print station.
  - Its own tests pass 29/29.
  - It conflicts with live `main` in `_routes.json`, `admin.js`, `index.html` and the browser tests, and its sidebar/Today duplicates the live redesign.
  - Its 3 `*_REVIEW_ONLY.sql` files (storefront project) are admin-gated with RLS. The public checkout functions expose one invoice by a random token. The invoice-number unique index fails if duplicate numbers already exist.
  - Recommendation: port features one at a time onto live `main`, not merge the branch.
- **Long Sleeve:** owner chose to leave it listed as sold out.

## 2026-12-09: POS update live; price editing waiting for approval
- **POS bundle (owner approved; merge `71b9cdf` on the live POS branch, rollback `56444b3`)** `claude/pos-bundle-20261209` (`80aa08f`; POS suite 23/23 locally, GitHub POS checks passed):
  - product photos on quick tiles, from the public holiday-store catalog/media; read-only, no token, cached per tab;
  - owner-only quick amounts (+$5…+$45, Other amount); custom item name now optional ("Custom sale");
  - merged in the earlier unmerged branch `claude/pos-event-tools-20261209`: end-of-day event report and restock list in the back office, low-stock-by-size alerts on tiles, relock after 2 minutes instead of 30 seconds.
  - First publish attempt was refused by the session's permission check; published after the owner's explicit approval.
- **Christmas prices** `claude/cc-christmas-prices` (`c10ea39`):
  - migration `20261209230000_holiday_price.sql` adds owner action `price` to `holiday_manage`. It writes only `inventory_catalog.price_cents` for one Christmas product, and only if the price is still the one shown on screen. Logged in actions.
  - Local PG16: 17/17 checks. The rollback file matches the live function (md5 78e4ed8b…).
  - Christmas Store gets a "Prices" section. CC browser tests 38/38.
  - Not applied: the owner chose to leave it for now. The database change goes first, then the site.
- **Found, not fixed (other repo):** persenapparel.com at 1366px: `.nav-right` sticks out 35px on /events/ and /#/about (code in `persenapparel/website`; adding that repo to the session was refused).
- **Stock:** Winter Long Island Long Sleeve sold out in all 8 sizes (still listed). Health check 21:07 UTC: holiday-store open, ordering/guest/shipping/Venmo on, cron jobs succeeding, mail queue empty.
- **Not merged:** `claude/command-center-v6-20261209` (another session's large Command Center rework) overlaps today's live redesign. It needs a separate review.

## 2026-12-09: "Fix it" buttons (owner approved; deployed)
- Command Center merge `c4f7877`: a "🔧 Fix it" button in the top bar. It asks first, then checks the connection (no reload while offline), refreshes the sign-in and reloads with fresh files. Nothing is deleted. Browser tests 37/37, routes 7/7, GitHub checks passed.
- POS merge `56444b3` on `pos-domain-hostname-20261119`: a "🔧 Fix it" button at the bottom-left of the register.
  - It is refused while the customer has the iPad or while the register is saving.
  - It warns that an unpaid cart (checkout not started) will be cleared, and says that an open checkout comes back.
  - It never touches storage, the database or sign-out. Exposes a read-only `window.PersenPOSRegisterState()` (counts only).
  - The customer overlay (z-index max) covers it. New test `pos/tests/fix-it.test.cjs` (4). POS suite 23/23 locally; GitHub POS checks passed.
- Rollback: redeploy `8e73105` (Command Center) and `1bb08c8` (POS).

## 2026-12-09: Command Center redesign (owner approved; deployed)
- Merge `8e73105` on `main`: the 20 flat tabs are now 5 groups (Home; Orders & Money; Customers; Products; Website & Marketing).
  - Computer: side menu on the left. Phone: bottom bar (Home, Orders, Customers, Products, More) and a full-screen grouped menu.
  - "Overview" is now "Today", with tappable to-do tiles. Renamed: Store Tracker → Christmas Store, Orders → Website Orders. Every screen and feature is kept.
  - New layout.css. Cache-busters were added for admin.js, all-orders.js and seasonal-tracker.js. No database changes.
- Tests: browser 36/36 (2 new: phone menu, Today tiles), routes 7/7. Live check: new index.html, admin.js and layout.css are served. Rollback: redeploy `3bcaeeb`.

## 2026-12-09: Edit Christmas order details (owner approved; deployed)
- POS project migration `holiday_order_details` (file `supabase/migrations/20261209220000_holiday_order_details.sql`): adds owner action `details` to `public.holiday_manage`. It changes only name/email/phone/gift message, plus the address for shipping orders not yet shipped. It is logged in `holiday_shop.actions` and sends no customer email. Other actions are unchanged. No table, policy or grant changes (grants still postgres + service_role).
- Verified: the pre-change live function matched the rollback file (prosrc md5 a653fbaa…); after apply, the live md5 is 78e4ed8b…, the same as tested. A live invalid call was rejected with no write. Local PG16: 24/24 checks, and the rollback restores the original.
- Command Center merge `3bcaeeb`: "✏️ Edit details" on Christmas orders in All Orders. Browser tests 34/34, routes 7/7.
- Rollback: run `supabase/rollback/20261209220000_holiday_manage_before_details.sql` on the POS project; redeploy `f0fda14`.

## 2026-12-09: Sales totals (owner approved; deployed)
- Merge `f0fda14` on `main`: four boxes at the top of All Orders (Today, Last 7 days, This month, Christmas shop all-time) counting money received (paid orders and register sales, less refunds), grouped by the day the order was placed. Unpaid orders not counted. No database changes.
- Browser tests 33/33, routes 7/7. Live check: new index.html and all-orders.js served. Rollback: redeploy `a082f93`.

## 2026-12-09: All Orders screen (owner approved; deployed)
- New "📋 All Orders" tab (merge `a082f93` on `main`, branch `claude/cc-all-orders`): Christmas shop, website, in-person register and owner-added orders in one list, newest first. Search, filter chips, big status buttons, tap to call/text/email, print, "Add an order" / Edit (saved to `manual_business_orders`; phone/email/price/paid kept at the top of internal notes), phone layout.
- Christmas actions use the same `holiday_manage` actions as Store Tracker. No database changes. Orders/Overview Christmas buttons now open All Orders.
- Browser tests 32/32 (7 new), routes tests 7/7. Live check: admin.persenapparel.com serves all-orders.js/.css and the new index.html. Rollback: redeploy `571b489`.

## 2026-12-09: Store Tracker shows Christmas orders first (owner approved; deployed)
- Cause of "orders not showing": the Online orders list was the last section of Store Tracker, below the stock tables.
- Merge `571b489` on `main`: Online orders section first, with count, newest first, date placed, and active-order count; script cache-busted. Browser tests 25/25; Cloudflare build and checks passed (the persen-pos-guest-staging failure is the known, unrelated one). Rollback: redeploy `ed06331`.

## 2026-12-09: Order search, Jessica's payment, phone alerts
- Searched every order table on both projects, the last 24 h of request logs (oldest kept) and the owner's Gmail. Online Christmas orders: 2 ever (D6BC2D0A today; A9FFDA4B Dec 1, cash, expired unpaid). Register sales: Dec 8 (1), Dec 6 (2). No failed order attempts in the logs. No website orders.
- Jessica's $45 Venmo arrived 1 minute after order D6BC2D0A. With owner approval, recorded it through `holiday_manage` action `paid` (same as Store Tracker): status confirmed, paid 4500, no expiry. Her "payment recorded" email is queued and goes out with the shop's next email run.
- Verizon email-to-text: accepted by Resend, never arrived. Switched phone alerts to ntfy (owner-alerts v2, migration `owner_alerts_push`), but ntfy.sh answers 429 to Supabase's shared servers on every try, so free push is not usable from Supabase. Emails are unaffected.

## 2026-12-09: Order texts + emails LIVE (owner approved)
- POS/Christmas project: table `owner_alerts_log`, owner-only read functions, vault secrets created in-database, edge function `owner-alerts` v1, job `owner-alerts` every 2 min. Storefront: `owner_alert_feed` (token-gated); storefront job `owner-order-alerts` unscheduled (its function is idle). Code merged to `main`.
- New Christmas order -> text to (631) 644-0633 (Verizon vtext). Website quote/order -> email to service@ + text. Checkout untouched.
- Verified live: test text accepted by the email service (200); a normal run returned no problems, so both databases connect. Delivery to the phone depends on Verizon; the owner confirms.
- The link code between databases was created by the POS database and handed over directly through a one-time slot, removed right after; it was never displayed.
- Rollback: `select cron.unschedule('owner-alerts')` on the POS project.

## 2026-12-09: Missing order report; Christmas orders link (not live)
- Owner couldn't find a new order. It was Christmas shop order D6BC2D0A ($45, Venmo, pickup, unpaid; hold ends Dec 10 ~11 AM ET). It is saved, the "New Christmas order" email reached the inbox, and it is listed in Command Center → Store Tracker, not Orders.
- Branch `claude/cc-christmas-orders-link` (`647dca5`): an "Open Christmas orders" button on Orders and Overview. Browser tests 24/24 passed locally. Awaiting OK to go live.

## 2026-12-09: New-order email alerts (owner approved; LIVE on storefront project, waiting for email secrets)
- Applied migrations `owner_order_alerts` and `owner_order_alerts_schedule`; deployed edge function `owner-order-alerts` v1 (`0cfd9eb`, adds optional email-to-text via `OWNER_ALERT_TEXT_TO`, 15 checks).
- Verified live: the 2-minute job runs and passes the secret check, and the checker answers "Email not configured, waiting" until the owner adds the Resend secrets.
- Branch `claude/owner-order-alerts` (`fefb994`) in Commandcenter. New edge function `owner-order-alerts`, storefront migrations in `supabase/storefront-migrations/`, tests and a CI workflow (passed on GitHub).
- How it works: every 2 minutes a scheduled check reads new quote requests and online orders and emails service@persenapparel.com. It only reads the order tables, so orders can't be blocked. Old orders are never emailed; failures retry up to 5 times.
- Database change (storefront project only): one new table `owner_order_alerts` (RLS on, admin read only) and one check function; turns on pg_cron and pg_net. Rollback: `cron.unschedule('owner-order-alerts')`, then drop the function and table.
- Needs from owner: Resend secrets `RESEND_TRANSACTIONAL_API_KEY` and `RESEND_RECEIPTS_FROM` added to the storefront project's Edge Function secrets (same values the Christmas shop uses).

## 2026-12-09: Database layout baselines
- Doc branch `fef0f1d`: structure-only snapshots of both Supabase projects in `supabase/baseline/`. No data, no keys. P1-5 updated.

## 2026-12-09: POS daily sales summary (owner approved; deployed)
- Merge `1bb08c8` on `pos-domain-hostname-20261119`; Cloudflare build and GitHub checks passed. New `pos/daily-summary.js` and test.

## 2026-12-09: Production-readiness review fixes (owner approved; deployed)
- Command Center `cd5f59c` on `main`: receipts never print private internal notes; quantities escaped. Cloudflare build and checks passed. Rollback: redeploy `4237d3b`.
- POS `8a75a6b`: POS checks run on every push to the live POS branch and `claude/pos-**`. CI-only; passed on GitHub.
- Review results: TEST_REPORT.md Run 10.

## 2026-12-09: Command Center 80 mm receipt printing (owner approved; deployed)
- Deployed: merge `4237d3b` on `main`; Cloudflare build and checks passed. Rollback: redeploy `8a5e7c2`.
- Branch `claude/cc-receipt-print` (`89e1ecf`). New `receipt-print.js`; Print receipt buttons on Orders, Quotes, Invoices and Customers; added to `_routes.json`; browser test added.

## 2026-12-09: POS clean Square-style look (owner approved; deployed)
- Deployed: merge `dfea89b` on `pos-domain-hostname-20261119`; the Cloudflare build succeeded. Rollback: redeploy `42c23d0`.
- New `pos/clean-look.css`; automatic holiday look in December only. Tests in TEST_REPORT.md Run 9.

## 2026-12-09: Customer screen shows Venmo @persenapparel and Apple Cash (631) 644-0633 (built; owner switches it on)
- Branch `claude/pos-guest-payto` (`2dd41cf`) on top of the live customer screen's commit `0e21c82`. Cloudflare preview `7b04ef14.commandcenter-4yg.pages.dev/pos-guest/`. Goes live when `POS_GUEST_ENTRY_URL` is changed in Cloudflare (steps in PROJECT_STATUS.md P2-8).

## 2026-12-09: POS phone-style PIN keypad (owner approved; deployed)
- Deployed: merge `42c23d0` on `pos-domain-hostname-20261119`; the Cloudflare build succeeded. Rollback: redeploy `776c4f4`.
- New `pos/pin-pad.js`: a 1-9 / Clear 0 ⌫ dial under every PIN field; the iPad keyboard stays closed. No database change. Tests in TEST_REPORT.md Run 8.

## 2026-12-08: POS Venmo and Apple Cash details for the cashier (owner approved; deployed)
- Deployed: merge `776c4f4` on `pos-domain-hostname-20261119`; the Cloudflare build succeeded. Rollback: redeploy `ed766a8`.
- Branch `claude/pos-venmo-applecash` (`71642da`, based on `ed766a8`). The owner-approval panel shows Venmo `@persenapparel` or Apple Cash (631) 644-0633, the amount and a Copy button. Owner badge and PIN approval unchanged. No database change.
- Tests: new `external-pay-to.test.cjs`; Apple Cash guards now require the approved details. Results in TEST_REPORT.md Run 7.

## 2026-12-08: POS wording and discount fixes (owner approved; deployed)
- Deployed to pos.persenapparel.com: merge `ed766a8` on `pos-domain-hostname-20261119`, built from `claude/pos-wording-discounts` (based on `d02adc7`). The Cloudflare build succeeded. Rollback: redeploy `d02adc7`.
- **Wording:** "Development", "Staging" and "Test" labels removed from the production POS screens and messages. The four release warnings stay in staging builds only. Owner sign-in now says "POS owner account". A refused badge sign-in mentions the 15-minute pause after 5 wrong tries.
- **Discounts:** an owner-badge shift can now hand a discounted cart to the customer. The database computes the total, and cashier badges are still refused. No database change.
- **Tests:** new `production-wording`, `handoff-discount-request` and `staff-owner-discount-sql-test.sql`. Tests that checked the old wording or the old "no discount at all" rule were updated. Results are in TEST_REPORT.md Run 6.
- **Docs:** P1-1 update (badge sign-in working again), and a P2-8 note that the live POS may be set to cash only.

## 2026-12-08: POS feature and button audit (no code changes)
- Offline click audit of the live POS code: 136 controls on 15 screens, and no control caused an error. Features found switched off or blocked are listed in PROJECT_STATUS.md P2-8. Results are in TEST_REPORT.md Run 5.
- Owner given an on-device checklist for what can only be tested with the real iPad, printer, drawer, scanner and database.
- Docs: new findings P2-8 and P3-7 to P3-10, and a warning in P1-4 about merging `main` into the POS branch.

## 2026-12-08: Customers screen deployed to admin.persenapparel.com
- Owner approved. Merged to `main` as `8a5e7c2`; Cloudflare published it automatically. Live checks passed (TEST_REPORT.md Run 5).
- Rollback: Cloudflare → `commandcenter` → Deployments → previous deployment, or revert `8a5e7c2`.

## 2026-12-08: Customers screen: find, select, edit, delete (built on branch `claude/busy-rubin-vn3guy`)
- Searchable customer list. Select a customer to open their record: edit details, Email/Call/Text, log a conversation, add a follow-up, see their history, start an estimate/invoice, or delete them. (`admin.js`, `admin.css`)
- Delete always asks first, refuses customers with linked estimates/invoices/manual orders, and only reports success when the database confirms the delete.
- Customer Accounts' "open customer" now opens that customer's record. A newly added customer opens automatically.
- Tests: 12 new browser tests; the fake database in the test harness now adds inserted rows and removes deleted ones.

## 2026-12-08: Phase 2A deployed to admin.persenapparel.com
- Owner approved. Merged to `main` as `ac13817`; Cloudflare published it automatically. Live checks passed (TEST_REPORT.md Run 3).
- Rollback: Cloudflare → `commandcenter` → Deployments → previous deployment, or revert `ac13817`.

## 2026-12-08: Phase 2A Command Center fixes (branch `claude/busy-rubin-vn3guy`)
- **Loading (P1-2):** one failing data source no longer blanks the dashboard. Each source loads on its own and keeps its last good data. A banner in each affected section names what failed and offers Try again. Overview shows "—" instead of a misleading 0. (`admin.js`, `admin.css`)
- **Double saves (P1-3):**
  - Forms ignore a second submit while saving, and buttons are disabled until the save finishes. (`admin.js`, `marketing-ui.js`)
  - Invoice and order payments re-read the current balance just before saving and refuse an overpayment. (`admin.js`)
- **Duplicate customers (P2-3):** a warning appears before creating a customer whose email or phone already exists. (`admin.js`)
- **Public repo files (P2-1):** `_routes.json` and `functions/_middleware.js` return 404 for SQL, tests, docs, workflows and server source. Dashboard files are served as before.
- **Checks (P2-6):**
  - New `.github/workflows/command-center-checks.yml`.
  - New `tests/command-center-browser.test.mjs`, `tests/command-center-routes.test.mjs` and `tests/helpers/command-center-harness.mjs`.
- No database, Supabase, Cloudflare settings or POS changes.

## 2026-12-08: Phase 1 audit
- Added `PROJECT_STATUS.md` (architecture, prioritized findings, proposed repair order), `TEST_REPORT.md` (actual test results) and this changelog.
- No application code, database, Cloudflare or Supabase changes.
