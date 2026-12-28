/* Public, aggregated statistics. Every parameter is validated, results are
   cached at the edge for a minute, and the last good copy is served if the
   database is unreachable. */
import { CATEGORIES } from '../../_lib/rules.js';
import { clientIp, json, makeLimiter } from '../../_lib/http.js';
import { isConfigured, rpcAsService } from '../../_lib/supabase.js';

const FRESH_SECONDS = 60;
const STALE_SECONDS = 86_400;
const HOUR = 3_600_000;
const PRESETS = { '24h': 24 * HOUR, '7d': 7 * 24 * HOUR, '30d': 30 * 24 * HOUR, all: null };

const allowRequest = makeLimiter(60);

function parseDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

/** Returns { key, args } or { error }. `key` is the canonical cache key. */
export function parseQuery(params, now = Date.now()) {
  const range = params.get('range') ?? '7d';
  let from = null;
  let to = null;
  const key = new URLSearchParams({ range });

  if (range === 'custom') {
    const start = parseDay(params.get('from'));
    const end = parseDay(params.get('to'));
    if (!start || !end || start > end) return { error: 'Choose a valid start and end date.' };
    from = start.toISOString();
    to = new Date(end.getTime() + 24 * HOUR).toISOString(); // the end day is included
    key.set('from', params.get('from'));
    key.set('to', params.get('to'));
  } else if (Object.hasOwn(PRESETS, range)) {
    if (PRESETS[range]) from = new Date(now - PRESETS[range]).toISOString();
  } else {
    return { error: 'Unknown date range.' };
  }

  const category = params.get('category') || null;
  const endpoint = params.get('endpoint') || null;
  const country = params.get('country') || null;
  if (category && !Object.hasOwn(CATEGORIES, category)) return { error: 'Unknown category.' };
  if (endpoint && !/^\/[\w\-.@<>/… ]{0,79}$/.test(endpoint)) return { error: 'Unknown endpoint.' };
  if (country && !/^[A-Z][A-Z0-9]$/.test(country)) return { error: 'Unknown country.' };
  if (category) key.set('category', category);
  if (endpoint) key.set('endpoint', endpoint);
  if (country) key.set('country', country);

  return {
    key: key.toString(),
    args: { p_from: from, p_to: to, p_category: category, p_endpoint: endpoint, p_country: country },
  };
}

export async function onRequestGet({ request, env, waitUntil }) {
  if (!isConfigured(env)) return json({ error: 'not_configured' }, 503);
  if (!allowRequest(clientIp(request))) return json({ error: 'rate_limited' }, 429, { 'Retry-After': '60' });

  const url = new URL(request.url);
  const query = parseQuery(url.searchParams);
  if (query.error) return json({ error: 'bad_request', message: query.error }, 400);

  const cache = caches.default;
  const cacheKey = (kind) => new Request(`${url.origin}/api/threatwatch/_cache/${kind}?${query.key}`);

  const fresh = await cache.match(cacheKey('fresh'));
  if (fresh) return json(await fresh.json());

  try {
    const data = await rpcAsService(env, 'tw_public_summary', {
      ...query.args,
      p_include_test: env.THREATWATCH_INCLUDE_TEST === 'true',
    }, 8000);
    const store = (kind, ttl) => cache.put(cacheKey(kind), json(data, 200, { 'Cache-Control': `public, max-age=${ttl}` }));
    waitUntil(Promise.all([store('fresh', FRESH_SECONDS), store('stale', STALE_SECONDS)]));
    return json(data);
  } catch (err) {
    console.error('threatwatch summary failed', err.status, err.code);
    const stale = await cache.match(cacheKey('stale'));
    if (stale) return json({ ...(await stale.json()), stale: true });
    return json({ error: 'unavailable' }, 503);
  }
}
