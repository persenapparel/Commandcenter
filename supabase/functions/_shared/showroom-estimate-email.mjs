// Customer-safe delivery content. QR encodes the public tracking route only.
export const TRACKING_URL='https://persenapparel.com/track-estimate';
const QR_PNG='iVBORw0KGgoAAAANSUhEUgAAALkAAAC5AQAAAABc1qPxAAABs0lEQVR4nO2YQY6qQBRFzxMTmJU7KFai/mV1Yrdla+KyWlgJ7ICaUQl6e8CPI521Nfi/3wzu4PCK9y43mHhYh8Xj+/Ar/ANCNLNFXPZpG9+tasysyvhUe+nC28ZdKIRJegHjqXC1CrckLrjWEK3OCQeIUw+ubMYXMp4KLnj3ZRNVbnihEc5d3A+HesSpywk/mG1jqt0nO1/JzHLB0VxD0ZUa8H8vFXLt+bsl8wFaF6Dl1OfacyRNlJI6NQMAe5X5OqfQ2ALVGvy4Ga42/jzjcUk6qtQArNmBSTk7j8mS+cmPLSev6+pQ5+x88pKO0oV9p2YegWzvHGhjqu2PrE4fMbyI8VCIx84+KBp9mTpaii7rwHVA0anR5MfNUHS5TGZ2ONYuoJubfHlzgZwOFyg/wadFPHZpGyf/84wnJc2HjR9tKMRmHv5sxx64f0gByAqXpGGvUtLsdTkdzswWnPqxjaHPumr39IpPmxWeNfic0flqFS70pbQk2eotW5K5p9dUp40FWHPOmtsBOKtsNPUjLtU54YVG3NRXAJX1c3jPtGoDYMOOUpoob+6Yzdvt9+fAfyd8A8HxHLdalg4FAAAAAElFTkSuQmCC';
const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>'$'+(c/100).toFixed(2);
export function estimateEmail(e,number,from){
 if(!/^EST-POS-[A-F0-9]{48}$/.test(number)||typeof from!=='string'||!from||!e||!Array.isArray(e.items)||!Number.isSafeInteger(e.total_cents)||!/^[^\s@,<>";]+@[^\s@,<>";]+\.[^\s@,<>";]+$/.test(e.customer_email))throw Error('Invalid estimate email');
 const rows=e.items.map(i=>i.name+(i.size?' / '+i.size:'')+' — '+i.qty+' × '+money(i.unit_cents)+' = '+money(i.line_cents));
 const lines=['Estimate '+number,'ESTIMATE — NOT PAID',...rows,'Subtotal: '+money(e.subtotal_cents),'Shipping: '+money(e.shipping_cents),'Total: '+money(e.total_cents),'View the current estimate: '+TRACKING_URL,'Enter your estimate number and verify your email.'];
 return {from,to:[e.customer_email],subject:'Persen Apparel estimate '+number,text:lines.join('\n'),html:'<h1>Your Persen Apparel estimate</h1>'+lines.map(l=>'<p>'+safe(l)+'</p>').join('')+'<p><a href="'+TRACKING_URL+'">Track your estimate</a></p><img src="cid:estimate-tracking" alt="Scan to track your estimate" width="185" height="185">',attachments:[{filename:'estimate-tracking.png',content:QR_PNG,content_type:'image/png',content_id:'estimate-tracking'}]};
}
