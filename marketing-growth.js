'use strict';
// Persen Growth: the planning and outreach layer of the Marketing Center.
// Pure logic over records the Command Center already loads (no network, no
// database writes here). marketing-ui.js renders it.
//
//  - moments(): a yearly calendar of selling moments for a Long Island custom
//    apparel shop, each with a "start promoting" date, audience, channels and copy.
//  - segments(): who to reach, built from customers, invoices, payments, quotes
//    and Rewards. Personal 1:1 outreach to people you already do business with;
//    bulk email only ever goes to opted-in subscribers through Resend.
//  - kit(): an Instagram caption, 3 story frames and a text message from a campaign.
//  - after(): what happened in the 7 days after a campaign went out
//    (activity, not proof the campaign caused it).
(function(root){
 const DAY=86400000;
 const pad=n=>String(n).padStart(2,'0');
 const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
 function day(v){if(v instanceof Date)return new Date(v.getFullYear(),v.getMonth(),v.getDate());const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(v||''));if(m)return new Date(+m[1],+m[2]-1,+m[3]);const d=new Date(v);return Number.isFinite(d.getTime())?new Date(d.getFullYear(),d.getMonth(),d.getDate()):null}
 const addDays=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
 const between=(a,b)=>Math.round((day(b)-day(a))/DAY);
 const nth=(y,m,weekday,n)=>{const first=new Date(y,m,1);const off=(weekday-first.getDay()+7)%7;return new Date(y,m,1+off+7*(n-1))};
 const lastWeekday=(y,m,weekday)=>{const last=new Date(y,m+1,0);return new Date(y,m,last.getDate()-((last.getDay()-weekday+7)%7))};
 const fmt=d=>d.toLocaleDateString('en-US',{month:'short',day:'numeric'});

 // Yearly selling moments. lead = days before the date to start promoting.
 function yearMoments(y){
  const thanksgiving=nth(y,10,4,4);
  return [
   {key:'winter',date:new Date(y,0,5),lead:5,title:'Winter collection & New Year',audience:'subscribers',theme:'winter',channels:['email','instagram'],angle:'Fresh start, warm layers. Show the winter pieces people can wear right now.'},
   {key:'spring-teams',date:new Date(y,2,1),lead:35,title:'Spring sports team orders',audience:'teams',theme:'teams',channels:['email','text','instagram'],angle:'Teams order spring uniforms and fan gear in February. Reach coaches and team parents before the season starts.'},
   {key:'valentines',date:new Date(y,1,14),lead:14,title:"Valentine's Day custom gifts",audience:'subscribers',theme:'minimal',channels:['instagram','email'],angle:'Matching sets and personalized gifts. Post the order-by date clearly.'},
   {key:'stpatricks',date:new Date(y,2,17),lead:18,title:"St. Patrick's Day parade & party shirts",audience:'teams',theme:'collection',channels:['instagram','text'],angle:'Long Island parades, bars and family groups want matching shirts. Groups need about two weeks.'},
   {key:'graduation',date:new Date(y,5,20),lead:60,title:'Graduation & senior class gear',audience:'teams',theme:'teams',channels:['email','text','instagram'],angle:'Senior shirts, class hoodies and grad gifts. Schools decide in April and May.'},
   {key:'mothers',date:nth(y,4,0,2),lead:16,title:"Mother's Day personalized gifts",audience:'subscribers',theme:'minimal',channels:['instagram','email'],angle:'Personalized names and dates on soft blanks. Order-by date front and center.'},
   {key:'fathers',date:nth(y,5,0,3),lead:16,title:"Father's Day custom gifts",audience:'subscribers',theme:'minimal',channels:['instagram','email'],angle:'Fishing, golf and team themes do well. Show one real example.'},
   {key:'summer',date:new Date(y,6,4),lead:21,title:'Summer & July 4th',audience:'subscribers',theme:'summer',channels:['instagram','email'],angle:'Beach, boat and family reunion shirts. Long Island summer energy.'},
   {key:'fall-teams',date:new Date(y,7,25),lead:40,title:'Back to school & fall sports',audience:'teams',theme:'teams',channels:['email','text','instagram'],angle:'Fall teams, clubs and PTAs order in August. Offer a team-store link or a quick quote.'},
   {key:'halloween',date:new Date(y,9,31),lead:21,title:'Halloween group costumes & shirts',audience:'subscribers',theme:'collection',channels:['instagram'],angle:'Group shirts for parties and school events. Fun, quick turnaround.'},
   {key:'holiday-guide',date:new Date(y,10,15),lead:10,title:'Holiday gift guide',audience:'subscribers',theme:'christmas',channels:['email','instagram'],angle:'Three to five gift ideas with prices. Mention custom-order lead time early.'},
   {key:'small-business',date:addDays(thanksgiving,2),lead:7,title:'Small Business Saturday',audience:'subscribers',theme:'thankyou',channels:['instagram','email','text'],angle:'Shop local. A thank-you note plus a reason to buy this weekend.'},
   {key:'xmas-cutoff',date:new Date(y,11,12),lead:12,title:'Christmas custom-order cutoff',audience:'subscribers',theme:'cutoff',channels:['email','instagram','text'],angle:'Clear last day to order custom for Christmas. Urgency, not pressure.'},
   {key:'xmas-ready',date:new Date(y,11,21),lead:5,title:'Last-minute Christmas: ready to go',audience:'subscribers',theme:'christmas',channels:['instagram','text'],angle:'Only what is actually in stock and ready for pickup. Show the rack.'},
   {key:'thankyou',date:new Date(y,11,27),lead:1,title:'Year-end thank you',audience:'past',theme:'thankyou',channels:['email','instagram'],angle:'Thank customers and teams by name (with permission). Tease next year.'},
  ].map(m=>({...m,start:addDays(m.date,-m.lead)}));
 }
 // Moments whose promotion window is open now or starts within `days`.
 function moments(today=new Date(),{days=60,extra=[]}={}){
  const t=day(today),y=t.getFullYear();
  const all=yearMoments(y-1).concat(yearMoments(y),yearMoments(y+1),extra.map(m=>({...m,date:day(m.date),start:day(m.start||addDays(day(m.date),-(m.lead||14)))})));
  return all.filter(m=>m.date>=t&&between(t,m.start)<=days)
   .map(m=>{const open=m.start<=t;return {...m,dateLabel:fmt(m.date),startLabel:fmt(m.start),daysToDate:between(t,m.date),daysToStart:between(t,m.start),status:open?'now':'soon'}})
   .sort((a,b)=>a.start-b.start||a.date-b.date);
 }
 // Rewards season ending soon: a reason to reach members close to a tier.
 function rewardsMoment(today,season){
  if(!season)return [];
  const end=day(season.end),t=day(today);if(!end)return [];
  const left=between(t,end);
  return left>0&&left<=45?[{key:'rewards-reset',date:addDays(end,-1),lead:30,title:'Rewards season ends — last chance to reach a tier',audience:'rewards',theme:'rewards',channels:['email','text'],angle:'Tell members how close they are to the next tier and what it unlocks.'}]:[];
 }

 const first=name=>String(name||'').trim().split(/\s+/)[0]||'there';
 const lower=v=>String(v??'').trim().toLowerCase();
 const TEAMISH=/\b(team|teams|school|club|league|pta|varsity|jv|coach|church|business|company|fc|sc|athletic|booster)\b/i;

 // Who to reach. ctx: {contacts, invoices, payments, quotes, loyaltyFor(c), isMember(c)}
 function segments(ctx,today=new Date()){
  const t=day(today),contacts=ctx.contacts||[],invoices=ctx.invoices||[],payments=ctx.payments||[];
  const invByContact=new Map();
  for(const c of contacts){
   const email=lower(c.email);
   invByContact.set(c.id,invoices.filter(i=>i.contact_id===c.id||(email&&lower(i.customer_email)===email)));
  }
  const paid=c=>{const ids=new Set((invByContact.get(c.id)||[]).map(i=>i.id));return payments.filter(p=>ids.has(p.invoice_id))};
  const lastPaid=c=>paid(c).map(p=>day(p.received_on)).filter(Boolean).sort((a,b)=>b-a)[0]||null;
  const person=(c,detail)=>({id:c.id,name:c.full_name||c.email||'Customer',first:first(c.full_name),email:c.email||'',phone:c.phone||'',detail});
  const out=[];
  const members=contacts.filter(c=>ctx.isMember?.(c));
  const withTier=members.map(c=>({c,x:ctx.loyaltyFor?.(c)})).filter(r=>r.x);
  out.push({key:'rewards',label:'Rewards members',why:'Your best repeat customers. Give them early access to every new drop before it is public.',
   people:withTier.map(r=>person(r.c,(r.x.tier?r.x.tier.name:'Member')+' · $'+Math.round(r.x.spend)+' this season')),
   message:{subject:'Early access for Persen Rewards members',body:'Hi {first}, you are getting this first because you are a Persen Rewards member. Our next drop is ready before we post it anywhere else. Want me to hold your size? — Luke, Persen Apparel'}});
  out.push({key:'close',label:'Close to the next Rewards tier',why:'A small nudge pays off: they are $40 or less from unlocking more.',
   people:withTier.filter(r=>r.x.next&&r.x.spend>0&&r.x.toNext<=40).sort((a,b)=>a.x.toNext-b.x.toNext).map(r=>person(r.c,'$'+Math.ceil(r.x.toNext)+' from '+r.x.next.name)),
   message:{subject:'You are close to the next Persen Rewards tier',body:'Hi {first}, quick heads-up: you are only a little away from the next Persen Rewards tier this season, which unlocks better perks on your invoices. If your team needs anything else, I can put a quote together today. — Luke'}});
  const customers=contacts.filter(c=>paid(c).length);
  out.push({key:'invite',label:'Paying customers not in Rewards yet',why:'They already bought. Inviting them to Rewards gives them a reason to come back to you.',
   people:customers.filter(c=>!ctx.isMember?.(c)).map(c=>person(c,'Last paid '+(lastPaid(c)?fmt(lastPaid(c)):'—'))),
   message:{subject:'Join Persen Rewards (free)',body:'Hi {first}, thanks again for your order. I started Persen Rewards for customers like you: spend adds up on your invoices and unlocks early access, $10 off and 15% off. Want me to sign you up? — Luke, Persen Apparel'}});
  out.push({key:'winback',label:'Past customers to win back',why:'Paid before, but nothing in the last 90 days and no open estimate.',
   people:customers.filter(c=>{const lp=lastPaid(c);const open=(invByContact.get(c.id)||[]).some(i=>i.document_type==='Estimate'&&i.status==='Sent');return lp&&between(lp,t)>=90&&!open}).map(c=>person(c,'Last paid '+fmt(lastPaid(c)))),
   message:{subject:'Anything new coming up for your group?',body:'Hi {first}, it has been a while! If your team or group has anything coming up this season, I would love to help again. I can send ideas and a quick quote. — Luke, Persen Apparel'}});
  out.push({key:'teams',label:'Teams, schools, clubs & businesses',why:'Group orders are your biggest invoices. Reach them before each season.',
   people:contacts.filter(c=>c.organization||TEAMISH.test(String(c.tags||''))).map(c=>person(c,c.organization||String(c.tags||''))),
   message:{subject:'Getting ready for next season?',body:'Hi {first}, teams are starting to plan their next season of gear. Want me to put together a few ideas and a quote for your group? Happy to keep it simple. — Luke, Persen Apparel'}});
  const converted=new Set(invoices.map(i=>i.source_estimate_id).filter(Boolean));
  out.push({key:'estimates',label:'Estimates waiting on a reply',why:'Sent but not turned into an invoice yet. A friendly check-in closes many of these.',
   people:invoices.filter(i=>i.document_type==='Estimate'&&i.status==='Sent'&&!converted.has(i.id)).map(i=>({id:i.id,name:i.customer_name||'Customer',first:first(i.customer_name),email:i.customer_email||'',phone:'',detail:(i.invoice_number||'Estimate')+' · sent '+fmt(day(i.updated_at||i.created_at)||t)})),
   message:{subject:'Your Persen Apparel estimate',body:'Hi {first}, just checking in on the estimate I sent. Any questions about sizes, colors or timing? Once you are ready I can lock in production. — Luke'}});
  out.push({key:'quotes',label:'Quote requests not answered yet',why:'New or reviewing for 2+ days. Fast replies win custom jobs.',
   people:(ctx.quotes||[]).filter(q=>['New','Reviewing'].includes(q.status)&&between(day(q.created_at)||t,t)>=2).map(q=>({id:q.id,name:q.name||q.email||'Customer',first:first(q.name),email:q.email||'',phone:q.contact_phone||'',detail:(q.category||'Quote')+' · '+between(day(q.created_at)||t,t)+' days waiting'})),
   message:{subject:'About your Persen Apparel quote request',body:'Hi {first}, thanks for your quote request! I am working on it now. Could you confirm quantity, sizes and when you need it by? — Luke, Persen Apparel'}});
  return out.map(s=>({...s,count:s.people.length}));
 }
 function fill(text,p){return String(text||'').replace(/\{first\}/g,p?.first||'there')}
 function mailto(p,msg){return p.email?'mailto:'+encodeURIComponent(p.email)+'?subject='+encodeURIComponent(fill(msg.subject,p))+'&body='+encodeURIComponent(fill(msg.body,p)):''}
 function sms(p,msg){const n=String(p.phone||'').replace(/[^\d+]/g,'');return n?'sms:'+n+'?&body='+encodeURIComponent(fill(msg.body,p)):''}

 // Social + text kit from a campaign (subject/headline/body/button).
 function kit(c){
  const content=c?.content||{};
  const headline=String(content.headline||c?.subject||'New from Persen Apparel').trim();
  const body=String(content.body||'').trim().replace(/\s+/g,' ');
  const short=body.length>140?body.slice(0,body.lastIndexOf(' ',137)>60?body.lastIndexOf(' ',137):137)+'…':body;
  const cta=String(content.button_label||'Shop now').trim();
  const tags='#PersenApparel #LongIsland #CustomApparel #ShopLocal';
  const caption=[headline,'',body,'',cta+' — link in bio.','',tags].join('\n').replace(/\n{3,}/g,'\n\n');
  const stories=[headline,short||'Custom apparel made on Long Island.',cta+' → link in bio'];
  let text='Persen Apparel: '+headline+(short?' — '+short:'')+' '+cta+': '+(content.button_url||'persenapparel.com');
  if(text.length>300)text=text.slice(0,297)+'…';
  return {caption,stories,text};
 }

 // Activity in the 7 days after a campaign went out.
 function after(campaign,ctx,days=7){
  if(!campaign||!['sent','scheduled','review_required'].includes(campaign.status))return null;const sentAt=campaign.sent_at||campaign.scheduled_at||campaign.updated_at||campaign.created_at;if(!sentAt)return null;
  const s=new Date(sentAt).getTime();if(!Number.isFinite(s)||s>Date.now())return null;
  const e=s+days*DAY,inWin=v=>{const x=new Date(v).getTime();return x>=s&&x<e};
  const quotes=(ctx.quotes||[]).filter(q=>inWin(q.created_at)).length;
  const orders=(ctx.orders||[]).filter(o=>inWin(o.created_at)).length+(ctx.manualOrders||[]).filter(o=>inWin(o.created_at)).length;
  const invoices=(ctx.invoices||[]).filter(i=>inWin(i.created_at)).length;
  const paid=(ctx.payments||[]).concat(ctx.orderPayments||[]).filter(p=>inWin((p.received_on||'')+'T12:00:00')).reduce((n,p)=>n+Number(p.amount||0),0);
  return {quotes,orders,invoices,paid:Math.round(paid*100)/100};
 }

 // This week's marketing checklist from Marketing Center state + plan.
 function checklist({subscribed=0,unsynced=0,connected=false,scheduledSoon=0,momentsNow=0,segmentsReady=0}={}){
  return [
   {ok:connected,label:'Email sending connected',hint:connected?'Resend is configured.':'Settings → finish the Resend setup so campaigns can go out.'},
   {ok:subscribed>0&&unsynced===0,label:'Subscribers synced',hint:subscribed?(unsynced?unsynced+' subscriber(s) still need syncing.':subscribed+' opted-in subscriber(s) ready.'):'No opted-in subscribers yet. Add the signup box at checkout and on the website.'},
   {ok:scheduledSoon>0||momentsNow===0,label:'A campaign scheduled for what is happening now',hint:momentsNow?(scheduledSoon?scheduledSoon+' campaign(s) scheduled in the next 14 days.':momentsNow+' selling moment(s) are open now with nothing scheduled.'):'Nothing open right now.'},
   {ok:segmentsReady===0,label:'Personal follow-ups sent',hint:segmentsReady?segmentsReady+' people in your lists are waiting for a personal message.':'Nobody waiting on a personal message.'},
  ];
 }

 const api=Object.freeze({moments,rewardsMoment,yearMoments,segments,fill,mailto,sms,kit,after,checklist,ymd,day});
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.PersenGrowth=api;
})(typeof window!=='undefined'?window:null);
