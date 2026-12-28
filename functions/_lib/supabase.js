/* Minimal Supabase client: three fetch wrappers, no SDK. */

export class UpstreamError extends Error {
  constructor(status, code) {
    super(`upstream ${status}`);
    this.status = status;
    this.code = code;
  }
}

/** Legacy keys are JWTs and also go in Authorization; new sb_* keys must not. */
function authHeaders(key, userToken) {
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (userToken) headers.Authorization = `Bearer ${userToken}`;
  else if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  return headers;
}

async function send(url, init, timeoutMs) {
  let res;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new UpstreamError(0, err.name === 'TimeoutError' ? 'timeout' : 'network');
  }
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
  if (!res.ok) throw new UpstreamError(res.status, String(body?.code ?? body?.error_code ?? 'http').slice(0, 40));
  return body;
}

const base = (env) => env.SUPABASE_URL.replace(/\/+$/, '');

/** Call a database function with the server-only secret key. */
export const rpcAsService = (env, fn, args = {}, timeoutMs = 5000) =>
  send(`${base(env)}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: authHeaders(env.SUPABASE_SECRET_KEY), body: JSON.stringify(args),
  }, timeoutMs);

/** Call a database function as a signed-in user, so Row Level Security applies. */
export const rpcAsUser = (env, token, fn, args = {}, timeoutMs = 8000) =>
  send(`${base(env)}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: authHeaders(env.SUPABASE_PUBLISHABLE_KEY, token), body: JSON.stringify(args),
  }, timeoutMs);

export const passwordSignIn = (env, email, password) =>
  send(`${base(env)}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: authHeaders(env.SUPABASE_PUBLISHABLE_KEY), body: JSON.stringify({ email, password }),
  }, 8000);

export const isConfigured = (env) =>
  Boolean(env.SUPABASE_URL && env.SUPABASE_SECRET_KEY && env.THREATWATCH_HASH_KEY);
