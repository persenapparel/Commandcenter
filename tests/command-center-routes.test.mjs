// Checks that the Command Center site serves only its own pages and assets, and that repository
// files (SQL, tests, docs, workflows, server source) are refused. Run:
//   node --test tests/command-center-routes.test.mjs
// Pure Node; no network. The live Cloudflare behaviour still has to be checked after a deploy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const middlewareSource = fs.readFileSync(path.join(root, 'functions', '_middleware.js'), 'utf8');
// Import from source text so this works without a package.json "type" setting.
const { isBlocked, onRequest } = await import('data:text/javascript;base64,' + Buffer.from(middlewareSource).toString('base64'));
const routes = JSON.parse(fs.readFileSync(path.join(root, '_routes.json'), 'utf8'));

const ALLOWED = ['/', '/index.html', '/robots.txt', '/admin.js', '/config.js', '/assets/persen-logo.png', '/assets/seasonal/winter-apparel.webp', '/api/seasonal-store/dashboard', '/api/seasonal-store/manage', '/api/seasonal-store/upload'];
const BLOCKED = [
  '/README.txt', '/PROJECT_STATUS.md', '/V5_3_HOLIDAY_INSTALL.md', '/_routes.json', '/_headers', '/.env', '/.gitignore', '/package.json', '/deploy.sh',
  '/supabase', '/supabase/', '/supabase/migrations/x.sql', '/supabase/functions/pos-guest-checkout/index.ts',
  '/tests/holiday-checkout-fixture.sql', '/tests/helpers/command-center-harness.mjs',
  '/inventory/README.md', '/website-handoff/soundside-track.js', '/website-handoff/README-site-traffic.md', '/.github/workflows/command-center-checks.yml', '/functions/_middleware.js', '/.git/config', '/scripts/x.sh',
  // Bypass attempts: case, encoding, doubled or back slashes, dot segments.
  '/SUPABASE/migrations/x.sql', '/Readme.TXT', '/%73upabase/x.sql', '/supabase%2Fx.sql', '/%2573upabase/x.sql', '//supabase/x.sql',
  '/assets/../supabase/x.sql', '/assets/%2e%2e/tests/x.mjs', '/x/..%2F..%2Ftests/a.mjs', '/supabase\\x.sql', '/./PROJECT_STATUS.md',
  '/%E0%A4%A', '/%25252573upabase/x.sql',
];

test('dashboard pages, assets and the API are not blocked', () => {
  for (const p of ALLOWED) assert.equal(isBlocked(p), false, p);
});

test('repository-only files and folders are blocked, including encoded and dotted forms', () => {
  for (const p of BLOCKED) assert.equal(isBlocked(p), true, p);
});

test('every document or data file in the repository root is blocked (except robots.txt)', () => {
  const files = fs.readdirSync(root).filter((f) => fs.statSync(path.join(root, f)).isFile());
  const exposed = files.filter((f) => /\.(md|txt|sql|ts|mjs|cjs|ya?ml|json|sh|lock|log|env)$/i.test(f) && f !== 'robots.txt' && !isBlocked('/' + f));
  assert.deepEqual(exposed, []);
  for (const dir of fs.readdirSync(root).filter((f) => fs.statSync(path.join(root, f)).isDirectory())) {
    if (dir === 'assets') continue;
    assert.equal(isBlocked('/' + dir + '/anything'), true, `folder /${dir}/ is not blocked`);
  }
});

test('a blocked request gets a plain 404 with security headers and is never passed on', async () => {
  let passedOn = false;
  const res = await onRequest({ request: new Request('https://admin.example.test/supabase/migrations/x.sql'), next: async () => { passedOn = true; return new Response('secret'); } });
  assert.equal(res.status, 404);
  assert.equal(passedOn, false);
  assert.equal(await res.text(), 'Not found');
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
});

test('an allowed request is passed through with security headers added, keeping its own', async () => {
  const res = await onRequest({
    request: new Request('https://admin.example.test/api/seasonal-store/dashboard'),
    next: async () => new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json', 'Referrer-Policy': 'same-origin' } }),
  });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '{"ok":true}');
  assert.equal(res.headers.get('Content-Type'), 'application/json');
  assert.equal(res.headers.get('Referrer-Policy'), 'same-origin', 'existing header was overwritten');
  assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex, nofollow');
});

test('_routes.json sends every path through the check except the dashboard files', () => {
  assert.equal(routes.version, 1);
  assert.deepEqual(routes.include, ['/*']);
  assert.ok(routes.include.length + routes.exclude.length <= 100, 'Cloudflare allows at most 100 rules');
  const excluded = new Set(routes.exclude);
  for (const rule of routes.exclude) {
    const p = rule.replace(/\*$/, 'x.png');
    assert.equal(isBlocked(p), false, `${rule} is excluded from the check but would be blocked`);
    assert.ok(rule === '/' || rule === '/assets/*' || fs.existsSync(path.join(root, rule)), `${rule} is excluded but does not exist`);
  }
  // Every root .js/.css file must bypass the Function, or it would be served without _headers.
  for (const f of fs.readdirSync(root).filter((x) => /\.(js|css)$/.test(x))) assert.ok(excluded.has('/' + f), `add "/${f}" to exclude in _routes.json`);
  // Every local file index.html loads must be excluded too.
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (/^(https?:|mailto:|#|data:)/.test(ref)) continue;
    const p = '/' + ref.split('?')[0].replace(/^\.?\//, '');
    assert.ok(excluded.has(p) || (p.startsWith('/assets/') && excluded.has('/assets/*')), `index.html loads ${p}, which is not in exclude`);
  }
});

test('the API folder is not excluded, so /api/* keeps its Pages Function', () => {
  assert.ok(fs.existsSync(path.join(root, 'functions', 'api')));
  assert.ok(!routes.exclude.some((r) => r === '/api' || r.startsWith('/api/') || r === '/*'));
});
