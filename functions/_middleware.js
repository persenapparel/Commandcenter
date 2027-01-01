/* Keeps repository-only files (SQL, tests, docs, CI workflows, server source) from being
   downloaded from the Command Center site.

   _routes.json lists the dashboard's own pages and assets under "exclude"; those are served
   directly by Cloudflare with the _headers security headers and never reach this code.
   Every other path comes here: repository-only paths get a 404, and everything else
   (including /api/*) is passed through with the same security headers added if missing.
   Paths are decoded and normalized first, so encoded or doubled slashes can't slip past.
   When you add a new dashboard .js/.css file, add it to "exclude" in _routes.json
   (tests/command-center-routes.test.mjs checks this). */
const BLOCKED_PREFIXES = ['/supabase', '/tests', '/website-handoff', '/inventory', '/.github', '/functions', '/scripts', '/node_modules', '/.git'];
const BLOCKED_ROOT_FILE = /^\/[^/]+\.(md|txt|sql|ts|mjs|cjs|yml|yaml|json|sh|lock|log|env)$/;
const BLOCKED_ROOT_NAMES = new Set(['/_headers', '/_redirects', '/_routes.json', '/.env', '/.gitignore']);
const ALLOWED_ROOT_FILES = new Set(['/robots.txt']);
const SECURITY_HEADERS = [
  ['X-Content-Type-Options', 'nosniff'],
  ['X-Frame-Options', 'DENY'],
  ['Referrer-Policy', 'no-referrer'],
  ['X-Robots-Tag', 'noindex, nofollow'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()'],
];

function normalize(pathname) {
  let path = pathname;
  // Decode repeatedly (bounded) so double-encoded forms are judged by what they finally name.
  for (let i = 0; i < 3; i += 1) {
    let next;
    try {
      next = decodeURIComponent(path);
    } catch {
      return null; // malformed encoding: never serve
    }
    if (next === path) break;
    path = next;
  }
  if (/%[0-9a-f]{2}/i.test(path)) return null; // still encoded after 3 passes: refuse
  path = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
  const parts = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return '/' + parts.join('/');
}

export function isBlocked(pathname) {
  const path = normalize(pathname);
  if (path === null) return true;
  if (ALLOWED_ROOT_FILES.has(path)) return false;
  if (BLOCKED_ROOT_NAMES.has(path) || BLOCKED_ROOT_FILE.test(path)) return true;
  return BLOCKED_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + '/'));
}

function withSecurityHeaders(response) {
  const out = new Response(response.body, response);
  for (const [name, value] of SECURITY_HEADERS) {
    if (!out.headers.has(name)) out.headers.set(name, value);
  }
  return out;
}

export async function onRequest(context) {
  if (isBlocked(new URL(context.request.url).pathname)) {
    return withSecurityHeaders(new Response('Not found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    }));
  }
  return withSecurityHeaders(await context.next());
}
