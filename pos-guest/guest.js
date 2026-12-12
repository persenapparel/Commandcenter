(()=>{'use strict';
const production=['/pos-guest-production','/pos-guest-production/','/pos-guest-production/index.html'].includes(window.location?.pathname);
const backend=production?'https://icxeuhkqxxhdkfdappio.supabase.co':'https://naaqcspvbntzdtwuchrr.supabase.co';
const BASE=backend+'/functions/v1/pos-guest-checkout';
const root=document.getElementById('checkout');
const validId=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(value);
const validToken=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
function cashierOrigin(value){try{const u=new URL(value),h=u.hostname.toLowerCase();return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==='/'&&(u.origin==='https://pos.persenapparel.com'||(!production&&(h==='persen-pos-staging.pages.dev'||h.endsWith('.persen-pos-staging.pages.dev'))));}catch(_){return false}}
let token='',checkoutId='',started=false,submitted=false,busy=false,authorizedCashierOrigin='',expectedKind='retail',expiresAt=null,expiryTimer=null;
const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node};
function unavailable(expired=false){root.replaceChildren(el('main'));const panel=root.firstChild;panel.append(el('h1',expired?'Checkout session expired':'Checkout is temporarily unavailable'),el('p',expired?'Return the iPad to your cashier. The owner must review this unfinished checkout before starting another. No payment was taken by this screen.':'Return the iPad to your cashier to check the order and connection. This screen does not confirm a payment.'))}
function expired(){return expiresAt!==null&&Date.now()>=expiresAt}
function stopExpiry(){if(expiryTimer!==null){clearTimeout(expiryTimer);expiryTimer=null;}}
function expireSession(){if(submitted)return;token='';stopExpiry();unavailable(true)}
function armExpiry(value){if(value===undefined)return true;if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))return false;expiresAt=Date.parse(value);if(expired()){expireSession();return false}expiryTimer=setTimeout(expireSession,Math.min(expiresAt-Date.now(),2147483647));return true}
function loading(){root.replaceChildren(el('main'));root.firstChild.append(el('h1','Preparing your checkout'),el('p','Please wait while your order is loaded.'))}
function controller(){const c=new AbortController(),timer=setTimeout(()=>c.abort(),8000);return{signal:c.signal,done:()=>clearTimeout(timer)}}
async function request(action,body){if(expired()||!token||busy)throw Error('Checkout unavailable');busy=true;const abort=controller();try{const response=await fetch(BASE+'/guest-checkout/'+action,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal,headers:{'Authorization':'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});if(!response||!response.ok)throw Error('Checkout unavailable');const result=await response.json();if(action==='view'&&expired())throw Error('Checkout unavailable');if(!result||typeof result!=='object'||Array.isArray(result))throw Error('Checkout unavailable');return result;}finally{abort.done();busy=false}}
function validSnapshot(value){return value&&value.checkoutId===checkoutId&&Array.isArray(value.items)&&value.items.length>0&&value.items.length<=80&&typeof value.total==='string'&&value.items.every(item=>item&&typeof item.name==='string'&&item.name.length<=120&&Number.isInteger(item.quantity)&&item.quantity>0&&typeof item.lineTotal==='string'&&item.lineTotal.length<=40)}

/* The isolated, credential-free page embeds the SAME customer-screen
 * controller as the guest integration tests. The transport below deliberately
 * retains the already deployed Edge Function endpoint and capability scope.
 * Payment selection remains informational; only cashier can complete a sale.
 */
const createCustomerCheckout=(()=>{
 const module={exports:{}};
'use strict';

/*
 * Credential-free guest checkout for the single-iPad swivel flow.
 * Each question is a separate step, following the former two-device design.
 * Payment choice is INFORMATION ONLY: the guest API does not process or store
 * tender. Cashier verification and server-authorized Finish Order are required.
 * Never mount this controller on the authenticated cashier origin.
 */
function createCustomerCheckout({ root, guestApi, origin, cashierOrigin, cashOnly = false }) {
  if (!root || typeof root.replaceChildren !== 'function') throw Error('Missing root');
  if (!guestApi || typeof guestApi.view !== 'function' || typeof guestApi.submit !== 'function')
    throw Error('Verified guest API required');
  const here = new URL(origin), cashier = new URL(cashierOrigin);
  if (here.protocol !== 'https:' || cashier.protocol !== 'https:' || here.origin === cashier.origin)
    throw Error('Isolated HTTPS customer origin required');

  let steps = ['review', 'phone', 'email', 'payment', 'confirm'];
  let preorder = null;
  const paymentNames = Object.freeze({cash:'Cash', venmo:'Venmo', applecash:'Apple Pay'});
  const answers = {phone:'', email:'', payment:'', marketing:false};
  let phase = 'loading', snapshot = null, stepIndex = 0, busy = false;
  // Shared across rerenders: a synthetic click from an iPad tap must never
  // activate the next screen's newly positioned button.
  let latestTouchActivation = 0;
  const doc = root.ownerDocument;
  const el = (tag, value, className) => {
    const node = doc.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  const line = (parent, tag, value, className) => {
    const node = el(tag, value, className);
    parent.append(node);
    return node;
  };
  // A finger may drift a little while tapping a large button on an iPad held
  // toward the customer; up to this many CSS pixels still counts as a tap.
  const TAP_SLOP = 24;
  // After a touch has activated a button the screen is redrawn under the
  // finger. iPad Safari then sends a delayed compatibility click to whatever
  // is now under that finger (a radio tile, the consent box, the email field).
  // Swallow that one ghost click anywhere on the page, not only on buttons.
  const GHOST_CLICK_MS = 700, GHOST_CLICK_RADIUS = 44;
  let latestTouchPoint = null;
  // A ghost click arrives shortly after the tap and where the finger was.
  // A genuine tap elsewhere on the new screen is never swallowed.
  const isGhostClick = event => {
    if (Date.now() - latestTouchActivation >= GHOST_CLICK_MS) return false;
    if (!latestTouchPoint || !Number.isFinite(event?.clientX) || !Number.isFinite(event?.clientY))
      return true;
    return Math.hypot(event.clientX - latestTouchPoint.x,
      event.clientY - latestTouchPoint.y) <= GHOST_CLICK_RADIUS;
  };
  if (doc && typeof doc.addEventListener === 'function') {
    const swallowGhost = event => {
      if (!isGhostClick(event)) return;
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    };
    doc.addEventListener('click', swallowGhost, true);
    doc.addEventListener('mousedown', swallowGhost, true);
  }
  // Wire one control so a finger tap activates it exactly once, whether this
  // iPad delivers Pointer Events, Touch Events or only a click.
  function onTap(control, callback, isEnabled = () => true) {
    control.style.touchAction = 'manipulation';
    let pointerStart = null, touchStart = null, touchClaimed = false;
    const activate = (event, fromTouch) => {
      if (!isEnabled() || control.isConnected === false) return;
      if (fromTouch) {
        if (touchClaimed) return;
        touchClaimed = true;
        latestTouchActivation = Date.now();
        const point = event.changedTouches?.[0] || event;
        latestTouchPoint = Number.isFinite(point?.clientX) && Number.isFinite(point?.clientY) ?
          {x:point.clientX, y:point.clientY} : null;
        if (event.cancelable) event.preventDefault();
      }
      callback(event);
    };
    control.addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch') touchClaimed = false;
      pointerStart = event.pointerType === 'touch' ?
        {id:event.pointerId, x:event.clientX, y:event.clientY} : null;
    });
    control.addEventListener('pointercancel', event => {
      if (!pointerStart || event.pointerId === undefined || event.pointerId === pointerStart.id)
        pointerStart = null;
    });
    control.addEventListener('pointerup', event => {
      if (event.pointerType !== 'touch' || !pointerStart) return;
      if (event.pointerId !== undefined && pointerStart.id !== undefined &&
          event.pointerId !== pointerStart.id) return;
      const moved = Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y);
      pointerStart = null;
      if (moved <= TAP_SLOP) activate(event, true);
    });
    control.addEventListener('touchstart', event => {
      // Use the finger that just landed on this control. A thumb resting on
      // the screen edge while holding the iPad must not disable the tap.
      const touch = event.changedTouches?.[0] || event.touches?.[0] || null;
      if (touch) touchClaimed = false;
      touchStart = touch ?
        {identifier:touch.identifier, x:touch.clientX, y:touch.clientY} : null;
    }, {passive:true});
    control.addEventListener('touchcancel', () => { touchStart = null; });
    control.addEventListener('touchend', event => {
      // Already handled by Pointer Events: cancel Safari's compatibility
      // mouse events and click so they cannot hit the next screen.
      if (touchClaimed && event.cancelable) event.preventDefault();
      if (!touchStart) return;
      const touch = Array.from(event.changedTouches || [])
        .find(item => item.identifier === touchStart.identifier);
      const start = touchStart;
      touchStart = null;
      if (!touch) return;
      const moved = Math.hypot(touch.clientX - start.x, touch.clientY - start.y);
      if (moved <= TAP_SLOP) activate(event, true);
    }, {passive:false});
    control.addEventListener('click', event => {
      if (isGhostClick(event)) {
        if (event.cancelable) event.preventDefault();
        return;
      }
      activate(event, false);
    });
    return control;
  }
  function action(text, className, callback) {
    const control = el('button', text, className);
    control.type = 'button';
    // Some iPad Safari versions do not deliver a synthesized click from an
    // isolated iframe. Pointer and Touch Events are independent fallbacks.
    // A single finger tap must never advance or submit twice.
    return onTap(control, callback, () => !control.disabled);
  }
  function field(parent, labelText, type, value, help) {
    const label = el('label', labelText, 'guest-field-label');
    const input = el('input');
    input.type = type;
    input.value = value;
    input.autocomplete = type === 'email' ? 'email' : type === 'tel' ? 'tel' : 'name';
    if (type === 'email') { input.maxLength = 250; input.autocapitalize = 'off'; input.spellcheck = false; }
    if (type === 'tel') { input.inputMode = 'tel'; input.maxLength = 24; }
    if (type === 'text') input.maxLength = 160;
    label.append(input);
    parent.append(label);
    if (help) line(parent, 'p', help, 'guest-field-help');
    return input;
  }
  function setStep(nextIndex) {
    if (busy || nextIndex < 0 || nextIndex >= steps.length) return;
    stepIndex = nextIndex;
    draw();
  }
  function navigation(panel, nextText, onNext, showSkip) {
    const nav = line(panel, 'div', undefined, 'guest-navigation');
    // The message lives inside the bar that stays on screen, right above
    // Next, so a customer always sees why Next did not move on.
    const errors = line(nav, 'p', '', 'guest-error');
    errors.setAttribute('role', 'alert');
    if (stepIndex > 0) nav.append(action('Back', 'guest-back', () => setStep(stepIndex - 1)));
    if (showSkip) nav.append(action('Skip', 'guest-skip', () => {
      if (typeof showSkip === 'function') showSkip();
      else setStep(stepIndex + 1);
    }));
    if (onNext) {
      nav.append(action(nextText, 'guest-next', () => {
        if (busy) return;
        const error = onNext();
        if (error) errors.textContent = error;
      }));
    }
    return errors;
  }
  function progress(panel) {
    const progressLabel = line(panel, 'div', undefined, 'guest-progress-label');
    line(progressLabel, 'span', 'SECURE CHECKOUT', 'guest-eyebrow');
    line(progressLabel, 'span', 'Step ' + (stepIndex + 1) + ' of ' + steps.length);
    const track = line(panel, 'div', undefined, 'guest-progress-track');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', 'Checkout progress');
    track.setAttribute('aria-valuemin', '1');
    track.setAttribute('aria-valuemax', String(steps.length));
    track.setAttribute('aria-valuenow', String(stepIndex + 1));
    const bar = line(track, 'span', undefined, 'guest-progress-fill');
    bar.style.width = String((stepIndex + 1) / steps.length * 100) + '%';
  }
  function draw() {
    root.replaceChildren();
    const panel = line(root, 'main', undefined, 'customer-checkout');
    panel.setAttribute('data-step', phase === 'ready' ? steps[stepIndex] : phase);
    panel.setAttribute('aria-live', 'polite');
    if (phase === 'loading') {
      line(panel, 'h1', 'Preparing your checkout');
      line(panel, 'p', 'Your cashier is getting your order ready.', 'guest-muted');
      return;
    }
    if (phase === 'error' || phase === 'submit_error') {
      const uncertain = phase === 'submit_error';
      line(panel, 'h1', uncertain ? 'Checkout needs cashier review' : 'Checkout unavailable');
      line(panel, 'p', uncertain ? 'Return the iPad to your cashier. Your information may have been received. Ask the cashier to check this order before trying again.' : 'Return the iPad to your cashier to check the order and connection.', 'guest-muted');
      line(panel, 'p', 'This screen does not confirm a payment. Do not pay again until your cashier verifies the order.', 'guest-notice');
      return;
    }
    if (phase === 'complete') {
      line(panel, 'div', '✓', 'guest-success-icon');
      line(panel, 'h1', 'Thank you!');
      line(panel, 'p', 'Your information was received. Please return the iPad to your cashier.', 'guest-muted');
      line(panel, 'div', 'Selected method: ' + paymentNames[answers.payment], 'guest-selected-payment');
      line(panel, 'p', 'Your cashier must verify payment and finish the order. This screen does not mean you have paid.', 'guest-notice');
      return;
    }
    progress(panel);
    const name = steps[stepIndex];
    if (preorder) line(panel, 'p', 'CHRISTMAS PREORDER · Full payment upfront; no deposits. Delayed fulfillment; no delivery date guaranteed.', 'guest-notice');
    if (stepIndex > 0) {
      const totalBar = line(panel, 'div', undefined, 'guest-total-strip');
      line(totalBar, 'span', 'Your total');
      line(totalBar, 'strong', snapshot.total);
    }
    if (name === 'review') {
      line(panel, 'div', '01 · YOUR ORDER', 'guest-section-tag');
      line(panel, 'h1', 'Here is your total.');
      line(panel, 'p', 'Review your items before continuing.', 'guest-muted');
      if (preorder) {
        line(panel, 'p', 'Subtotal ' + preorder.subtotal + ' · Shipping ' + preorder.shipping, 'guest-muted');
        line(panel, 'p', preorder.fulfillment === 'pickup' ? 'Free local pickup' : 'Shipping to your supplied address', 'guest-muted');
        line(panel, 'p', 'Payment: not paid · Full amount due: ' + preorder.amountDue + ' · Incoming stock reserved; fulfillment delayed.', 'guest-muted');
      }
      line(panel, 'div', snapshot.total, 'guest-grand-total');
      const items = line(panel, 'ul', undefined, 'guest-items');
      snapshot.items.forEach(item => {
        const li = line(items, 'li', undefined, 'guest-item');
        const details = line(li, 'span', undefined, 'guest-item-name');
        line(details, 'strong', item.name);
        line(details, 'small', 'Quantity: ' + item.quantity);
        line(li, 'strong', item.lineTotal, 'guest-item-price');
      });
      navigation(panel, 'Next →', () => { setStep(1); return ''; }, false);
    } else if (name === 'phone') {
      line(panel, 'div', '02 · CONTACT', 'guest-section-tag');
      line(panel, 'h1', "What's your phone number?");
      line(panel, 'p', 'Optional — for questions about your order. We do not send text receipts.', 'guest-muted');
      // A purpose-built, touch-friendly dial pad. A read-only telephone field
      // prevents iPadOS from launching its full native typing keyboard.
      // Number and pad sit side by side on a landscape iPad so every key and
      // the Next button fit on one screen without scrolling.
      const phoneLayout = line(panel, 'div', undefined, 'guest-phone-layout');
      const phoneEntry = line(phoneLayout, 'div', undefined, 'guest-phone-entry');
      const phone = field(phoneEntry, 'Phone number', 'tel', answers.phone, 'Enter 10 digits, or choose Skip.');
      phone.readOnly = true;
      phone.inputMode = 'none';
      phone.autocomplete = 'off';
      phone.setAttribute('aria-label', 'Phone number entered using the on-screen number pad');
      const dial = line(phoneLayout, 'div', undefined, 'guest-dialpad-popup');
      dial.setAttribute('role', 'group');
      dial.setAttribute('aria-label', 'Phone number dial pad');
      line(dial, 'p', 'Tap the numbers below', 'guest-dialpad-title');
      const keys = line(dial, 'div', undefined, 'guest-dialpad');
      const updatePhone = digits => {
        answers.phone = digits.replace(/[^0-9]/g, '').slice(0, 15);
        phone.value = answers.phone;
        phone.setAttribute('aria-label', 'Phone number: ' + (answers.phone || 'empty'));
      };
      for (const digit of ['1','2','3','4','5','6','7','8','9','clear','0','delete']) {
        const text = digit === 'clear' ? 'Clear' : digit === 'delete' ? '⌫' : digit;
        const key = action(text, 'guest-dialkey' +
          (digit === 'clear' || digit === 'delete' ? ' guest-dialkey-tool' : ''), () => {
          if (digit === 'clear') updatePhone('');
          else if (digit === 'delete') updatePhone(answers.phone.slice(0, -1));
          else updatePhone(answers.phone + digit);
        });
        if (digit === 'delete') key.setAttribute('aria-label', 'Delete last digit');
        if (digit === 'clear') key.setAttribute('aria-label', 'Clear phone number');
        keys.append(key);
      }
      navigation(panel, 'Next →', () => {
        const digits = answers.phone.replace(/[^0-9]/g, '');
        if (digits && (digits.length < 10 || digits.length > 15))
          return 'Enter a full phone number, or choose Skip.';
        setStep(2);
        return '';
      }, () => { answers.phone = ''; setStep(2); });
    } else if (name === 'email') {
      line(panel, 'div', '03 · CONTACT', 'guest-section-tag');
      line(panel, 'h1', "What's your email address?");
      line(panel, 'p', 'Optional — sharing your email does not subscribe you to promotions.', 'guest-muted');
      const email = field(panel, 'Email address', 'email', answers.email, 'You can skip this question.');
      email.addEventListener('input', () => { answers.email = email.value; });
      navigation(panel, 'Next →', () => {
        answers.email = email.value.trim();
        if (answers.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answers.email))
          return 'Enter a valid email address, or choose Skip.';
        setStep(3);
        return '';
      }, () => { answers.email = ''; setStep(3); });
    } else if (name === 'payment') {
      line(panel, 'div', '04 · PAYMENT', 'guest-section-tag');
      line(panel, 'h1', 'How would you like to pay?');
      line(panel, 'p', 'Choose your preferred method. Your cashier will finish the payment.', 'guest-muted');
      let paymentErrors = null;
      const options = line(panel, 'fieldset', undefined, 'guest-payment-options');
      line(options, 'legend', 'Payment method', 'guest-sr-only');
      const choices = [
        ['cash', '💵', 'Cash', 'Pay your cashier directly'],
        ['venmo', 'V', 'Venmo', 'Your cashier will confirm the transfer'],
        ['applecash', '📱', 'Apple Pay', 'Sent with Apple Cash · your cashier confirms it']
      ];
      choices.filter(choice => preorder ? preorder.methods.includes(choice[0]) : (!cashOnly || choice[0]==='cash')).forEach(choice => {
        const label = line(options, 'label', undefined, 'guest-payment-option');
        const input = el('input');
        input.type = 'radio';
        input.name = 'payment_preference';
        input.value = choice[0];
        input.checked = answers.payment === choice[0];
        const choose = () => {
          input.checked = true;
          answers.payment = choice[0];
          options.querySelectorAll && options.querySelectorAll('label').forEach(item => {
            item.classList.toggle('selected', item === label);
          });
          if (paymentErrors) paymentErrors.textContent = '';
        };
        input.addEventListener('change', choose);
        // The whole tile responds to a finger tap, even where this iPad does
        // not forward a click to the radio inside the checkout frame.
        onTap(label, event => {
          // A real click already selects the radio and fires change.
          if (event?.type === 'click') return;
          choose();
        });
        if (input.checked) label.className += ' selected';
        label.append(input);
        line(label, 'span', choice[1], 'guest-choice-icon');
        const copy = line(label, 'span', undefined, 'guest-choice-copy');
        line(copy, 'strong', choice[2]);
        line(copy, 'small', choice[3]);
      });
      line(panel, 'p', 'Selecting a method does not send money or charge your account.', 'guest-notice');
      paymentErrors = navigation(panel, 'Next →', () => {
        if (!answers.payment || (preorder && !preorder.methods.includes(answers.payment))) return preorder || cashOnly ? 'Choose an available payment method.' : 'Please select Cash, Venmo, or Apple Pay.';
        setStep(steps.length - 1);
        return '';
      }, false);
    } else if (name === 'confirm') {
      line(panel, 'div', '05 · CONFIRM', 'guest-section-tag');
      line(panel, 'h1', 'Review and finish.');
      line(panel, 'p', 'Confirm your payment choice, then return the iPad to your cashier.', 'guest-muted');
      const recap = line(panel, 'div', undefined, 'guest-confirm-recap');
      line(recap, 'span', 'Payment choice: ' + paymentNames[answers.payment]);
      line(recap, 'strong', snapshot.total);
      // No typed-signature substitute: the current staging backend does not
      // support storing authentic finger-drawn strokes. Remove signature
      // collection until real private drawing storage is implemented.
      line(panel, 'p', preorder ? 'Your cashier must independently verify payment. Your preorder is not available for immediate pickup or shipment.' : 'Your cashier will verify payment and finish the sale.', 'guest-notice');
      const marketingLabel = line(panel, 'label', undefined, 'guest-check-row');
      const marketing = el('input');
      marketing.type = 'checkbox';
      marketing.checked = answers.marketing;
      marketing.addEventListener('change', () => { answers.marketing = marketing.checked; });
      onTap(marketingLabel, event => {
        // A real click toggles the box itself and fires change. A finger tap
        // toggles here once; its compatibility click is cancelled above.
        if (event?.type === 'click') return;
        marketing.checked = !marketing.checked;
        answers.marketing = marketing.checked;
      });
      marketingLabel.append(marketing);
      line(marketingLabel, 'span', 'Optional: I agree to receive Persen Apparel promotional messages.');
      const errors = navigation(panel, 'Submit & return to cashier →', () => {
        if (busy) return '';
        if (preorder && !preorder.methods.includes(answers.payment)) return 'Payment option is unavailable. Ask your cashier.';
        answers.marketing = marketing.checked;
        busy = true;
        const submitButton = panel.querySelector ? panel.querySelector('.guest-next') : null;
        if (submitButton) submitButton.disabled = true;
        const payload = {
          checkoutId: snapshot.checkoutId,
          phone: answers.phone.trim(),
          email: answers.email.trim(),
          marketingConsent: answers.marketing === true,
          // No signature is collected. Staging RPC accepts this omission.
          // A payment preference, NOT authorization to treat it as paid.
          paymentPreference: answers.payment==='venmo'?'venmo_info':
            answers.payment==='applecash'?'apple_cash_info':'cash'
        };
        if (preorder) {
          delete payload.phone; delete payload.email;
          payload.kind = 'christmas_preorder';
          payload.delayedFulfillmentAcknowledged = true;
          payload.paymentPolicy = 'full_upfront';
        }
        // Never send a client-selected tender as if it were an authorized payment.
        Promise.resolve().then(() => guestApi.submit(payload)).then(result => {
          if (!result || result.accepted !== true) throw Error('Guest submit rejected');
          answers.phone = ''; answers.email = '';
          phase = 'complete';
          draw();
        }).catch(() => {
          // Submission consumes a single-use bearer even if the network fails.
          // Fail closed; a cashier must safely recover the checkout.
          answers.phone = ''; answers.email = '';
          phase = 'submit_error';
          draw();
        }).finally(() => { busy = false; });
        return '';
      }, false);
      if (errors) errors.textContent = '';
    }
  }
  async function start() {
    draw();
    try {
      let data = await guestApi.view();
      if (data?.kind === 'christmas_preorder') {
        if (!window.PersenPOSGuestPreorder) throw Error('Preorder summary unavailable');
        preorder = window.PersenPOSGuestPreorder.snapshot(data, data.checkoutId);
        if (!preorder.methods.length || preorder.paymentStatus !== 'not_paid') throw Error('Preorder payment unavailable');
        steps = ['review', 'payment', 'confirm'];
        data = {...data, items:preorder.items, total:preorder.total};
      } else if (data?.kind && data.kind !== 'retail') throw Error('Unsupported checkout');
      if (!data || typeof data.checkoutId !== 'string' ||
          !Array.isArray(data.items) || typeof data.total !== 'string' ||
          data.items.some(item => typeof item.name !== 'string' ||
            !Number.isInteger(item.quantity) || item.quantity < 1 ||
            typeof item.lineTotal !== 'string')) throw Error('Invalid guest snapshot');
      snapshot = data;
      phase = 'ready';
    } catch (_) {
      phase = 'error';
    }
    draw();
  }
  return { start };
}
if (typeof module !== 'undefined') module.exports = { createCustomerCheckout };



 return module.exports.createCustomerCheckout;
})();
function createGuestApi(){
 let preorderMethods = null;
 return Object.freeze({
   async view(){
     if(submitted)throw Error('Checkout already submitted');
     try{
       const snapshot=await request('view',{checkoutId});
       if(expectedKind==='christmas_preorder'&&snapshot?.kind!=='christmas_preorder')throw Error('Preorder response unavailable');
       if(expectedKind==='retail'&&snapshot?.kind==='christmas_preorder')throw Error('Unexpected preorder response');
       if(snapshot?.kind==='christmas_preorder'){
         if(!window.PersenPOSGuestPreorder)throw Error('Preorder unavailable');
         const p=window.PersenPOSGuestPreorder.snapshot(snapshot,checkoutId);
         if(!p.methods.length)throw Error('Preorder unavailable');
         preorderMethods=p.methods;
       }else if(!validSnapshot(snapshot)||(snapshot.kind&&snapshot.kind!=='retail'))throw Error('Invalid checkout snapshot');
       return snapshot;
     }catch(_){token='';throw Error('Checkout unavailable');}
   },
   async submit(answers){
     if(submitted)throw Error('Checkout already submitted');
     if(expired()){expireSession();throw Error('Checkout session expired');}
     submitted=true;stopExpiry();
     try{
       const payload={
         checkoutId,
         phone:String(answers.phone||'').trim(),
         email:String(answers.email||'').trim(),
         marketingConsent:answers.marketingConsent===true,
         paymentPreference:['cash','venmo_info','apple_cash_info'].includes(answers.paymentPreference)?answers.paymentPreference:'cash'
       };
       if(preorderMethods!==null){
         const method=answers.paymentPreference==='venmo_info'?'venmo':answers.paymentPreference;
         if(answers.kind!=='christmas_preorder'||answers.delayedFulfillmentAcknowledged!==true||answers.paymentPolicy!=='full_upfront'||!preorderMethods.includes(method))throw Error('Preorder unavailable');
         delete payload.phone;delete payload.email;
         payload.kind='christmas_preorder';payload.delayedFulfillmentAcknowledged=true;payload.paymentPolicy='full_upfront';
       }
       const result=await request('submit',payload);
       if(result.accepted!==true)throw Error('Checkout unavailable');
       return {accepted:true};
     }finally{token='';}
   }
 });
}
async function begin(){
 try{
   if(!cashierOrigin(authorizedCashierOrigin))throw Error('Invalid cashier origin');
   const controller=createCustomerCheckout({
      root, guestApi:createGuestApi(), origin:location.origin,
      cashierOrigin:authorizedCashierOrigin, cashOnly:production
   });
   await controller.start();
   if(expired()&&!submitted)expireSession();
 }catch(_){token='';stopExpiry();unavailable(expired());}
}

function onMessage(event){if(started||event.source!==window.parent||event.data?.type!=='persen:checkout-bootstrap:v1'||!cashierOrigin(event.origin))return;const nextId=event.data.checkoutId,nextToken=event.data.capability,nextKind=event.data.checkoutKind??'retail';if(!validId(nextId)||!validToken(nextToken)||!['retail','christmas_preorder'].includes(nextKind)||(production&&nextKind!=='retail'))return;expectedKind=nextKind;started=true;window.removeEventListener('message',onMessage);checkoutId=nextId;token=nextToken;authorizedCashierOrigin=event.origin;if(!armExpiry(event.data.expiresAt)){token='';unavailable(expired());return;}void begin()}
window.addEventListener('message',onMessage);try{window.parent.postMessage({type:'persen:checkout-ready:v1',preorderCheckout:!!window.PersenPOSGuestPreorder},'*')}catch(_){unavailable()}
})();
