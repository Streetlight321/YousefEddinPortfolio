/* ==========================================================
   Private admin API.

   Sign-in goes through Supabase Auth. The access token is kept in an HttpOnly
   cookie and every database call is made with it, so authorisation is decided
   by Postgres (Row Level Security plus the threatwatch.admins table) and not by
   this file or by the page. The secret key is never used here.
   ========================================================== */
import { CATEGORIES, RULES } from '../../../_lib/rules.js';
import { clientIp, json, makeLimiter } from '../../../_lib/http.js';
import { passwordSignIn, rpcAsUser } from '../../../_lib/supabase.js';

const COOKIE = '__Secure-tw_admin';
const COOKIE_ATTRS = 'Path=/api/threatwatch/admin; HttpOnly; Secure; SameSite=Strict';
const EXPORT_PAGE = 1000;
const EXPORT_PAGES = 10;

const allowLogin = makeLimiter(5, 5 * 60_000);

const readToken = (request) => {
  const match = (request.headers.get('Cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w.-]+)`));
  return match ? match[1] : null;
};

const text = (value, max) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
/** Midnight UTC at the start of a YYYY-MM-DD day, plus `days`. */
const dayStart = (value, days = 0) => {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : new Date(time + days * 86_400_000).toISOString();
};

function eventFilters(params) {
  return {
    p_category: Object.hasOwn(CATEGORIES, params.get('category') ?? '') ? params.get('category') : null,
    p_country: /^[A-Z][A-Z0-9]$/.test(params.get('country') ?? '') ? params.get('country') : null,
    p_interaction: ['decoy_served', 'inert_response'].includes(params.get('interaction')) ? params.get('interaction') : null,
    p_search: text(params.get('q'), 80),
    p_from: dayStart(params.get('from')),
    p_to: dayStart(params.get('to'), 1), // the end day is included
  };
}

/** Quote every cell, and defuse anything a spreadsheet would run as a formula. */
export function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

const CSV_COLUMNS = ['id', 'occurred_at', 'method', 'path', 'endpoint', 'category', 'objective', 'rule_id',
  'interaction', 'status', 'country', 'region', 'ua_category', 'user_agent', 'source_id', 'is_test'];

async function login({ request, env }) {
  if (!allowLogin(clientIp(request))) return json({ error: 'Too many attempts. Wait five minutes.' }, 429);
  const body = await request.json().catch(() => null);
  const email = text(body?.email, 200);
  const password = typeof body?.password === 'string' ? body.password.slice(0, 200) : '';
  if (!email || !password) return json({ error: 'Enter an email and password.' }, 400);

  let session;
  try {
    session = await passwordSignIn(env, email, password);
  } catch (err) {
    return err.status >= 400 && err.status < 500
      ? json({ error: 'Sign-in failed.' }, 401)
      : json({ error: 'The sign-in service is unavailable.' }, 503);
  }
  // A valid account that is not on the admin list gets the same answer.
  const admin = await rpcAsUser(env, session.access_token, 'tw_admin_check').catch(() => false);
  if (admin !== true) return json({ error: 'Sign-in failed.' }, 401);

  const maxAge = Math.min(Number(session.expires_in) || 3600, 3600);
  return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=${session.access_token}; Max-Age=${maxAge}; ${COOKIE_ATTRS}` });
}

const signOut = () => json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=; Max-Age=0; ${COOKIE_ATTRS}` });

const GET_ACTIONS = {
  overview: async ({ env, token }) => ({
    ...(await rpcAsUser(env, token, 'tw_admin_overview')),
    categories: CATEGORIES,
    rules: RULES.map(({ id, title, category, objective, respond, pattern }) => ({ id, title, category, objective, respond, pattern })),
    env_switch: env.THREATWATCH_ENABLED !== 'false',
  }),
  events: ({ env, token, params }) => rpcAsUser(env, token, 'tw_admin_events', {
    ...eventFilters(params),
    p_before: /^\d{1,15}$/.test(params.get('before') ?? '') ? Number(params.get('before')) : null,
    p_limit: 50,
  }),
  export: async ({ env, token, params }) => {
    const filters = eventFilters(params);
    const lines = [CSV_COLUMNS.join(',')];
    let before = null;
    for (let page = 0; page < EXPORT_PAGES; page++) {
      const rows = await rpcAsUser(env, token, 'tw_admin_events', { ...filters, p_before: before, p_limit: EXPORT_PAGE });
      for (const row of rows) lines.push(CSV_COLUMNS.map((c) => csvCell(row[c])).join(','));
      if (rows.length < EXPORT_PAGE) break;
      before = rows.at(-1).id;
    }
    return new Response(lines.join('\r\n') + '\r\n', {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="threatwatch-${new Date().toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
};

const POST_ACTIONS = {
  settings: async ({ env, token, request }) => {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return json({ error: 'Invalid settings.' }, 400);
    const ids = RULES.map((r) => r.id);
    return rpcAsUser(env, token, 'tw_admin_update_settings', {
      p_enabled: typeof body.enabled === 'boolean' ? body.enabled : null,
      p_retention_days: Number.isInteger(body.retention_days) ? body.retention_days : null,
      p_disabled_rules: Array.isArray(body.disabled_rules) ? ids.filter((id) => body.disabled_rules.includes(id)) : null,
    });
  },
  prune: async ({ env, token }) => ({ deleted: await rpcAsUser(env, token, 'tw_admin_prune') }),
};

export async function onRequest(context) {
  const { request, env, params: route } = context;
  const url = new URL(request.url);
  const action = route.action;

  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return json({ error: 'not_configured' }, 503);

  if (request.method === 'POST') {
    // Alongside SameSite=Strict, this blocks cross-site form posts.
    if (request.headers.get('Origin') !== url.origin) return json({ error: 'Forbidden.' }, 403);
    if (!(request.headers.get('Content-Type') ?? '').startsWith('application/json')) return json({ error: 'Unsupported content type.' }, 415);
    if (action === 'login') return login(context);
    if (action === 'logout') return signOut();
  } else if (request.method !== 'GET') {
    return json({ error: 'Method not allowed.' }, 405);
  }

  const actions = request.method === 'POST' ? POST_ACTIONS : GET_ACTIONS;
  if (!Object.hasOwn(actions, action)) return json({ error: 'Not found.' }, 404);

  const token = readToken(request);
  if (!token) return json({ error: 'Sign in required.' }, 401);

  try {
    const result = await actions[action]({ request, env, token, params: url.searchParams });
    return result instanceof Response ? result : json(result);
  } catch (err) {
    if (err.status === 401 || err.status === 403) return json({ error: 'Sign in required.' }, 401);
    if (err.status === 400) return json({ error: 'The database rejected that value.' }, 400);
    console.error('threatwatch admin failed', action, err.status, err.code);
    return json({ error: 'The database is unavailable.' }, 503);
  }
}
