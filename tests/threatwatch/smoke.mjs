/* End-to-end check against a running site.
     node tests/threatwatch/smoke.mjs http://127.0.0.1:8788
   Only point this at your own site. Against production it records real events.
   If every decoy fails, the honeypot is paused or was re-enabled under a minute ago. */
const base = (process.argv[2] ?? 'http://127.0.0.1:8788').replace(/\/$/, '');
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
};
const get = (path, init) => fetch(base + path, { redirect: 'manual', ...init });

for (const path of ['/.env', '/__r331074533.env', '/docker/.env', '/.env.production']) {
  const res = await get(path);
  const body = await res.text();
  check(`decoy ${path}`, res.status === 200 && /^text\/plain/.test(res.headers.get('content-type')) && body.includes('OPENAI_API_KEY='), res.status);
  check('  no-store, noindex', /no-store/.test(res.headers.get('cache-control')) && /noindex/.test(res.headers.get('x-robots-tag')));
}
for (const path of ['/secrets.json', '/firebase-config.json', '/runtime-config.json', '/config.json']) {
  const res = await get(path);
  const body = await res.json().catch(() => null);
  check(`decoy ${path}`, res.status === 200 && body !== null, res.status);
}
check('decoy /docker-compose.yml', (await (await get('/docker-compose.yml')).text()).startsWith('services:'));
check('HEAD /.env has no body', (await (await get('/.env', { method: 'HEAD' })).text()) === '');
check('POST /.env gets no decoy', (await get('/.env', { method: 'POST', body: 'x=1' })).status === 404);

for (const path of ['/config.php', '/storage/logs/laravel.log', '/xmlrpcs.php', '/wp-admin/user/user/cache.php',
  '/wp-content/plugins/hellopress/wp_filemanager.php', '/healthcheck.php', '/@vite/client', '/.git/config', '/admin/login']) {
  const res = await get(path);
  check(`inert ${path}`, res.status === 404 && (await res.text()) === 'Not Found\n', res.status);
}
for (const path of ['/', '/projects', '/blog/', '/energy-dashboard/', '/firefighting/', '/gym-dashboard/', '/tft-team-search/',
  '/styles.css', '/site.js', '/Me.png', '/Yousef_R%C3%A9sum%C3%A9.pdf', '/threatwatch/', '/threatwatch/how-it-works', '/threatwatch/admin/']) {
  const res = await get(path);
  check(`page ${path}`, res.status === 200, res.status);
  // Unknown paths return the homepage with a 200, so check the content too.
  if (path.startsWith('/threatwatch')) check('  is the real page', /<title>[^<]*ThreatWatch/.test(await res.text()));
}
for (const action of ['overview', 'events', 'export']) {
  check(`admin ${action} needs a session`, (await get(`/api/threatwatch/admin/${action}`)).status === 401);
}
check('admin POST needs same origin', (await get('/api/threatwatch/admin/settings', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' })).status === 403);
check('bad filter is rejected', (await get('/api/threatwatch/summary?category=nope')).status === 400);
const summary = await get('/api/threatwatch/summary?range=24h');
const text = await summary.text();
check('summary responds', summary.status === 200, summary.status);
check('summary leaks no raw fields', !/source_id|user_agent|region|"path"|event_id/.test(text));

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exitCode = failed ? 1 : 0;
