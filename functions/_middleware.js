/* ==========================================================
   ThreatWatch honeypot.

   _routes.json keeps real pages and assets away from this file, so they stay
   static. What arrives here is a path the site does not have, or an API call.
   Anything that matches no rule falls through to normal static handling.
   ========================================================== */
import { categoriseUserAgent, classify } from './_lib/rules.js';
import { decoyResponse, inertResponse, isDecoy } from './_lib/decoys.js';
import { loadConfig, recordEvent, requestMethod } from './_lib/ingest.js';
import { isConfigured } from './_lib/supabase.js';

export async function onRequest(context) {
  const { request, env, next } = context;
  const { pathname } = new URL(request.url);

  if (pathname.startsWith('/api/threatwatch/')) return next();
  if (env.THREATWATCH_ENABLED === 'false' || !isConfigured(env)) return next();

  const method = requestMethod(request);
  const match = classify(pathname, {
    method,
    uaCategory: categoriseUserAgent(request.headers.get('User-Agent')),
  });
  if (!match) return next();

  const config = await loadConfig(env);
  if (!config.enabled || config.disabled_rules.includes(match.ruleId)) return next();

  const serveDecoy = isDecoy(match.respond) && (method === 'GET' || method === 'HEAD');
  const response = serveDecoy ? decoyResponse(match.respond, method) : inertResponse(method);

  // Logging happens after the response is sent and can never break it.
  context.waitUntil(recordEvent(env, request, match, {
    status: response.status,
    interaction: serveDecoy ? 'decoy_served' : 'inert_response',
  }));
  return response;
}
