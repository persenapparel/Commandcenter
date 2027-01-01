# Site traffic: what the website needs (for the website thread)

Command Center > Reports reads `site_analytics_events` and `quote_requests.design_summary.attribution`.
Nothing here is live. Steps, in order, each only with Luke's yes:

1. Apply `supabase/storefront-migrations/20270101_02_site_traffic.sql` on the storefront project
   (rollback: `..._ROLLBACK.sql`; tested in `tests/sql/site_traffic_test.sql`).
2. On the website, load `soundside-track.js` in place of the current page-view code, with
   `window.SOUNDSIDE_TRACK = { url, key, detail: true }`. Before step 1 use `detail: false`.
3. Call `SoundsideTrack.event(...)` at these moments:
   - quote form opened: `quote_started`; quote sent: `quote_sent`; web design form sent: `web_design_quote_sent`
   - Design Lab opened: `design_lab_opened`; design saved: `design_saved`
   - shop: `add_to_cart` (label = product name, value_cents), `checkout_started`, `order_sent`
   - `group_order_started`, `team_store_joined`, `drop_alert_joined`, `language_switch`
   Phone, email, Instagram and Google review links are counted on their own.
4. When a quote, shop order, group order or web design request is saved, add
   `attribution: SoundsideTrack.attribution()` inside `design_summary` (only when it is an object).
5. Optional: Cloudflare Web Analytics token from Luke's own Cloudflare account as `cfToken`.

Privacy: no cookies, no IP, no user agent, no names or emails; query strings and private-link codes
are cut from paths; Do Not Track / Global Privacy Control sends nothing.
