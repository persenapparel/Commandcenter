// Stand-in copy of the business for the Reports tests and pictures: made-up customers, invoices,
// quotes and site visits from Oct to Dec 2026. No real names, emails or numbers.
import { sampleData } from './command-center-harness.mjs';
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];
const id = (p, n) => `${p}${String(n).padStart(4, '0')}-0000-4000-8000-000000000000`;
const day = (m, d, h = 15) => new Date(Date.UTC(2026, m - 1, d, h)).toISOString();
export function reportsSample() {
  const t = sampleData();
  const towns = ['Port Jefferson', 'Miller Place', 'Mount Sinai', 'Rocky Point', 'Selden', 'Smithtown', 'Stony Brook', 'Ridge', ''];
  const people = ['Alex Kim', 'Jordan Reyes', 'Taylor Brooks', 'Casey Morgan', 'Riley Chen', 'Morgan Ali', 'Jamie Cruz', 'Drew Patel', 'Sky Lopez', 'Quinn Park', 'Avery Shaw', 'Rowan Diaz'];
  const orgs = ['', 'Harbor FC', 'Sound Bakery', 'North Shore Lacrosse', 'Bay Fitness', 'Elm PTA', ''];
  t.customer_contacts = people.map((name, i) => ({ id: 'rc' + i, full_name: name, email: name.toLowerCase().replace(' ', '.') + '@example.com', organization: orgs[i % orgs.length], address: towns[i % towns.length] ? `${10 + i} Main St, ${towns[i % towns.length]}, NY` : '', created_at: day(9, 1), updated_at: day(12, 1) }));
  const items = [['Gildan 18500 hoodie', 29], ['Softstyle T-shirt', 14.5], ['Team long sleeve', 21], ['Richardson 112 trucker hat', 24], ['Tank top press', 12.35], ['Business cards (250)', 45], ['Yard sign', 35], ['2XL fee', 3]];
  const invoices = [], payments = [], costs = {};
  let n = 0;
  for (let m = 10; m <= 12; m++) for (let d = 2; d <= 28; d += 2 + Math.floor(rnd() * 3)) {
    const c = t.customer_contacts[Math.floor(rnd() * people.length)], lines = [];
    const k = 1 + Math.floor(rnd() * 3);
    for (let j = 0; j < k; j++) { const [name, price] = pick(items); lines.push({ name, quantity: 1 + Math.floor(rnd() * 24), unit_price: price, size: 'M' }); }
    const total = Math.round(lines.reduce((a, l) => a + l.quantity * l.unit_price, 0) * 100) / 100;
    const inv = { id: id('ri', ++n), invoice_number: 'PA-INV-' + (50000 + n), document_type: 'Invoice', status: rnd() < 0.6 ? 'Paid' : rnd() < 0.5 ? 'Sent' : 'Draft', total, subtotal: total, tax_amount: 0, due_date: day(m, Math.min(28, d + 14)).slice(0, 10), customer_name: c.full_name, customer_email: c.email, contact_id: c.id, customer_organization: c.organization, line_items: lines, created_at: day(m, d) };
    invoices.push(inv);
    if (inv.status === 'Paid') payments.push({ id: id('rp', n), invoice_id: inv.id, amount: total, method: pick(['Cash', 'Venmo', 'Card']), received_on: day(m, Math.min(28, d + 2)).slice(0, 10) });
    else if (inv.status === 'Sent' && rnd() < 0.5) payments.push({ id: id('rp', n), invoice_id: inv.id, amount: Math.round(total / 2), method: 'Venmo', received_on: day(m, Math.min(28, d + 1)).slice(0, 10) });
    if (rnd() < 0.5) costs[inv.id] = Math.round(total * (0.4 + rnd() * 0.2) * 100) / 100;
  }
  const kinds = [['shop_order', 'Shop order'], ['group_order', 'Group order'], [null, 'Custom design'], ['web_design_quote', 'Web design quote'], ['reorder', 'Reorder'], [null, 'Multiple apparel designs']];
  const landings = [['/areas/port-jefferson', 'www.google.com'], ['/custom-hoodies', 'www.google.com'], ['/', 'l.instagram.com'], ['/', null], ['/areas/miller-place', null], ['/web-design', 'www.bing.com'], ['/es/areas/selden', 'www.google.com']];
  const quotes = [];
  for (let i = 0; i < 26; i++) {
    const c = t.customer_contacts[i % people.length], [kind, category] = pick(kinds), [landing, referrer] = pick(landings);
    const m = 10 + Math.floor(i / 9), d = 1 + (i * 3) % 27;
    const ds = { ...(kind ? { kind } : {}), ...(i > 4 ? { attribution: { landing, referrer, ...(i % 7 === 0 ? { utm_source: 'flyer', utm_medium: 'print', utm_campaign: 'fall-teams' } : {}) } } : {}) };
    quotes.push({ id: id('rq', i), user_id: 'u' + i, name: c.full_name, email: c.email, category, quantity: 12, details: 'Stand-in request', status: pick(['New', 'Quoted', 'Approved', 'Closed']), created_at: day(m, d, 13), design_summary: ds });
  }
  const events = [];
  let s = 0;
  for (let m = 10; m <= 12; m++) for (let d = 1; d <= 28; d++) {
    const visits = 3 + Math.floor(rnd() * 9);
    for (let v = 0; v < visits; v++) {
      const sid = id('rs', ++s), [landing] = pick(landings), pages = [landing, ...Array.from({ length: Math.floor(rnd() * 3) }, () => pick(['/shop', '/lab', '/quote', '/teams', '/about', '/custom-t-shirts']))];
      pages.forEach((p, i) => events.push({ id: events.length + 1, occurred_at: day(m, d, 12 + i), event_type: 'page_view', page_path: p, session_id: sid }));
      if (pages.includes('/quote') || rnd() < 0.1) events.push({ id: events.length + 1, occurred_at: day(m, d, 16), event_type: 'quote_started', page_path: '/quote', session_id: sid });
      if (pages.includes('/lab')) events.push({ id: events.length + 1, occurred_at: day(m, d, 17), event_type: 'design_lab_opened', page_path: '/lab', session_id: sid });
    }
  }
  t.business_invoices = invoices;
  t.invoice_payments = payments;
  t.quote_requests = quotes;
  t.site_analytics_events = events;
  t.cc_pricing = [{ key: 'job_costs', value: costs }];
  t.cc_expenses = [{ id: 'x1', amount: 312.4, category: 'Blanks', vendor: 'S&S', spent_on: '2026-12-03' }, { id: 'x2', amount: 95, category: 'Transfers', vendor: 'Ninja', spent_on: '2026-12-09' }, { id: 'x3', amount: 60, category: 'Supplies', vendor: 'Amazon', spent_on: '2026-11-19' }];
  t.group_orders = [{ id: 'g1', title: 'Harbor FC spring', status: 'Open', created_at: day(12, 10) }];
  t.proofs = [{ id: 'pf1', title: 'Bakery tee front', status: 'Waiting', created_at: day(12, 20) }, { id: 'pf2', title: 'Lacrosse hoodie', status: 'Changes requested', created_at: day(12, 12), responded_at: day(12, 14) }];
  t.design_approvals = [{ id: 'da1', title: 'PTA fun run shirt', status: 'Waiting', approver_label: 'Principal', created_at: day(12, 22) }];
  t.gift_cards = [{ id: 'gc1', balance: 25, active: true }, { id: 'gc2', balance: 50, active: true }];
  t.referral_credits = [{ id: 'rc1', status: 'Owed', amount: 10 }];
  t.affiliates = [{ id: 'af1', status: 'Pending' }, { id: 'af2', status: 'Approved' }];
  t.drop_alert_signups = [{ id: 'd1' }, { id: 'd2' }, { id: 'd3', unsubscribed_at: day(12, 1) }];
  return t;
}
// What the database summary cc_site_traffic() answers once the traffic update is on (detail mode).
export function trafficDetail() {
  return { data: {
    totals: { events: 2140, page_views: 1830, sessions: 612, sessions_with_quote_start: 71, sessions_with_quote_sent: 24 },
    daily: Array.from({ length: 31 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, '0')}`, page_views: 40 + (i * 7) % 30, sessions: 14 + (i * 5) % 12, quote_started: 2, quote_sent: 1 })),
    events: [{ type: 'page_view', count: 1830, sessions: 612 }, { type: 'quote_started', count: 80, sessions: 71 }, { type: 'add_to_cart', count: 44, sessions: 30 }, { type: 'quote_sent', count: 24, sessions: 24 }, { type: 'phone_click', count: 19, sessions: 18 }],
    pages: [{ path: '/', views: 520, sessions: 400 }, { path: '/shop', views: 300, sessions: 180 }, { path: '/areas/port-jefferson', views: 140, sessions: 120 }, { path: '/custom-hoodies', views: 110, sessions: 95 }],
    landings: [{ path: '/', sessions: 300 }, { path: '/areas/port-jefferson', sessions: 110 }, { path: '/custom-hoodies', sessions: 80 }, { path: '/areas/miller-place', sessions: 40 }, { path: '/es/areas/selden', sessions: 12 }],
    referrers: [{ host: '(direct)', sessions: 260 }, { host: 'www.google.com', sessions: 240 }, { host: 'l.instagram.com', sessions: 70 }, { host: 'www.facebook.com', sessions: 22 }, { host: 'www.bing.com', sessions: 20 }],
    campaigns: [{ source: 'flyer', medium: 'print', campaign: 'fall-teams', sessions: 31 }],
    devices: [{ device: 'phone', sessions: 430 }, { device: 'desktop', sessions: 160 }, { device: 'tablet', sessions: 22 }],
    langs: [{ lang: 'en', sessions: 590 }, { lang: 'es', sessions: 22 }],
    labels: [{ type: 'add_to_cart', label: 'Hoodie', count: 20 }, { type: 'add_to_cart', label: 'Classic Tee', count: 14 }],
    quote_pages: [{ landing: '/areas/port-jefferson', sessions: 9 }, { landing: '/custom-hoodies', sessions: 7 }, { landing: '/', sessions: 6 }]
  }, error: null };
}
