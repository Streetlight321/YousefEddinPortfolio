/* Shared helpers for the ThreatWatch API routes. */

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
      ...headers,
    },
  });
}

/**
 * Fixed-window limiter held in memory. Each Cloudflare isolate has its own
 * count, so this blunts bursts and is not a hard guarantee. The hard limits on
 * writes live in the database.
 */
export function makeLimiter(limit, windowMs = 60_000, maxKeys = 2000) {
  const hits = new Map();
  return (key) => {
    const slot = Math.floor(Date.now() / windowMs);
    const seen = hits.get(key);
    if (seen && seen.slot === slot) return ++seen.n <= limit;
    if (hits.size >= maxKeys) hits.clear();
    hits.set(key, { slot, n: 1 });
    return true;
  };
}

export const clientIp = (request) => request.headers.get('CF-Connecting-IP') ?? '';
