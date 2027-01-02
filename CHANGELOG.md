# Changelog

Significant changes to the Persen Apparel Command Center and POS. Newest first.

## 2027-01-02: Quick expense logging (branch, not live)
- 📸 from anywhere: a Receipt button in the middle of the phone's bottom bar on every page, "Snap a receipt" at the top of the menu, and the first button on Home. A home-screen shortcut (long-press the Soundside CC icon) opens ?snap=1, which shows one big "Take a photo" button (phones need a tap to open the camera).
- The card: total in large type, store (with suggestions from past stores), date, what it was for, **paid with** (card, cash, Venmo, PayPal, Cash App, Zelle, check, bank transfer, other; the last one used is remembered on that phone) and **sales tax**. The Save button shows the amount and stays in reach at the bottom. A store used before fills in its usual type ("Same as last time at this store").
- Duplicates: the same photo snapped twice is caught before it is uploaded or read again (a SHA-256 fingerprint of the photo). The same amount at the same store within a week now asks from every page (Home used to skip it); the question is on the card ("Save anyway"), not a pop-up.
- A cancelled snap's photo is removed from storage. After a save, a note at the bottom offers "Snap another", and "Which orders?" for blanks and transfers.
- Receipt reader (cc-receipt-read): also reads how it was paid (a kind only, never card numbers). Needs a redeploy to take effect; the dashboard works with the old version too.
- Database: supabase/storefront-migrations/20270102_01_quick_expense.sql (tax, paid_with, receipt_hash columns + index; a bookkeeper may delete only her own photo that no expense uses) and its ROLLBACK. Until it is applied, saves still work: tax and paid-with go into the note.
- Tests: tests/quick-expense.test.mjs, tests/sql/quick_expense_test.sql, receipt reader tests; pictures: tests/quick-expense-screenshots.mjs (CI artifact, expenses/).

## 2026-12-30: Soundside Print Co. look (branch, not live)
- Look: navy #14284B, sand #EADFC8 and orange #E4602A in place of the old blues; Archivo Expanded headings, Space Mono labels, Inter text; the crosshair Press Mark as logo, favicon and phone icon (assets/brand/). soundside.css is loaded last; the blue-to-Soundside color swap was done by a script on blue colors only (reds, greens, ambers, greys, Christmas and Venmo colors untouched).
- Name: "Soundside Print Co." in the header, sign-in screen, page title, phone icon name and the top of printed invoices, estimates, receipts and Epson tickets.
- Left as they were on purpose (owner's call): legal wording that names Persen Apparel (agreements, "signed by", "recorded by", checks payable to), Persen Rewards, @persenapparel handles, persenapparel.com addresses, marketing templates, Christmas store.
- Invoice number letters: Tools > Settings shows the letters in use (PA-INV-48271) and a preview for other letters (SPC gives SPC-INV-48271). Default stays PA. Saving writes one row (site_content cc_doc_prefix_v1) and only changes NEW numbers. Tests: tests/doc-prefix.test.mjs; preview pictures: tests/soundside-screenshots.mjs (CI artifact).

## 2026-12-23: Quote requests open properly, with pictures (branch, not live)
- Quote requests: "Show design summary" (a small box of raw code) is replaced by **Open full request**, a readable panel: each garment with size, color and quantity, every print location with its words and font, the customer's contact details, and the pictures.
- Pictures: from the matching website change, a Design Lab quote saves a preview of each printed side and any logo or photo the customer added to a new private storage bucket, quote-artwork. The panel shows them with one-hour signed links, and only from that customer's own folder. Older requests that had a picture say plainly that it was never saved.
- Database: supabase/storefront-migrations/20261223_01_quote_artwork.sql (bucket + 3 storage rules) and its ROLLBACK. Tests: tests/sql/quote_artwork_test.sql, tests/quote-details.test.mjs, one browser test.

## 2026-12-22: Stock boxes, barcodes and labels (branch, not live)

- 🏷️ Every product + color + size in Stock gets its own barcode (PA000123), made automatically, whichever screen adds it. All black medium 64000 tees share one code. Codes never change once made.
- 📦 Boxes tab: make a box (name, where it is), open it to see what's inside, tick sizes to put in or take out, then Save box. Each size sits in one box. Deleting a box only empties it.
- 🔎 Scan box at the top of Stock: a USB or Bluetooth scanner (or typing) finds the item (how many, which box, move it to another box, print its label) or opens the box.
- Labels: on any product (🏷️ Labels) or box, one per size or one per piece, on a 30-per-page sheet (2⅝ × 1 in) or a label printer (2¼ × 1¼ in). Box labels print one per page with the name, place, big code and contents.
- Stock at a glance: pieces on hand, blanks vs finished, products and sizes, boxes and sizes not boxed, running low and out, last counted, most on hand.
- Database: supabase/storefront-migrations/20261222_02_stock_boxes.sql (table stock_boxes, stock_items.barcode and box_id, the code trigger, stock_box_set_items). Rollback next to it removes boxes and codes and keeps every quantity. Tests: tests/sql/stock_boxes_test.sql (28 checks), tests/stock-boxes.test.mjs (barcode checked against python-barcode), tests/command-center-browser.test.mjs.

## 2026-12-22: Stock page, Paste a count, what an order already has (branch, not live)

- 📦 Products > Inventory is now called Stock. Same page: Blanks, Sales Products, Event Quick Tiles.
- 📋 Paste a count: paste or type a whole count, one line per product and color (`Gildan 64000 Softstyle Tee, Black, M, 12` or `Eagles Hoodie, Navy, YM 5, S 3, M 4`; commas or tabs, so a spreadsheet pastes straight in). Check it shows every line before saving: what Stock has now and after, new products, lines added together, and any line it can't read (nothing saves until those are fixed). Choose "What we counted" (replaces the number) or "A delivery that came in" (adds to it). One save, all or nothing. Sizes not in the paste stay as they are.
- Youth sizes YXS, YS, YM, YL, YXL in Stock, the size editor (tick "Youth sizes") and the count.
- Each product shows when it was last counted.
- On estimates and invoices: "📦 In stock: 10 of 13" when Stock already has what the lines need. Tap it for each line: enough, some, or a "maybe" (same kind of blank in that color, not tied to the style). Matching uses the style number (64000, 18500) or the product's own name, plus color and size. It only reads Stock: nothing is held or taken out.
- Database: new migration supabase/storefront-migrations/20261222_01_stock_count.sql (function inventory_import_count; inventory_save_size_grid takes youth sizes). No table changes. Rollback file next to it restores the size grid exactly as live before. Tests: tests/sql/stock_count_test.sql (34 checks on a local PostgreSQL, in CI), tests/stock-match.test.mjs, tests/command-center-browser.test.mjs.

## 2026-12-21: Tips on invoice payments (branch, not live)

- 💝 Record deposit / payment now has a Tip field. If you type more than is owed, the dialog says how much over it is and offers "Count the extra as a tip", which puts exactly the balance toward the invoice and the rest in Tip (Liam: $154 on $153.50 becomes $153.50 paid + $0.50 tip).
- The tip is kept apart: the invoice total, balance, Paid status, receipt balance, "Collected", sales and Rewards spend never include it. It shows as "💝 $0.50 tip" on the invoice, "+ $0.50 tip" in its payment history, "Tip · thank you!" and "Total received" on the 80mm receipt, and as its own Tips line on Money (kept out of money in and your split).
- A tip with no payment, and tips at the POS register, are not part of this change.
- Database: new migration supabase/storefront-migrations/20261221_01_payment_tips.sql (owner-only table cc_invoice_tips and function cc_record_payment_tip, which records the payment through the existing cc_record_deposit and the tip beside it, in one step). Nothing existing is altered. Rollback file next to it drops both. Tests: tests/sql/payment_tips_test.sql (36 checks on a local PostgreSQL, in CI), tests/invoice-extras.test.mjs, tests/command-center-browser.test.mjs, tests/money.test.mjs.

## 2026-12-20: Settle a past order (branch, not live)

- 🧾 Settle past order: on an old invoice the customer never signed and that still has something owed, record what they paid, the day, how, and why the rest is forgiven, then confirm with your PIN. The invoice closes as Paid and shows "Settled · $X forgiven". Its items, discount and total stay exactly as approved, the customer is no longer asked to sign, and it can't be edited, reopened or paid on top afterwards.
- Every other rule is unchanged: payments still need both signatures (or Record deposit), signed invoices still lock, and Edit still works on unsettled ones.
- Database: new migration supabase/storefront-migrations/20261220_01_settle_past_order.sql (table cc_invoice_writeoffs, function cc_settle_past_order, 'settled' in cc_document_log, and the guard functions count the forgiven amount and let only this step through). Rollback file next to it restores the Dec 20 live functions and keeps any settled records. Tests: tests/sql/settle_past_order_test.sql (runs in CI on a local PostgreSQL), tests/invoice-extras.test.mjs, tests/command-center-browser.test.mjs.

## 2026-12-20: Snap a receipt, bookkeeper login (branch, not live)

- 📸 Snap receipt (Money and Home): take a photo or pick a PDF. It is saved privately with the expense, read by AI, and the card opens with store, date, total, type and the lines filled in. Anything the AI wasn't sure of is marked "Check this". Tap Save. Blanks and transfers then ask which orders they were for, as typed expenses do. A likely duplicate (same amount, same store, within a week) asks first.
- Without an AI key, or when a photo can't be read, the card opens empty to type the total; the photo is still kept.
- 🧾 Receipt on an expense opens the photo (a private link that works for 5 minutes).
- Bookkeeper login (Ruth): a login in the new cc_bookkeepers list sees only an Expenses screen: Snap receipt, Type an expense, and the log. What a bookkeeper saves shows "Check me" on Money until the owner taps "✓ Looks right". Bookkeepers can't delete, can't change checked expenses, and see nothing else (the database enforces it).
- Server function: supabase/functions/cc-receipt-read (owners and bookkeepers only, Command Center website only). Uses Claude (claude-opus-5-5, low effort, structured answer) when ANTHROPIC_API_KEY is set; otherwise says reading is off. Not deployed.
- Database (needs owner approval): supabase/storefront-migrations/20261220_01_receipt_snap.sql adds cc_bookkeepers, cc_is_bookkeeper(), five columns on cc_expenses and the private expense-receipts bucket. Additive only; rollback file next to it. Not applied anywhere.
- Tests: tests/receipt-snap.test.mjs (browser, fake Supabase), tests/receipt-read-edge.test.mjs (server function, fake services), tests/sql/receipt_snap_test.sql (35 database checks on a local PostgreSQL). Added to the Command Center checks.

## 2026-12-17: Pickup signature, Send to production, deposits any time (branch, not live)

- ✍️ Pickup signature: on the Production line, Ready cards have "Sign & pick up". The customer signs on the screen with a finger or mouse, you type their name, and the order moves to Done. "✍️ Signature" shows it later. Invoices also have "Pickup signature" while in production.
- 🏭 Send to production: an invoice or estimate the customer hasn't signed online can go on the Production line now. It shows "Not signed online" there, and "Take out" undoes it while it is still under Approved.
- 💵 Record deposit: record money received on an invoice any time, even before the customer signs. It starts at the deposit still due (or the balance), and never more than the balance. Paying in full marks it Paid.
- Database: new migration supabase/storefront-migrations/20261217_01_pickup_signatures_and_deposits.sql (table cc_pickup_signatures, functions cc_record_pickup and cc_record_deposit, and the two payment-before-signature checks let only cc_record_deposit through). Rollback file next to it. Tests: tests/sql/pickup_deposit_test.sql, tests/invoice-extras.test.mjs.

## 2026-12-14 (night 2): Charge leftover to an order, new numbers

- 📦 Extra stock: "💵 Charge to an order" puts any amount of leftover money on an order's costs. The order screen shows it as "Leftover from …" with a Remove button, and has "💵 Charge leftover stock here".
- New invoice numbers look like PA-INV-48271, estimates PA-EST-73914 (random 5 digits, never reused). Old numbers stay as they are.
- Orders made in the Command Center from Dec 15 show a short number like PA-52608. Website and Christmas orders keep the reference that is in the customer's emails.
- No database changes.

## 2026-12-14 (night): Gang sheet costs by design, Extra stock

- Log supplies: for a gang sheet, enter its length and price, then each design's width × height (inches), how many and which order. The sheet's cost is shared by the space each design takes (with the 0.5" gap), to the cent.
- Empty space on the sheet: spread over the orders on it (default), or untick to put it under 📦 Extra stock.
- Each blanks line and each design can go to a different order, or to 📦 Extra stock.
- Money page: new 📦 Extra stock list (supplies bought but not on an order) with "Use on an order".
- No database changes.

## 2026-12-14 (late): Simpler Command Center, Log supplies
- **Fix:** tapping an order on Drafts & approvals or the Production board opened the Invoices page. It now opens the order screen. Invoices and estimates that are not signed yet are in Orders under **✍️ Waiting**, so every order opens the same way.
- **Fix:** Home could show nothing but "More numbers and alerts" until you switched pages. It now draws as soon as the page loads.
- **Shorter menu:** one line per section (Home, Orders, Customers, Money, Products, Website, Reports & apps). A section's pages show when you are in it. Drafts & approvals and Website orders left the menu: Orders → Waiting and the order screen cover them, and both pages still open from links.
- **Orders page:** the six count tiles are gone; the tabs carry the counts (Open, Waiting, Unpaid, Done, All; Rush and Late only when there are some). Details view removed (tap an order instead). Sales totals fold away. Turnaround and Refresh are small ⚙ and ↻ buttons.
- **Order screen:** the checklist sits under "What to make"; Priority & dates, Update the customer, Notes and Costs & profit fold away with a one-line summary (they stay as you left them).
- **🛒 Log supplies** (Orders, Home, Money, and on each order): pick the garment and type how many of each size; costs fill in from Pricing (S–XL, 2XL, 3XL+), change any that differ. Add gang sheets by length (price from your Ninja rates) or other transfers. Type the shipping and tax from each receipt. It saves one expense per receipt (blanks, transfers) with every line, and when it is for an order, the exact cost goes to that order.
- No database changes.

## 2026-12-14 (night): Order screen and exact expense breakdown
- **Tap an order** to open its own screen: everything in the order, a **progress bar**, counters for each piece (− / + / ✓ All), a **checklist** of steps (in-house or outsourced steps, add your own), priority and dates, **notes**, and **📣 Send the customer an update** (text, email or copy; each send is logged in the notes). It also shows what the order cost and its profit.
- Orders in the list show a small progress bar once work has started.
- **Exact expenses:** 🔗 Orders on an expense now opens **Break down this expense**. List each item on the receipt (name, type, how many, cost each or line total), then say how many of each went to which order. Tax, shipping and fees are shared out by item value to the cent; anything not used is shown as stock. The quick split by quantity is still used until the database update is applied.
- **Database (needs owner approval):** the same migration `20261214020000_order_priority_eta.sql` now also adds `progress` and `notes` to `cc_order_meta`, a new owner-only table `cc_expense_items`, and `item_id` on `cc_expense_links`. Additive only; rollback inside.

## 2026-12-14 (evening): Priority, estimated dates, outsourced jobs, Board view
- **Priority** on every order: Normal, ⬆ High, 🔥 Rush (one tap in the order, or for several selected orders). Rush orders go to the top and get a red edge.
- **Estimated dates:** each open order shows "Ready ~date" and, when shipped, "Arrives ~date", counted in working days from the day it reached its current step. **Outsourced** orders (tick the box, say who makes it) use longer times. Times are set under **⚙ Turnaround** (defaults: in-house 3 + 2 days, outsourced 7 + 7, shipping 4).
- **Needed by** date: if the estimate is after it, the order is flagged ⚠ and counted as **Late**. New Late tile, Rush and Late tabs, and Home lines for rush and late orders.
- Open orders are sorted by what to do first: rush, then late, then soonest due.
- **📣 Send update** texts the customer where the order is and the estimated date.
- **Board** view on Orders (To make / Making / Ready / Done) replaces the separate Production board in the menu (that page still opens from links).
- **Database (needs owner approval):** new owner-only table `cc_order_meta`; `cc_pricing` may hold a `production` row. Migration `20261214020000_order_priority_eta.sql` (rollback inside). Until applied, Orders work as before and estimates use the default times.

## 2026-12-14 (later): One Orders list like an online-store admin, Home to-do, quick actions
- **Orders** (menu → Orders): every order in one list — register orders, Christmas shop, website, ones you added, and invoices/estimates the customer signed. Each row shows order #, customer, total, Paid/Unpaid, To make / Making / Ready / Done, and Pickup or Ship, with the next step as one button.
- Tap a row to see the items, call/text/email, packing slip, receipt and every action. "Show details" opens all rows at once.
- Counters at the top: To make, Making, Ready for pickup, To ship, Unpaid ($). Tabs: Open, To make, Making, Ready, Unpaid, Done, All; channel filter; search.
- **Select several orders** to print packing slips together or mark them Making, Ready or Done at once (Christmas orders and shipping keep their own buttons because they involve payment or tracking).
- **Packing slips:** one page per order with tick boxes for each item; private notes are never printed.
- **Home:** quick buttons (+ Create order, + Invoice, + Estimate, + Expense, + Customer) and a To do list (to make, being made, to ship, waiting for pickup, unpaid, waiting for approval) that opens Orders on the right tab. The older numbers and alerts are under "More numbers and alerts".
- **Menu:** Home · Orders · Products · Customers · Finances · Analytics · Marketing · Online store · Apps. Phone bar: Home, Orders, Customers, Money, More. No page removed; no database change.

## 2026-12-14: Organized menu, Production line, Waiting for approval, All transactions, Recycle bin, expenses linked to orders
- **New menu, by kind of work:** Dashboard · Orders (Production line, Waiting for approval, All orders, All transactions, Invoices, Estimates, Quotes, Website orders, Christmas Store) · Customers (Customers, Inbox, Follow-Ups) · Products (Apparel, Inventory, Pricing) · Money (Money, Receipts) · More (Website Editor, Site Studio, Seasonal Studio, Marketing, Analytics, Intelligence, Tools). Phone bottom bar: Dashboard, Production, Customers, Money, More. No page was removed.
- **Production line:** invoices and estimates the customer signed, plus website and hand-entered orders, in Approved → Printing → Ready → Done. Ready invoices get "Picked up" or "Shipped". Cards show what is still owed and, when expenses are linked, cost and profit.
- **Waiting for approval:** documents that need your approval, ones waiting for the customer to sign, and open quote requests.
- **All transactions:** payments in, expenses, invoices and estimates, website and hand-entered orders, and quote requests in one searchable list. Payments can be edited (receipt updated to match); any of these can be deleted with your PIN. Deleted items go to the **Recycle bin** and can be restored.
- **Expenses → orders:** on a blanks or transfers expense, tick the orders it was for, how many and what kind; the cost splits by quantity (or type your own $). The order card shows the cost and profit.
- **Dashboard:** new tiles at the top (to make, ready, waiting for approval, still owed, paid and spent this month).
- **Database (approved Dec 14, applied):** `business_invoices.production_stage`; owner-only tables `cc_recycle_bin` and `cc_expense_links`; PIN-checked functions `cc_trash`, `cc_restore`, `cc_edit_payment`. Migrations `20261214000000_production_line_recycle_bin.sql`, `20261214010000_expense_order_links.sql`. Nothing existing was dropped or renamed.
- Register sales and Christmas orders: void/edit and the cash drawer button come in the next step (POS).
- Tests: `tests/workflow.test.mjs` (6), browser tests updated for the new menu.

## 2026-12-11: Money page: where the business money goes (live Dec 12)
- **New page: Orders & Money → Money.** For the last 7 days, this month, last month, this year or all time: money in (every paid sale: Christmas shop, in-person POS, website, invoice payments, paid orders you added), minus what you spent, minus your pressing pay, = profit left to split.
- **Your pressing pay:** $1.50 per piece sold (pieces counted from each sale; partly paid sales count part of their pieces). Paid first, before the split.
- **The split (editable, must add up to 100%):** 50% personal savings, 40% business account, 10% spending money for you. The page shows "You get to keep" (pressing pay + personal savings + spending money) and "Stays in the business".
- **Expense log:** add, edit and delete what you spend (blank shirts / S&S, DTF, supplies, equipment, shipping, fees, other), with date, store and note. If spending is more than money in, nothing is split and the shortfall shows.
- **Database (approved Dec 12):** new owner-only table `cc_expenses`; `cc_pricing` may also hold a `finance` row for the split. Migration `supabase/migrations/20261211000000_money_page.sql` (rollback steps inside). Until it is applied, the page works without the expense log and says so.
- Tests: `tests/money.test.mjs` (9 tests).

## 2026-12-11: Fair $ profit per shirt, your own cost for outside jobs, 30/40 ft sheets (live Dec 12)
- Profit is now a set dollar amount per shirt on top of what it costs you: $6.50 (1–5), $6 (6–11), $5.50 (12–23), $4.50 (24–47), $4 (48–99), $3.50 (100–249), $3 (250–499), $2.75 (500–999), $2.50 (1,000+). Hoodies, crewnecks and zips make $8 more. Left chest is no longer too cheap and front + back no longer too high. Editable in Costs & profit (or switch back to % of the price).
- Not pressed from Ninja (Harsh, embroidery…)? Type what it costs you per piece and the fair price is worked out: your cost + your $1.50 handling + the profit for that order size. You can still type a different price to charge. Works at any quantity, in the Command Center and on the POS (owner only).
- Ninja's 30 ft ($179.99) and 40 ft ($210.99) gang sheets are added, so big orders keep getting cheaper.

## 2026-12-11: Market-checked prices, all from your Ninja cost (live)
- Prices checked against what local shops charge and set near the top of that range, so you make as much as possible while staying competitive.
- Basic tee blank cost lowered to $4 (2XL $5.50, 3XL+ $7). A basic full-front tee is $19 for 1, $18.50 for 6, $17 for 12, $14 for 24.
- Profit by order size: 47% for 1 piece, 45% at 6, 43% at 12, 38% at 24, 36% at 48, 34% at 50, 30% at 100, 28% at 250, 26% at 500. Minimum profit $4 a shirt. The "50% on every order under 50" rule is off (you can turn it back on in Costs & profit).
- Hoodies, crewnecks and zips are raised 15% (they sell for more everywhere). Changeable in Costs & profit.
- Every price comes from your Ninja cost, 100+ pieces too. When Harsh makes an order, type your own price on the quote (Command Center and POS). Harsh-based suggestions can be turned back on in Costs & profit.
- Saved settings still on the old starting numbers are moved to the new ones; numbers you changed yourself are kept.

## 2026-12-11: Fair 100+ prices from Harsh's costs (live; Harsh suggestions off by default)
- **100+ pieces now get a suggested price** (Command Center → Pricing → Quote a job, and POS Quick Quote): (Harsh's price + shipping + your handling fee) plus profit by order size, rounded up. You check it and keep it or type your own price.
- **Harsh's prices (from the owner, Dec 11):** tees $7, long sleeves $10, hoodies $12 DTF / $17 embroidery. New "Harsh embroidery" column on My garments (and POS Settings). Garments with no Harsh price still ask you for the price. Saved settings still holding the old starting numbers (tees $8, hoodies $15) are updated; numbers you changed are kept.
- **Handling fee:** $1.50 a piece (yours, like pressing pay). **Profit on top:** 40% at 100+, 35% at 250+, 30% at 500+, 25% at 1000+. All editable on Costs & profit and in POS Settings.
- **Shipping:** type Harsh's shipping for the whole order and it's split across the pieces; until then a $1-a-piece estimate is used and the quote says so.
- **Decoration:** DTF or embroidery, named on the invoice lines. Bigger sizes add the same size fees Harsh charges (2XL +$2.50 …).
- Examples at 100 with estimated shipping: tee $13.50, long sleeve $17.50, hoodie $20.50 DTF / $27.50 embroidery (you make $5.50 / $6.50 / $7.50 / $9.50 a piece).
- **One smooth price scale (owner, Dec 11):** from one quantity step to the next (1, 6, 12, 24, 48, 50, 100, 250, 500, 1000) the price per piece drops at most 20%, whoever makes it, so there's no cliff at 100 (99 shirts never cost more than 100). It only ever raises prices. Example, tee front + back: 48 $23 → 50 $19 → 100 $15.50 → 250 $13 → 500 $12.50 → 1000 $12. Quotes say when a price was raised and from what. Setting: "Smooth price scale" on Costs & profit and in POS Settings (0 = off).
- The in-app price sheet shows suggested 100+ prices; the printed/copied customer sheet still says "call for price" so you can finalize shipping first.

## 2026-12-10: Pricing for everything you sell; POS keeps only Quick Quote for pricing (live Dec 10)
- **Catalog:** 51 popular S&S Activewear blanks (tees, long sleeve, performance, tanks, crewnecks, hoodies, zips, quarter-zips, polos, youth, pants/shorts, jackets, hats, bags) plus the 5 original basic garments, grouped by type and searchable ("gildan hoodie", "18500", "polo") in Command Center → Pricing and in POS Quick Quote. Costs are typical S&S prices entered from general knowledge, not read from the owner's S&S account; check and edit them on My garments. (`pricing.js`, `pricing-ui.js`, POS `quick-quote.js`)
- **Size add-ons:** 2XL +$2.50, 3XL +$4, 4XL +$5.50, 5XL +$7 (5XL is new). Editable on Costs & profit and in POS Settings. Hats and bags are one size.
- **100+ pieces:** no automatic price. Quick Quote and Quote a job ask for your price per piece; the owner sees the bulk supplier's usual cost (tee about $8, hoodie about $15). The price sheet shows "You set" / "Call".
- **Bug fix:** the price ladder could drop below the $6 minimum profit at 48 pieces for cheap blanks; smaller quantities are now raised instead.
- **Owner rule: under 50 pieces, at least 50% profit** (price at least double the cost), even if the tiers are set lower. Editable: "Orders under (pieces)" and "…keep at least this profit (%)". Default tiers 12/24/48 are now 50%; a new 50+ tier is 40%.
- **Discounts on quotes:** an extra % or $ off, and an in-person discount: the quote shows the standard price (10% higher; % editable) and then takes 10% off, so the customer pays your normal price. Works in Command Center → Pricing → Quote a job (saved onto the draft estimate/invoice with a note) and in POS Quick Quote (printout and Add to sale; sale total matches the quote to the cent). Owner sees profit after discounts and a warning if it loses money.
- **Fix:** POS Quick Quote wasn't passing the owner's typed 100+ price into the quote; it does now.
- **Smoother prices:** a job just past a full gang sheet no longer pays for the whole extra sheet (the leftover goes to other orders), and a bigger order never costs more per piece than a smaller one. Checked for every garment and every quantity from 1 to 99.
- **POS:** Custom Estimates and Invoice Management buttons and Quick Quote's "Make an estimate" are removed; their switches are gone from POS Settings. Christmas pre-orders stay (they still use the invoice service behind the scenes).
- Saved price lists keep working: garments you saved stay as they are, new catalog items are added, removed ones stay removed. No database changes.

## 2026-12-10: Customers hub: one place per customer (live Dec 10)
- **One menu item:** "Customer Accounts" is folded into Customers. Website accounts with no customer record are listed at the bottom of the Customers list with "Make customer record". (`admin.js`)
- **Customer page:** tapping a customer opens their own page (address `#customer=<id>`, Back returns to the list) with: progress stage, login account panel, files, details + address, notes you can edit or delete, follow-ups, estimates/invoices/orders/quotes, print, Email/Call/Text, delete. (`customer-hub.js`, `customer-hub.css`)
- **Accounts:** create (or link the existing website account with the same email), send a login link, change the login email, turn the login off/on. Nothing is emailed unless you press "Send login link". New customers need an email; "Create their login account too" is ticked by default.
- **Database (approved, applied 2026-12-10 as migration `customer_hub`):** `customer_contacts` gains `account_user_id`, `stage`, `address` (existing 3 customers linked by email); edit/delete policies on `customer_activities`; new `customer_files` table and private `customer-files` storage bucket, staff only. Rollback steps are in the header of `supabase/migrations/20261210230000_customer_hub.sql`.
- **Server function:** `cc-customer-account` (Supabase, sign-in required, staff only, refuses staff emails). Source in `supabase/functions/cc-customer-account/`.
- Tests: new `tests/customer-hub.test.mjs`; browser tests updated for the merged menu and full-page customer view.

## 2026-12-08: Customers screen: find, select, edit, delete (branch `claude/busy-rubin-vn3guy`, not live yet)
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
