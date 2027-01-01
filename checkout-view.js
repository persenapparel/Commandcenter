'use strict';
// Persen checkout-style invoice: one clean, customer-facing order page.
// Used by the dashboard's "Checkout view" (preview + print) and by the public
// checkout.html link page. Pure rendering: everything is escaped text.
// No card details are ever collected; payment is Venmo, Apple Cash, cash or check.
(function(root){
 const esc=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
 const usd=n=>'$'+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 const day=v=>{if(!v)return '';const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));const d=m?new Date(+m[1],+m[2]-1,+m[3]):new Date(v);return Number.isFinite(d.getTime())?d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):''};
 const handle=v=>String(v||'').trim().replace(/^@/,'');
 const CSS=`*{box-sizing:border-box}body{margin:0;background:#f9f8f5;color:#0d1a31;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
.co{max-width:1040px;margin:0 auto;padding:28px 20px 60px;display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:22px;align-items:start}
.co-head{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.co-brand{display:flex;align-items:center;gap:12px;font-weight:850;letter-spacing:.06em}.co-brand img{width:46px;height:46px;border-radius:50%;background:#fff;object-fit:contain;border:1px solid #efece6}
.co-brand small{display:block;font-weight:600;letter-spacing:0;color:#5b6d8c}
.tools{align-items:center}.co-badge{display:inline-flex;align-items:center;padding:6px 12px;border-radius:99px;font-size:13px;font-weight:800;background:#f8f3e8;color:#334d7a}.co-badge.paid{background:#dff3e8;color:#1d6b43}.co-badge.due{background:#fff1d6;color:#8a5a00}.sums .deprow{color:#8a5a00;font-weight:700}
.card{background:#fff;border:1px solid #efece6;border-radius:18px;padding:22px 24px}
h1{font-size:26px;margin:0 0 2px;letter-spacing:-.01em}.muted{color:#5b6d8c}
.items{margin:16px 0 0;border-top:1px solid #f5f3ef}
.item{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:14px;align-items:center;padding:14px 0;border-bottom:1px solid #f5f3ef}
.thumb{width:52px;height:52px;border-radius:12px;background:#faf6ef;display:grid;place-items:center;font-size:22px;position:relative}
.thumb b{position:absolute;top:-6px;right:-6px;min-width:20px;height:20px;padding:0 5px;border-radius:99px;background:#5b6d8c;color:#fff;font-size:11px;display:grid;place-items:center}
.item strong{display:block}.item span{display:block;font-size:13px;color:#5b6d8c}.item .amt{font-weight:750;white-space:nowrap}
.sums{margin-top:14px}.sums div{display:flex;justify-content:space-between;padding:4px 0}.sums .total{font-size:22px;font-weight:850;border-top:1px solid #efece6;margin-top:8px;padding-top:12px}.sums .due{font-size:18px;font-weight:850;color:#b4231a}.sums .paidrow{color:#1d6b43}
.pay h2{font-size:18px;margin:0 0 4px}.amount{font-size:40px;font-weight:850;letter-spacing:-.02em;margin:6px 0 14px}
.way{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 16px;border:1px solid #efece6;border-radius:14px;margin-bottom:10px;background:#fbfcfe}
.way strong{display:block}.way span{font-size:13px;color:#5b6d8c}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:0;border-radius:11px;padding:11px 16px;font:inherit;font-weight:800;cursor:pointer;text-decoration:none;white-space:nowrap}
.btn.venmo{background:#008cff;color:#fff}.btn.dark{background:#0d1a31;color:#fff}.btn.ghost{background:#fff;color:#0d1a31;border:1px solid #e2ddd4}
.perk{margin:12px 0;padding:12px 14px;border-radius:12px;background:#fff6dc;border:1px solid #f0cf73;font-size:14px}
.note{margin-top:12px;font-size:13px;color:#5b6d8c}.done{padding:14px 16px;border-radius:14px;background:#dff3e8;color:#1d6b43;font-weight:700}
.claim{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.tools{display:flex;gap:8px;flex-wrap:wrap}
@media(max-width:820px){.co{grid-template-columns:minmax(0,1fr)}.co-head{order:-2}.pay{order:-1}}
@media print{body{background:#fff}.no-print{display:none!important}.co{grid-template-columns:1fr 1fr;padding:0}.card{border-color:#ccc}}`;
 const icon=n=>/hood|sweat|crew/i.test(n)?'🧥':/hat|cap|beanie/i.test(n)?'🧢':/jersey/i.test(n)?'🎽':/tee|shirt|sleeve/i.test(n)?'👕':'🧵';
 // inv: invoice-like object; opts: {paid, balance, payTo:{venmo,appleCash,checksPayableTo}, perk, claimed:{method,at}, mode:'preview'|'live', logo}
 function page(inv,opts={}){
  const lines=Array.isArray(inv.line_items)?inv.line_items:[];
  const est=inv.document_type==='Estimate';
  const total=Number(inv.total||0),paid=Number(opts.paid||0),bal=Math.max(0,Number(opts.balance!=null?opts.balance:total-paid));
  const payTo=opts.payTo||{},v=handle(payTo.venmo),num=inv.invoice_number||'';
  const note=encodeURIComponent((num?num+' ':'')+'Persen Apparel');
  const dep=!est&&opts.deposit&&!opts.deposit.met&&bal>0?opts.deposit:null;
  const status=est?'Estimate':bal<=0&&total>0?'Paid':dep?'Deposit due':'Payment due';
  const items=lines.map(l=>{const n=l.name||l.description||'Item';return `<div class="item"><div class="thumb" aria-hidden="true">${icon(n)}<b>${esc(l.quantity)}</b></div><div><strong>${esc(n)}</strong><span>${esc([l.name&&l.description?l.description:'',l.size?'Size '+l.size:'',l.design].filter(Boolean).join(' · '))}</span><span>${esc(l.quantity)} × ${usd(l.unit_price)}</span></div><div class="amt">${usd(Number(l.quantity||0)*Number(l.unit_price||0))}</div></div>`}).join('');
  const sums=`<div class="sums"><div><span>Subtotal</span><span>${usd(inv.subtotal)}</span></div>${Number(inv.discount_amount)>0?`<div><span>Discount${inv.discount_type==='Percent'?' ('+esc(Number(inv.discount_value))+'%)':''}</span><span>−${usd(inv.discount_amount)}</span></div>`:''}<div><span>Shipping</span><span>${Number(inv.shipping)>0?usd(inv.shipping):'Free / pickup'}</span></div>${Number(inv.tax_amount)>0?`<div><span>Tax</span><span>${usd(inv.tax_amount)}</span></div>`:''}<div class="total"><span>Total</span><span>${usd(total)}</span></div>${!est&&paid>0?`<div class="paidrow"><span>Paid</span><span>−${usd(paid)}</span></div>`:''}${!est&&bal>0?`<div class="due"><span>Balance due</span><span>${usd(bal)}</span></div>`:''}${!est&&opts.deposit?`<div class="deprow"><span>Deposit (${esc(opts.deposit.pct)}%)</span><span>${opts.deposit.met?'Paid ✓':usd(opts.deposit.due)+' due now'}</span></div>`:''}</div>`;
  const sign=opts.needsSignature?`<section class="card pay"><h2>${est?'Sign to approve this estimate':'Sign your order agreement first'}</h2><div class="amount">${usd(est?total:dep?dep.due:bal)}</div><p class="muted">Persen Apparel approved this ${est?'estimate':'order'}. Please read it and sign with your email address before ${est?'we start':'paying'}. If you don't have an account yet, you can make one with the same email.</p>${opts.signUrl?`<a class="btn dark" href="${esc(opts.signUrl)}" target="_blank" rel="noopener noreferrer">Review and sign</a>`:''}<p class="note">After you sign, come back to this link to pay.</p></section>`:'';
  const claimBtns=opts.mode==='live'&&!est&&bal>0&&!opts.needsSignature?`<div class="no-print"><p class="note">Already paid? Let Persen Apparel know:</p><div class="claim">${v?`<button class="btn ghost" data-claim="venmo">I paid with Venmo</button>`:''}${payTo.appleCash?`<button class="btn ghost" data-claim="apple_cash">I paid with Apple Cash</button>`:''}<button class="btn ghost" data-claim="cash_check">I'll pay cash or check</button></div><p class="note" id="claim-msg" role="status"></p></div>`:'';
  const pay=est?`<section class="card pay"><h2>Estimate</h2><div class="amount">${usd(total)}</div><p class="muted">This is an estimate${inv.due_date?' valid until '+esc(day(inv.due_date)):''}. Reply to Persen Apparel to approve it and we will start your order.</p></section>`:bal<=0&&total>0?`<section class="card pay"><h2>Paid in full</h2><div class="amount">${usd(total)}</div><div class="done">Thank you! This order is paid.</div></section>`:`<section class="card pay"><h2>${dep?'Pay your '+esc(dep.pct)+'% deposit to start':'Pay for your order'}</h2><div class="amount">${usd(dep?dep.due:bal)}</div>${dep?`<p class="muted">We start making your order once the deposit is in. The remaining ${usd(bal-dep.due)} is due at pickup.</p>`:inv.due_date?`<p class="muted">Due ${esc(day(inv.due_date))}</p>`:''}${opts.perk?`<div class="perk">★ ${esc(opts.perk)}</div>`:''}${opts.claimed?`<div class="done">You told us you paid with ${esc({venmo:'Venmo',apple_cash:'Apple Cash',cash_check:'cash or check'}[opts.claimed.method]||'another method')}${opts.claimed.at?' on '+esc(day(opts.claimed.at)):''}. We will confirm it soon.</div>`:''}${v?`<div class="way"><div><strong>Venmo</strong><span>@${esc(v)} · add "${esc(num)}" to the note</span></div><a class="btn venmo" href="https://venmo.com/u/${esc(encodeURIComponent(v))}" target="_blank" rel="noopener noreferrer">Pay ${usd(dep?dep.due:bal)}</a></div>`:''}${payTo.appleCash?`<div class="way"><div><strong>Apple Cash</strong><span>Send to ${esc(payTo.appleCash)} in Messages</span></div><a class="btn dark" href="sms:${esc(String(payTo.appleCash).replace(/[^\d+]/g,''))}">Open Messages</a></div>`:''}<div class="way"><div><strong>Cash or check</strong><span>${payTo.checksPayableTo?'Checks payable to '+esc(payTo.checksPayableTo)+' · ':''}pay at pickup</span></div></div>${claimBtns}<p class="note">Persen Apparel never asks for card numbers. Questions? Reply to the email or text you got this link from.</p></section>`;
  const tools=opts.mode==='preview'?`<div class="tools no-print"><button class="btn ghost" onclick="window.print()">Print / save PDF</button></div>`:`<div class="tools no-print"><button class="btn ghost" data-classic="invoice">${est?'Estimate':'Invoice'} PDF</button>${!est&&paid>0?'<button class="btn ghost" data-classic="receipt">Receipt PDF</button>':''}</div>`;
  const body=`<main class="co"><header class="co-head"><div class="co-brand">${opts.logo?`<img src="${esc(opts.logo)}" alt="">`:''}<div>SOUNDSIDE PRINT CO.<small>Custom made on Long Island</small></div></div><div class="tools">${tools}<span class="co-badge ${status==='Paid'?'paid':status!=='Estimate'?'due':''}">${esc(status)}</span></div></header><section class="card"><h1>${est?'Estimate':'Order'} ${esc(num)}</h1><p class="muted">${esc(inv.customer_name||'')}${inv.customer_organization?' · '+esc(inv.customer_organization):''}${inv.created_at?' · '+esc(day(inv.created_at)):''}</p><div class="items">${items||'<p class="muted">No items listed.</p>'}</div>${sums}${inv.public_notes?`<p class="note">${esc(inv.public_notes)}</p>`:''}</section>${sign||pay}</main>`;
  return {css:CSS,body,title:(est?'Estimate ':'Order ')+num+' · Persen Apparel'};
 }
 function documentHtml(inv,opts){const p=page(inv,opts);return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(p.title)}</title><style>${p.css}</style></head><body>${p.body}</body></html>`}
 const api=Object.freeze({page,documentHtml,esc});
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.PersenCheckout=api;
})(typeof window!=='undefined'?window:null);
