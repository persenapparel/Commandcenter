// Stand-in business for the customer book tests and pictures. Made-up people only.
import { sampleData } from './command-center-harness.mjs';

const DAY = 86400000;
export const ago = (n) => new Date(Date.now() - n * DAY).toISOString();

export function bookTables() {
  const t = sampleData();
  t.customer_contacts = [
    { id: 'c1', full_name: 'Sam Rivera', email: 'sam@example.com', phone: '(631) 555-0100', organization: 'Rivera FC', tags: 'team', internal_notes: '', stage: 'completed', created_at: ago(300), updated_at: ago(2) },
    { id: 'c2', full_name: 'Maria Lopez', email: 'maria@lopezlandscaping.example', phone: '631-555-0144', organization: 'Lopez Landscaping', stage: 'completed', created_at: ago(260), updated_at: ago(40) },
    { id: 'c3', full_name: 'Tom Becker', email: 'coach.becker@example.com', phone: '', organization: 'Harbor Lacrosse', stage: 'quoted', created_at: ago(30), updated_at: ago(10) },
    { id: 'c4', full_name: 'Tommy Becker', email: '', phone: '631 555 0177', organization: '', stage: 'new', created_at: ago(8), updated_at: ago(8) },
    { id: 'c5', full_name: 'T. Becker', email: 'tom.b@example.com', phone: '6315550177', organization: '', stage: 'new', created_at: ago(4), updated_at: ago(4) }
  ];
  t.business_invoices = [
    { id: 'i1', contact_id: 'c1', invoice_number: 'PA-2026-000000101', document_type: 'Invoice', status: 'Paid', total: 1240, customer_name: 'Sam Rivera', customer_email: 'sam@example.com', line_items: [{ name: 'Team jerseys', quantity: 31, unit_price: 40 }], created_at: ago(95) },
    { id: 'i2', contact_id: 'c1', invoice_number: 'PA-2026-000000102', document_type: 'Invoice', status: 'Paid', total: 380, customer_name: 'Sam Rivera', customer_email: 'sam@example.com', line_items: [{ name: 'Coach polos', quantity: 8, unit_price: 47.5 }], created_at: ago(72) },
    { id: 'i3', contact_id: 'c2', invoice_number: 'PA-2026-000000103', document_type: 'Invoice', status: 'Paid', total: 960, customer_name: 'Maria Lopez', customer_email: 'maria@lopezlandscaping.example', line_items: [{ name: 'Crew tees', quantity: 40, unit_price: 24 }], created_at: ago(140) },
    { id: 'i4', invoice_number: 'PA-2026-000000104', document_type: 'Invoice', status: 'Sent', total: 450, customer_name: 'Jenna Walsh', customer_email: 'jenna@walshrealty.example', customer_organization: 'Walsh Realty', line_items: [{ name: 'Embroidered quarter-zips', quantity: 10, unit_price: 45 }], due_date: ago(5).slice(0, 10), created_at: ago(20) },
    { id: 'i5', invoice_number: 'PA-2026-000000105', document_type: 'Invoice', status: 'Paid', total: 210, customer_name: 'Chris Nguyen', customer_email: 'chris@example.com', line_items: [{ name: 'Hoodies', quantity: 6, unit_price: 35 }], created_at: ago(66) },
    { id: 'e1', contact_id: 'c3', invoice_number: 'PA-E-000000021', document_type: 'Estimate', status: 'Sent', total: 1860, customer_name: 'Tom Becker', customer_email: 'coach.becker@example.com', line_items: [{ name: 'Lacrosse pinnies', quantity: 60, unit_price: 31 }], created_at: ago(18) },
    { id: 'e2', invoice_number: 'PA-E-000000022', document_type: 'Estimate', status: 'Sent', total: 720, customer_name: 'Priya Shah', customer_email: 'priya@bakery.example', customer_organization: 'Sunrise Bakery', line_items: [{ name: 'Aprons', quantity: 24, unit_price: 30 }], created_at: ago(12) }
  ];
  t.invoice_payments = [
    { id: 'p1', invoice_id: 'i1', amount: 1240, received_on: ago(90).slice(0, 10), method: 'Venmo' },
    { id: 'p2', invoice_id: 'i2', amount: 380, received_on: ago(70).slice(0, 10), method: 'Cash' },
    { id: 'p3', invoice_id: 'i3', amount: 960, received_on: ago(138).slice(0, 10), method: 'Check' },
    { id: 'p4', invoice_id: 'i4', amount: 150, received_on: ago(19).slice(0, 10), method: 'Card' },
    { id: 'p5', invoice_id: 'i5', amount: 210, received_on: ago(66).slice(0, 10), method: 'Cash' }
  ];
  t.quote_requests = [
    { id: 'q1', user_id: t.quote_requests[0].user_id, name: 'Dana Fox', email: 'dana@example.com', contact_phone: '6315550190', category: 'Dance team hoodies', quantity: 18, details: 'Two-color front', status: 'New', created_at: ago(15), design_summary: { estimated_total: 612 } },
    { id: 'q2', user_id: t.quote_requests[0].user_id, name: 'Sam Rivera', email: 'sam@example.com', contact_phone: '', category: 'Spring jerseys', quantity: 30, details: 'Same as last year', status: 'New', created_at: ago(3) }
  ];
  t.customer_activities = [
    { id: 'a1', contact_id: 'c2', channel: 'Phone', summary: 'Said they may need spring crew shirts', occurred_at: ago(45) },
    { id: 'a2', contact_id: 'c1', channel: 'Text', summary: 'Sent proof for polos', occurred_at: ago(74) }
  ];
  t.customer_orders = [];
  t.manual_business_orders = [];
  t.support_messages = [];
  t.business_tasks = [];
  return t;
}

// Christmas shop and register orders (served by the Pages Functions in real life).
export const seasonalDashboard = {
  online: [
    { id: 'x1', created_at: ago(9), contact_name: 'Tommy Becker', phone: '631-555-0177', email: '', items: [{ name: 'Holiday crewneck', color: 'Red', size: 'L', qty: 2 }], total: 9000, paid: 9000, refunded: 0, status: 'fulfilled', method: 'venmo', fulfillment: 'pickup' },
    { id: 'x2', created_at: ago(70), contact_name: 'Rob Klein', phone: '516-555-0133', email: 'rob@example.com', items: [{ name: 'Holiday beanie', color: 'Navy', qty: 3 }], total: 7500, paid: 7500, refunded: 0, status: 'fulfilled', method: 'venmo', fulfillment: 'pickup' }
  ],
  pos: [{ id: 'w1', created_at: ago(1), total: 2500, net: 2500, method: 'cash' }]
};
export const registerOrders = [];

export async function routeOrders(page) {
  await page.route('**/api/seasonal-store/dashboard', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(seasonalDashboard) }));
  await page.route('**/api/register-orders/list', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(registerOrders) }));
}
