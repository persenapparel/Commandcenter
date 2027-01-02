/* Build an isolated Cloudflare Pages POS site from the Commandcenter monorepo.
   Build command: node pos/build-pages.mjs
   Output directory: pos-dist
   No production deployment happens by running this script locally. */
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
// CI can build a nonfunctional artifact with placeholders; real deployments require explicit deployment settings.
const ciDryRun=process.env.CI==='true' && !process.env.CF_PAGES && !process.env.POS_SUPABASE_URL && !process.env.POS_SUPABASE_PUBLISHABLE_KEY;
const environment=process.env.POS_DEPLOYMENT_ENV||'staging';
if(!['staging','production'].includes(environment))throw Error('Invalid POS deployment environment');
const production=environment==='production';
if(production&&(!process.env.CF_PAGES||process.env.CF_PAGES_BRANCH!=='pos-domain-hostname-20261119'))
 throw Error('Production POS builds require the configured Cloudflare production branch');
const url=ciDryRun?'https://pos-ci-placeholder.supabase.co':process.env.POS_SUPABASE_URL;
const key=ciDryRun?'sb_publishable_CI_PLACEHOLDER_NOT_FOR_DEPLOYMENT':process.env.POS_SUPABASE_PUBLISHABLE_KEY;
if(!url||!key)throw Error('POS requires POS_SUPABASE_URL and POS_SUPABASE_PUBLISHABLE_KEY');
if(ciDryRun)console.warn('CI DRY RUN ONLY: generated POS artifact is intentionally not connected to a database');
const parsed=new URL(url);
if(parsed.protocol!=='https:'||!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url))throw Error('Invalid POS Supabase URL');
// The live register still owns its credentials, retail stock and sales in the original POS project.
const expectedHost='naaqcspvbntzdtwuchrr.supabase.co';
if(!ciDryRun&&parsed.hostname!==expectedHost)throw Error('POS deployment environment and Supabase project do not match');
if(!key.startsWith('sb_publishable_'))throw Error('Use a Supabase publishable key, never a secret or service_role key');
// Validate deployment identity before creating any output files, so an invalid
// protected Pages build cannot leave behind a partial publishable artifact.
const commit=process.env.CF_PAGES_COMMIT_SHA;
// A protected Pages deployment must identify its exact source revision. Without
// this, a successful build can publish an untraceable cashier/guest pairing.
if(process.env.CF_PAGES && !/^[a-f0-9]{40}$/i.test(commit||''))
 throw Error('Cloudflare POS build requires a valid CF_PAGES_COMMIT_SHA');
// Never let a misconfigured Pages project publish the isolated cashier artifact.
// Cloudflare provides CF_PAGES_PROJECT_NAME on its hosted build workers.
if(process.env.CF_PAGES && process.env.CF_PAGES_PROJECT_NAME!=='persen-pos-staging')
 throw Error('Refusing POS cashier build outside persen-pos-staging Cloudflare project');
// Pinned customer build for CI only. Real protected deployments MUST name
// the exact independently deployed guest preview; a stale default could point
// at the wrong customer's release and block or misroute checkout.
const guestFallback='https://7d86da09.commandcenter-4yg.pages.dev/pos-guest/';
if(!ciDryRun&&!process.env.POS_GUEST_ENTRY_URL)
 throw Error('Set POS_GUEST_ENTRY_URL to the verified isolated guest deployment');
function secureGuestEntry(value){
 const entry=new URL(value),host=entry.hostname.toLowerCase();
 const path='/pos-guest/';
 const approved=production?/^[a-f0-9]{8}\.commandcenter-4yg\.pages\.dev$/.test(entry.host):
  host==='commandcenter-4yg.pages.dev'||host.endsWith('.commandcenter-4yg.pages.dev');
 if(entry.protocol!=='https:'||entry.username||entry.password||entry.search||entry.hash||
    entry.pathname!==path||!approved)
  throw Error('POS guest entry must be the approved isolated customer origin for this environment');
 return entry.href;
}
// Live customer checkout page, pinned in code (owner approved Dec 10; Dec 12 re-pinned to the
// build of ba3de33, the iPad phone-step fix; the Cloudflare
// dashboard setting could not be changed). Production uses this address; the
// POS_GUEST_ENTRY_URL setting must still be a valid guest address.
// Jan 2, 2027 (owner said go live): re-pinned to the build of 5427d85, the Soundside Print Co. look for the
// customer screen. Only pos-guest/index.html and the new pos-guest/soundside-guest.css differ from ba3de33.
// To roll back: set it to the previous 'https://57753e21.commandcenter-4yg.pages.dev/pos-guest/'.
const PRODUCTION_GUEST_ENTRY='https://0a567486.commandcenter-4yg.pages.dev/pos-guest/';
// The dashboard value is still checked, so a wrong setting still stops the build.
const configuredGuestEntry=secureGuestEntry(process.env.POS_GUEST_ENTRY_URL||guestFallback);
const guestEntry=production?secureGuestEntry(PRODUCTION_GUEST_ENTRY):configuredGuestEntry;
// Guest origin and required pairing must be validated before creating publishable files.
const dest='pos-dist';
await mkdir(dest,{recursive:true});
await mkdir(join(dest,'assets'),{recursive:true});
await copyFile(join('assets','persen-logo.png'),join(dest,'assets','persen-logo.png'));
// Soundside Print Co. look (Dec 30, 2026): logo, phone icon and fonts served from this site.
await mkdir(join(dest,'assets','brand'),{recursive:true});
for(const f of ['soundside-mark.svg','apple-touch-icon.png'])await copyFile(join('assets','brand',f),join(dest,'assets','brand',f));
await mkdir(join(dest,'fonts'),{recursive:true});
for(const f of ['archivo-expanded-latin.woff2','inter-latin.woff2','space-mono-400-latin.woff2','space-mono-700-latin.woff2'])await copyFile(join('pos','fonts',f),join(dest,'fonts',f));
await copyFile(join('pos','christmas-tree.svg'),join(dest,'christmas-tree.svg'));
await copyFile(join('pos','christmas-garland.svg'),join(dest,'christmas-garland.svg'));
for(const f of ['product-photos.js','fix-it.js','fix-it.css','pos.css','cashier-focus.css','swivel-mode.css','christmas-cashier.css','christmas-dashboard.css','christmas-dashboard.js','deployment-readiness.js','pos.js','pos-core.js','pos-events.js','pos-receipt.js','pos-digital-receipt.js','pos-experience.js','checkout-flow.js','pos-cash.js','barcode-tender-model.js','staff-badge-print.js','register.js','swivel-mode.js','display.js','customer-guest-client.js','epson-center.js','epson-center.css','admin.css','admin.js','inventory.js','staff-test.css','staff-test.js','showroom-estimate-editor.mjs','showroom-estimate-model.mjs','showroom-estimate.css','clean-look.css','showroom-navigation.js','preorder-checkout-model.js','preorder-receipt.js','preorder-checkout-view.js','preorder-inquiry-contract.js','preorder-recovery-panel.js','showroom-inquiry-recovery.js','showroom-inquiry-recovery-panel.js','showroom-inquiry-adapter.js','pin-pad.js','daily-summary.js','pricing.js','pos-settings-model.js','pos-settings.js','quick-quote.js','preorder-picker.js','register-orders.js','register-orders.css','quick-quote.css','settings.js','settings.css','square-look.css','soundside-pos.css','show-tools.js','show-tools.css','vendor-qrcode.js']){
 await copyFile(join('pos',f),join(dest,f));
}
// POS settings rules are shared between the browser and the pos-settings Edge Function; fail build on drift.
if(await readFile(join('pos','pos-settings-model.js'),'utf8')!==await readFile(join('supabase','functions','_shared','pos-settings-model.js'),'utf8'))throw Error('POS settings model copies differ');
// Estimate validation is shared between browser and Edge Function; fail build on drift.
if(await readFile(join('pos','showroom-estimate-model.mjs'),'utf8')!==await readFile(join('supabase','functions','_shared','showroom-estimate-model.mjs'),'utf8'))throw Error('Estimate model copies differ');
// Read-only low-stock alerts (register, back office) and end-of-day event report (back office).
for(const f of ['stock-alerts.js','event-report.js'])await copyFile(join('pos',f),join(dest,f));
for(const f of ['backend.js','seasonal.js','inventory-hub.js','inventory-hub.css'])await copyFile(f,join(dest,f));
await writeFile(join(dest,'config.js'),`window.PERSEN_CONFIG = ${JSON.stringify({supabaseUrl:url,supabasePublishableKey:key,storefrontUrl:'https://persenapparel.com'})};\n`);
await writeFile(join(dest,'handoff-config.js'),
 `window.PersenPOSHandoffConfig=Object.freeze(${JSON.stringify({guestEntryUrl:guestEntry,environment})});\n`);
function bundleModule(source,resolver=''){
 return `(function(){const module={exports:{}};const exports=module.exports;${resolver}\n${source}\nreturn module.exports;})()`;
}
const [adapterSource,coordinatorSource,bridgeSource,frameSource]=await Promise.all([
 'handoff-rpc-adapter.cjs','checkout-handoff-coordinator.cjs',
 'staging-handoff-bridge.cjs','isolated-guest-frame.cjs'
].map(file=>readFile(join('pos',file),'utf8')));
const adapterModule=bundleModule(adapterSource);
const coordinatorModule=bundleModule(coordinatorSource);
const frameModule=bundleModule(frameSource);
const bridgeModule=bundleModule(bridgeSource,
 `const require=name=>{if(name==='./handoff-rpc-adapter.cjs')return adapter;if(name==='./checkout-handoff-coordinator.cjs')return coordinator;throw Error('Unexpected secure handoff module: '+name);};`);
const secureHandoffBundle=[
 "'use strict';",
 '(()=>{',
 `const adapter=${adapterModule};`,
 `const coordinator=${coordinatorModule};`,
 `const frame=${frameModule};`,
 `const bridge=${bridgeModule};`,
 'window.PersenPOSSecureHandoff=Object.freeze({',
 ' createStagingHandoffBridge:bridge.createStagingHandoffBridge,',
 ' createIsolatedGuestFrame:frame.createIsolatedGuestFrame',
 '});',
 '})();',
 ''
].join('\n');
await writeFile(join(dest,'secure-handoff-browser.js'),secureHandoffBundle);
// A unique URL per deployment ensures iPad Safari does not use an old auth bundle.
const assetVersion=/^[a-f0-9]{40}$/i.test(commit||'')?commit.slice(0,12):'local';
for(const f of ['register.html','display.html','index.html','admin.html','inventory.html','staff-test.html','settings.html']){
 let s=await readFile(join('pos',f),'utf8');
 s=s.replaceAll('../config.js','config.js').replaceAll('../backend.js','backend.js').replaceAll('../seasonal.js','seasonal.js').replaceAll('../assets/persen-logo.png','assets/persen-logo.png');
 // Staging-only warnings ("not approved for live selling" etc.) stay visible in staging builds and are hidden in production.
 if(production)s=s.replaceAll(' data-staging-only>',' data-staging-only hidden>');
 if(f==='register.html'){
  s=s.replace('src="stock-alerts.js"','src="stock-alerts.js?v='+assetVersion+'"');
  s=s.replace('href="register-orders.css"','href="register-orders.css?v='+assetVersion+'"');
  s=s.replace('href="soundside-pos.css"','href="soundside-pos.css?v='+assetVersion+'"');
  for(const script of ['register.js','staff-badge-print.js','secure-handoff-browser.js','swivel-mode.js','pin-pad.js','fix-it.js','product-photos.js','pricing.js','pos-settings-model.js','pos-settings.js','quick-quote.js','register-orders.js','show-tools.js']){
   s=s.replace('src="'+script+'"','src="'+script+'?v='+assetVersion+'"');
  }
 }
 await writeFile(join(dest,f),s);
}
await writeFile(join(dest,'_headers'),[
 '/*',
 '  X-Robots-Tag: noindex, nofollow',
 '  X-Content-Type-Options: nosniff',
 '  Referrer-Policy: no-referrer',
 // Protect every employee navigation shell, including the root dashboard route.
 '/',
 '  Cache-Control: no-store',
 '/index.html',
 '  Cache-Control: no-store',
 '/register.html',
 '  Cache-Control: no-store',
 '/display.html',
 '  Cache-Control: no-store',
 '/inventory.html',
 '  Cache-Control: no-store',
 '/admin.html',
 '  Cache-Control: no-store',
 '/staff-test.html',
 '  Cache-Control: no-store',
 '/settings.html',
 '  Cache-Control: no-store',
 '/deployment.json',
 '  Cache-Control: no-store',
 '/handoff-config.js',
 '  Cache-Control: no-store',
 '/config.js',
 '  Cache-Control: no-store',
 '/register.js',
 '  Cache-Control: no-store',
 '/secure-handoff-browser.js',
 '  Cache-Control: no-store',
 '/swivel-mode.js',
 '  Cache-Control: no-store',
 '/pin-pad.js',
 '  Cache-Control: no-store',
 '/stock-alerts.js',
 '  Cache-Control: no-store',
 ''].join('\n'));
await writeFile(join(dest,'deployment.json'),JSON.stringify({environment,commit:/^[a-f0-9]{40}$/i.test(commit||'')?commit:null,guestEntryUrl:guestEntry,guestOrigin:new URL(guestEntry).origin})+'\n');
// Root route now serves index.html (device dashboard); no redirect to cashier.
console.log('Prepared isolated POS Pages output in '+dest);
