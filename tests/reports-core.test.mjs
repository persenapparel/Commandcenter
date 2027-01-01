// Reports math (reports-core.js) on a small stand-in copy of the business. No database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const R = createRequire(import.meta.url)('../reports-core.js');

const NOW = new Date('2027-01-01T15:00:00').getTime();
const range = R.customRange('2026-12-01', '2026-12-31');
const at = d => d + 'T15:00:00.000Z';
const data = {
  contacts: [
    { id: 'c1', full_name: 'Ana Ortiz', email: 'ana@example.com', address: '12 Main St, Port Jefferson, NY 11777' },
    { id: 'c2', full_name: 'Ben Lee', email: 'ben@example.com', address: '4 Oak Ave, Miller Place NY' },
    { id: 'c3', full_name: 'Cara Diaz', email: 'cara@example.com', address: '' }
  ],
  invoices: [
    { id: 'i0', contact_id: 'c1', customer_name: 'Ana Ortiz', customer_email: 'ana@example.com', document_type: 'Invoice', status: 'Paid', total: 100, created_at: at('2026-11-10'), line_items: [{ name: 'Gildan hoodie', quantity: 2, unit_price: 50 }] },
    { id: 'i1', contact_id: 'c1', customer_name: 'Ana Ortiz', customer_email: 'ana@example.com', document_type: 'Invoice', status: 'Paid', total: 200, tax_amount: 0, created_at: at('2026-12-05'), line_items: [{ name: 'Team T-shirts', quantity: 10, unit_price: 15 }, { name: '2XL fee', quantity: 1, unit_price: 50 }] },
    { id: 'i2', contact_id: 'c2', customer_name: 'Ben Lee', customer_email: 'ben@example.com', document_type: 'Invoice', status: 'Sent', total: 300, due_date: '2026-12-01', created_at: at('2026-12-10'), line_items: [{ name: 'Hoodie press, 2 color', quantity: 10, unit_price: 30 }] },
    { id: 'i3', customer_name: 'Cara Diaz', customer_email: 'cara@example.com', document_type: 'Invoice', status: 'Draft', total: 100, created_at: at('2026-12-20'), line_items: [{ name: 'Trucker hat', quantity: 4, unit_price: 25 }], public_notes: 'Website shop order abcd1234' },
    { id: 'e1', customer_name: 'Ben Lee', document_type: 'Estimate', status: 'Sent', total: 999, created_at: at('2026-12-11'), line_items: [] },
    { id: 'v1', customer_name: 'Ben Lee', document_type: 'Invoice', status: 'Void', total: 999, created_at: at('2026-12-11'), line_items: [] }
  ],
  payments: [
    { invoice_id: 'i0', amount: 100, received_on: '2026-11-10' },
    { invoice_id: 'i1', amount: 200, received_on: '2026-12-06' },
    { invoice_id: 'i2', amount: 100, received_on: '2026-12-15' }
  ],
  orderPayments: [{ order_id: 'o1', amount: 25, received_on: '2026-12-15' }],
  tips: [{ invoice_id: 'i1', amount: 5, received_on: '2026-12-06' }],
  expenses: [{ amount: 40, category: 'Blanks', spent_on: '2026-12-03' }, { amount: 10, category: 'Ink', spent_on: '2026-11-03' }],
  jobCosts: { i1: 80 },
  quotes: [
    { id: 'abcd1234-0000-0000-0000-000000000000', email: 'cara@example.com', name: 'Cara', created_at: at('2026-12-19'), design_summary: { kind: 'shop_order', attribution: { landing: '/areas/port-jefferson', referrer: 'www.google.com' } } },
    { id: 'q2', email: 'ben@example.com', name: 'Ben', created_at: at('2026-12-08'), category: 'Multiple apparel designs', design_summary: [] },
    { id: 'q3', email: 'zed@example.com', name: 'Zed', created_at: at('2026-12-09'), design_summary: { kind: 'web_design_quote', attribution: { landing: '/web-design', referrer: 'l.instagram.com' } } },
    { id: 'q4', email: 'ana@example.com', name: 'Ana', created_at: at('2026-12-04'), design_summary: { attribution: { landing: '/', utm_source: 'flyer', utm_medium: 'print' } } },
    { id: 'old', email: 'x@example.com', created_at: at('2026-10-01') }
  ]
};

test('date presets and buckets', () => {
  const m = R.presetRange('month', NOW);
  assert.equal(R.ymd(m.from), '2027-01-01');
  const lm = R.presetRange('last-month', NOW);
  assert.equal(R.ymd(lm.from), '2026-12-01'); assert.equal(R.ymd(lm.to), '2027-01-01');
  assert.equal(R.buckets(range, 'day').length, 31);
  assert.deepEqual(R.buckets(R.customRange('2026-01-01', '2026-12-31'), 'month').length, 12);
  assert.equal(R.autoGroup(range), 'day');
  const p = R.previousRange(range);
  assert.equal(p.to, range.from); assert.equal(range.to - range.from, p.to - p.from);
  assert.equal(R.customRange('2026-12-31', '2026-12-01'), null);
});

test('product types and towns', () => {
  assert.equal(R.productType('Gildan 18500 hoodie'), 'Hoodies');
  assert.equal(R.productType('Team 365 performance long sleeve'), 'Long sleeves');
  assert.equal(R.productType('Tank top press'), 'Tanks');
  assert.equal(R.productType('Loughlin Manufacturing T-shirts'), 'T-shirts');
  assert.equal(R.productType('2XL fee'), 'Fees & extras');
  assert.equal(R.productType('Trucker hat'), 'Hats');
  assert.equal(R.townOf('1 Main St, Port Jefferson Station, NY'), 'Port Jefferson Station');
  assert.equal(R.townOf('1 Main St, Port Jefferson, NY'), 'Port Jefferson');
  assert.equal(R.townOf('5 Elm, Saint James'), 'St. James');
  assert.equal(R.townOf(''), '');
  assert.equal(R.townFromPath('/areas/mount-sinai/'), 'Mount Sinai');
  assert.equal(R.townFromPath('/es/areas/port-jefferson'), 'Port Jefferson');
  assert.equal(R.townFromPath('/shop'), '');
});

test('sources of visits and quotes', () => {
  assert.equal(R.sourceOf({ landing: '/areas/ridge', referrer: 'www.google.com' }), 'Search → town page');
  assert.equal(R.sourceOf({ landing: '/custom-hoodies', referrer: 'www.bing.com' }), 'Search → service page');
  assert.equal(R.sourceOf({ landing: '/', referrer: 'l.instagram.com' }), 'Social media');
  assert.equal(R.sourceOf({ landing: '/', utm_source: 'google', utm_medium: 'cpc' }), 'Paid ad');
  assert.equal(R.sourceOf({ landing: '/', referrer: 'soundsideprintco.com' }), 'Direct or unknown');
  assert.equal(R.quoteSource({}).source, 'Not recorded');
  assert.equal(R.quoteKind(data.quotes[0]), 'Shop order');
  assert.equal(R.quoteKind(data.quotes[1]), 'Custom design');
  assert.equal(R.quoteKind(data.quotes[2]), 'Web design');
});

test('sales, customers, towns, balances and profit for December', () => {
  const r = R.build(data, range, { now: NOW });
  assert.equal(r.totals.orders, 3, 'estimate, void and November invoice left out');
  assert.equal(r.totals.invoiced, 600);
  assert.equal(r.totals.collected, 325, 'invoice payments + order payments in December');
  assert.equal(r.totals.tips, 5);
  assert.equal(r.totals.aov, 200);
  assert.equal(r.totals.customers, 3);
  assert.equal(r.totals.returningCustomers, 1, 'Ana bought in November too');
  assert.equal(r.totals.newCustomers, 2);
  assert.equal(r.totals.owed, 300, 'Ben owes 200, Cara draft 100');
  assert.equal(r.totals.grossProfit, 120); assert.equal(r.totals.margin, 60);
  assert.equal(r.totals.expenses, 40);
  assert.equal(r.totals.netAfterExpenses, 285);
  const dec10 = r.overTime.find(x => x.bucket === '2026-12-10'); assert.equal(dec10.invoiced, 300);
  assert.equal(r.overTime.length, 31);
  assert.equal(r.types[0].type, 'Hoodies'); assert.equal(r.types[0].revenue, 300);
  assert.ok(r.types.find(t => t.type === 'Fees & extras'));
  assert.equal(r.towns[0].town, 'Miller Place'); assert.equal(r.towns.at(-1).town, 'Unknown (no address)');
  assert.equal(r.aging.find(a => a.label === '31–60 days').amount, 200, 'Ben due Dec 1, 31 days late on Jan 1');
  const noDrafts = R.build(data, range, { now: NOW, includeDrafts: false });
  assert.equal(noDrafts.totals.orders, 2); assert.equal(noDrafts.totals.owed, 200);
});

test('quote funnel and sources', () => {
  const traffic = { totals: { sessions: 100, sessions_with_quote_start: 10 } };
  const f = R.funnel(data, range, traffic);
  assert.deepEqual(f.steps.map(s => s.count), [100, 10, 4, 3, 1]);
  assert.equal(f.steps[1].fromPrevious, 10); assert.equal(f.steps[2].fromPrevious, 40);
  assert.equal(f.overall, 1);
  const shop = f.rows.find(r => r.kind === 'Shop order');
  assert.ok(shop.invoiced, 'matched by the website order tag'); assert.equal(shop.paid, false);
  assert.equal(f.rows.find(r => r.name === 'Ana').paid, true);
  assert.equal(f.bySource.find(s => s.source === 'Search → town page').quotes, 1);
  assert.equal(f.bySource.find(s => s.source === 'Campaign link').paid, 1);
  assert.equal(f.byTown[0].town, 'Port Jefferson');
  const noTraffic = R.funnel(data, range, null);
  assert.equal(noTraffic.steps[0].count, null); assert.equal(noTraffic.steps[3].fromPrevious, 75);
});

test('traffic from raw events matches the database summary shape', () => {
  const ev = [
    { occurred_at: at('2026-12-02'), event_type: 'page_view', page_path: '/areas/ridge', session_id: 's1' },
    { occurred_at: at('2026-12-02'), event_type: 'quote_started', page_path: '/quote', session_id: 's1' },
    { occurred_at: at('2026-12-02'), event_type: 'quote_sent', page_path: '/quote', session_id: 's1' },
    { occurred_at: at('2026-12-03'), event_type: 'page_view', page_path: '/', session_id: 's2' },
    { occurred_at: at('2026-12-03'), event_type: 'page_view', page_path: '/shop', session_id: 's2' },
    { occurred_at: at('2026-11-03'), event_type: 'page_view', page_path: '/', session_id: 's3' }
  ];
  const t = R.trafficFromEvents(ev, range);
  assert.equal(t.totals.sessions, 2); assert.equal(t.totals.page_views, 3);
  assert.equal(t.totals.sessions_with_quote_start, 1); assert.equal(t.totals.sessions_with_quote_sent, 1);
  assert.deepEqual(t.quote_pages, [{ landing: '/areas/ridge', sessions: 1 }]);
  assert.equal(t.daily.length, 2);
  assert.deepEqual(R.trafficSources(t).map(s => s.source).sort(), ['Direct or unknown', 'Town page']);
  assert.deepEqual(R.townPages(t), [{ town: 'Ridge', path: '/areas/ridge', sessions: 1 }]);
});

test('CSV is safe to open in a spreadsheet', () => {
  const csv = R.toCSV([{ a: '=HYPERLINK("x")', b: 'Lee, Ben' }, { a: 'plain', b: 'say "hi"' }], [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]);
  assert.equal(csv, 'A,B\r\n"\'=HYPERLINK(""x"")","Lee, Ben"\r\nplain,"say ""hi"""\r\n');
});
