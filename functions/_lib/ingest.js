/* ==========================================================
   Turns a request into a sanitised event and stores it.

   Read from the request: path, method, User-Agent, connecting IP (hashed, then
   dropped) and Cloudflare's country and region. Never read: query string, body,
   cookies, Authorization, or any other header.
   ========================================================== */
import { categoriseUserAgent } from './rules.js';
import { clientIp, makeLimiter } from './http.js';
import { rpcAsService } from './supabase.js';

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

/** Printable ASCII only: no control characters, so no log or terminal injection.
    Accents are split off first, so "São Paulo" becomes "Sao Paulo". */
export const clean = (value, max) =>
  String(value ?? '').slice(0, max * 4).normalize('NFD').replace(/[^\x20-\x7e]/g, '').trim().slice(0, max);

/** IPv6 clients usually hold a whole /64, so that prefix is what gets hashed. */
export function addressKey(ip) {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined
    ? left
    : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

export async function pseudonymise(ip, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(addressKey(ip)));
  return [...new Uint8Array(mac)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const requestMethod = (request) => (METHODS.includes(request.method) ? request.method : 'OTHER');

export function buildEvent(request, match, { sourceId, status, interaction }) {
  const ua = clean(request.headers.get('User-Agent'), 160);
  const country = clean(request.cf?.country, 2).toUpperCase();
  return {
    path: clean(new URL(request.url).pathname, 200),
    endpoint: match.endpoint,
    method: requestMethod(request),
    user_agent: ua,
    ua_category: categoriseUserAgent(ua),
    // XX means unknown. T1 is Cloudflare's code for Tor.
    country: /^[A-Z][A-Z0-9]$/.test(country) && country !== 'XX' ? country : null,
    region: clean(request.cf?.region, 80) || null,
    source_id: sourceId,
    rule_id: match.ruleId,
    category: match.category,
    objective: match.objective,
    status,
    interaction,
  };
}

const underLimit = makeLimiter(120);

/* Counts that could not be written are carried to the next successful insert,
   so an outage or a burst shows up in the admin view instead of vanishing. */
const carry = { suppressed: 0, failures: 0, reason: '' };

export async function recordEvent(env, request, match, outcome) {
  const sourceId = await pseudonymise(clientIp(request), env.THREATWATCH_HASH_KEY);
  if (!underLimit(sourceId)) {
    carry.suppressed++;
    return;
  }
  const sending = { ...carry };
  carry.suppressed = 0;
  carry.failures = 0;
  try {
    await rpcAsService(env, 'tw_ingest', {
      p_event: buildEvent(request, match, { sourceId, ...outcome }),
      p_carry: sending,
    }, 4000);
  } catch (err) {
    carry.suppressed += sending.suppressed;
    carry.failures += sending.failures + 1;
    carry.reason = `${err.status ?? 'error'}:${err.code ?? 'unknown'}`;
    console.error('threatwatch ingest failed', carry.reason);
  }
}

/* Runtime switches (enabled, disabled rules) come from the database, and are
   only fetched once a path has already matched a rule. */
let config = { enabled: true, disabled_rules: [] };
let configExpires = 0;

export async function loadConfig(env) {
  if (Date.now() < configExpires) return config;
  configExpires = Date.now() + 60_000;
  try {
    config = (await rpcAsService(env, 'tw_config', {}, 1500)) ?? config;
  } catch {
    configExpires = Date.now() + 15_000; // keep the last known settings, retry soon
  }
  return config;
}
