import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { CATEGORIES, RULES, categoriseUserAgent, classify } from '../../functions/_lib/rules.js';

const root = new URL('../../', import.meta.url);
const cat = (path, opts) => classify(path, opts)?.category ?? null;

test('paths seen in the site analytics are classified', () => {
  const expected = {
    '/.env': 'environment_file',
    '/__r331074533.env': 'environment_file',
    '/docker/.env': 'environment_file',
    '/.env.backup': 'environment_file',
    '/.env~': 'environment_file',
    '/.env_copy': 'environment_file',
    '/secrets.json': 'credential_harvesting',
    '/.config/gcloud/application_default_credentials.json': 'credential_harvesting',
    '/gcp-sa.json': 'credential_harvesting',
    '/keyfile.json': 'credential_harvesting',
    '/google-credentials.json': 'credential_harvesting',
    '/firebase-key.json': 'credential_harvesting',
    '/phpinfo': 'infrastructure',
    '/firebase-config.json': 'configuration_file',
    '/runtime-config.json': 'configuration_file',
    '/config.json': 'configuration_file',
    '/config.php': 'configuration_file',
    '/docker-compose.yml': 'configuration_file',
    '/storage/logs/laravel.log': 'sensitive_file',
    '/.git/config': 'sensitive_file',
    '/xmlrpcs.php': 'wordpress',
    '/wp-admin/user/user/cache.php': 'wordpress',
    '/wp-content/plugins/hellopress/wp_filemanager.php': 'wordpress',
    '/healthcheck.php': 'infrastructure',
    '/@vite/client': 'infrastructure',
    '/admin/login': 'admin_endpoint',
    '//buy.php': 'php',
    '/__r385300671': 'automated_scanning',
    "/(X(A))/x:%E2%80%A8HttpContext.Current'/.../default.aspx": 'automated_scanning',
    '/.something-odd': 'unclassified',
  };
  for (const [path, category] of Object.entries(expected)) assert.equal(cat(path), category, path);
});

test('encoded and doubled-slash variants do not slip past', () => {
  assert.equal(cat('/%2eenv'), 'environment_file');
  assert.equal(cat('//.ENV'), 'environment_file');
  assert.equal(cat('/%'), null); // malformed escape must not throw
});

test('ordinary requests are left alone', () => {
  for (const path of ['/', '/projects', '/threatwatch', '/blog', '/about', '/environment', '/manifest.json',
    '/.well-known/security.txt', '/license.txt', '/apple-touch-icon.png']) {
    assert.equal(classify(path), null, path);
  }
});

test('no real file in the repository is caught by a rule', () => {
  const routes = JSON.parse(readFileSync(new URL('_routes.json', root)));
  assert.ok(routes.include.length + routes.exclude.length <= 100);
  const excluded = routes.exclude.map((r) => new RegExp('^' + r.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'));
  const files = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
    .split('\0').filter(Boolean)
    // Pages never serves the first three. The rest is source nobody needs over the web.
    .filter((f) => !/^(functions\/|supabase\/|tests\/|tools\/|_routes\.json$|_headers$)/.test(f));
  for (const file of files) {
    const path = new URL('/' + file.split('/').map(encodeURIComponent).join('/'), 'https://x').pathname;
    if (excluded.some((re) => re.test(path))) continue;
    assert.equal(classify(path), null, `${path} would be hidden by the honeypot`);
  }
});

test('public labels never repeat text chosen by the visitor', () => {
  const marker = 'offensive-words';
  const shapes = ['/M/.env', '/M.env', '/.env.M', '/M.php', '/wp-content/plugins/M/x.php', '/wp-M.php', '/config/M.php',
    '/.git/M', '/M.sql', '/admin/M', '/.M', '/.aws/M', '/M.aspx', '/actuator/M', '/@id/M', '/M/secrets.json', '/M/config.json',
    '/M/docker-compose.yml', '/M/firebase.json', '/M/id_rsa', '/M/adminer.php', '/M/../%2e%2e/x${M}'];
  for (const shape of shapes) {
    const hit = classify(shape.replaceAll('M', marker));
    assert.ok(hit, shape);
    assert.ok(!hit.endpoint.includes('offensive'), `${shape} leaked as ${hit.endpoint}`);
    assert.match(hit.endpoint, /^\/[\w\-.@<>/… ]{0,79}$/);
  }
});

test('disabled rules do not match', () => {
  assert.equal(classify('/.env', { disabled: ['env-file'] }), null);
});

test('methods and user agents feed the fallback rules', () => {
  assert.equal(cat('/anything', { method: 'POST' }), 'unclassified');
  assert.equal(cat('/anything', { uaCategory: 'scanner' }), 'automated_scanning');
  assert.equal(categoriseUserAgent(''), 'empty');
  assert.equal(categoriseUserAgent('python-requests/2.31'), 'python');
  assert.equal(categoriseUserAgent('Mozilla/5.0 zgrab/0.x'), 'scanner');
});

test('rule table is well formed, and slow input does not hang it', () => {
  assert.equal(new Set(RULES.map((r) => r.id)).size, RULES.length);
  for (const rule of RULES) assert.ok(CATEGORIES[rule.category], rule.id);
  const start = performance.now();
  for (const evil of ['/' + 'a'.repeat(9000), '/' + '.env'.repeat(2000), '/wp-' + '-'.repeat(9000), '/.'.repeat(4000)]) classify(evil);
  assert.ok(performance.now() - start < 200);
});
