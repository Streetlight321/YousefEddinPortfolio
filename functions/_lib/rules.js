/* ==========================================================
   ThreatWatch detection rules.

   This file is the whole classifier. Rules are tried top to bottom and the
   first match wins, so specific rules sit above general ones.

   Each rule separates two things on purpose:
     category   what was OBSERVED: the kind of path that was requested
     objective  what is INFERRED: what a request like that is usually after

   `endpoint` returns the only form of the path that is ever shown publicly.
   Paths are written by strangers, so a public label is either on a list in this
   file or a generic pattern. The raw path stays in the admin view.
   ========================================================== */

export const CATEGORIES = {
  credential_harvesting: 'Credential Harvesting',
  environment_file: 'Environment File Discovery',
  configuration_file: 'Configuration File Discovery',
  wordpress: 'WordPress Vulnerability Scanning',
  php: 'PHP Vulnerability Scanning',
  infrastructure: 'Infrastructure Reconnaissance',
  admin_endpoint: 'Administrative Endpoint Discovery',
  sensitive_file: 'Sensitive File Discovery',
  automated_scanning: 'Automated Scanning',
  unclassified: 'Unclassified Suspicious Activity',
};

const lastSegment = (p) => p.slice(p.lastIndexOf('/') + 1);
const isNested = (p) => p.lastIndexOf('/') > 0;

/** Show a name only if it is on the list; otherwise use the placeholder. */
const known = (names, fallback) => (p) => {
  const file = lastSegment(p);
  if (!names.includes(file)) return fallback;
  return (isNested(p) ? '/…/' : '/') + file;
};

const ENV_SUFFIXES = [
  'backup', 'bak', 'ci', 'dev', 'development', 'dist', 'docker', 'example', 'json', 'live',
  'local', 'old', 'prod', 'production', 'remote', 'sample', 'save', 'staging', 'test',
];

function envLabel(p) {
  const file = lastSegment(p);
  const dir = isNested(p) ? '/<dir>/' : '/';
  if (file === '.env') return dir + '.env';
  if (file.startsWith('.env')) {
    const suffix = file.slice(5);
    return dir + (file[4] === '.' && ENV_SUFFIXES.includes(suffix) ? file : '.env<variant>');
  }
  return dir + '<name>.env';
}

export const RULES = [
  {
    id: 'env-file',
    title: 'Environment file request',
    category: 'environment_file',
    objective: 'credential_access',
    respond: 'env',
    pattern: '…/.env, …/.env.*, …/<name>.env',
    test: (p) => /\/[^/]{0,80}\.env(?:[._~-][^/]{0,40}|\d{0,4})?$/.test(p),
    endpoint: envLabel,
  },
  {
    id: 'cloud-credentials',
    title: 'Credential file request',
    category: 'credential_harvesting',
    objective: 'credential_access',
    respond: 'secrets-json',
    pattern: 'secrets.json, credentials.json, service-account.json, …',
    test: (p) => /\/((google|gcp|gcloud|aws|firebase|cloud)[-_])?(secrets?|credentials?|service[-_]?account([-_]?key)?|application_default_credentials|api[-_]?keys?|key-?file)\.json$|\/(google|gcp|gcloud|firebase|cloud)[-_](sa|key)\.json$/.test(p),
    endpoint: known(
      ['secrets.json', 'credentials.json', 'service-account.json', 'application_default_credentials.json'],
      '/<credentials>.json',
    ),
  },
  {
    id: 'key-material',
    title: 'Key material request',
    category: 'credential_harvesting',
    objective: 'credential_access',
    respond: 'inert',
    pattern: '.aws/, .ssh/, .netrc, .npmrc, id_rsa, *.pem',
    test: (p) => /\/\.(aws|ssh|kube|docker)\/|\/(\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.htpasswd|id_(rsa|ed25519|ecdsa|dsa))$|\.(pem|ppk|p12|pfx|key)$/.test(p),
    endpoint: (p) => {
      const dir = p.match(/\/\.(aws|ssh|kube|docker)\//);
      if (dir) return `/.${dir[1]}/…`;
      return known(['.netrc', '.npmrc', '.pypirc', '.git-credentials', '.htpasswd', 'id_rsa', 'id_ed25519'], '/<private key>')(p);
    },
  },
  {
    id: 'firebase-config',
    title: 'Firebase configuration request',
    category: 'configuration_file',
    objective: 'credential_access',
    respond: 'firebase-json',
    pattern: 'firebase-config.json, firebase.json, google-services.json',
    test: (p) => /\/(firebase([-_.]?(config|adminsdk))?|google-services)\.json$/.test(p),
    endpoint: known(['firebase-config.json', 'firebase.json', 'google-services.json'], '/<firebase>.json'),
  },
  {
    id: 'app-config-json',
    title: 'Application configuration request',
    category: 'configuration_file',
    objective: 'credential_access',
    respond: 'config-json',
    pattern: 'config.json, runtime-config.json, settings.json, …',
    test: (p) => /\/((runtime|app|env|site|prod|production|local)[-_.])?(config|settings|appsettings)(\.(prod|production|dev|local))?\.json$/.test(p),
    endpoint: known(['config.json', 'runtime-config.json', 'settings.json', 'appsettings.json', 'app-config.json'], '/<config>.json'),
  },
  {
    id: 'compose-file',
    title: 'Docker Compose file request',
    category: 'configuration_file',
    objective: 'credential_access',
    respond: 'compose-yaml',
    pattern: 'docker-compose*.yml, compose.yaml',
    test: (p) => /\/(docker-)?compose([._-][a-z0-9_-]{1,20})?\.ya?ml$/.test(p),
    endpoint: known(['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'], '/<compose>.yml'),
  },
  {
    id: 'wordpress',
    title: 'WordPress path probe',
    category: 'wordpress',
    objective: 'software_exploitation',
    respond: 'inert',
    pattern: '/wp-*, xmlrpc.php, wlwmanifest.xml',
    test: (p) => /\/(wp-[a-z0-9_-]+|wordpress|xmlrpcs?\.php|wlwmanifest\.xml)(\/|\.php|$)/.test(p) || /\/(xmlrpcs?\.php|wlwmanifest\.xml)$/.test(p),
    endpoint: (p) => {
      if (/wp-content\/plugins\//.test(p)) return '/wp-content/plugins/…';
      if (/wp-content\/themes\//.test(p)) return '/wp-content/themes/…';
      if (/wp-content(\/|$)/.test(p)) return '/wp-content/…';
      if (/wp-includes(\/|$)/.test(p)) return '/wp-includes/…';
      if (/wp-admin(\/|$)/.test(p)) return '/wp-admin/…';
      return known(['wp-login.php', 'wp-config.php', 'wp-cron.php', 'xmlrpc.php', 'xmlrpcs.php', 'wlwmanifest.xml'], '/<wordpress path>')(p);
    },
  },
  {
    id: 'config-file',
    title: 'Configuration file request',
    category: 'configuration_file',
    objective: 'credential_access',
    respond: 'inert',
    pattern: 'config.php, web.config, *.ini, *.toml, database.yml, …',
    test: (p) => /\/(config(uration)?|settings|database|db|local|parameters|application|secrets)\.(php|ya?ml|ini|toml|properties|xml|js|ts)(\.(bak|old|save|txt))?$|\/web\.config$|\/config\/[a-z0-9_.-]+\.php$/.test(p),
    endpoint: (p) => (/\/config\/[^/]+\.php$/.test(p)
      ? '/config/<name>.php'
      : known(['config.php', 'configuration.php', 'settings.php', 'web.config', 'database.yml', 'application.yml', 'application.properties'], '/<config file>')(p)),
  },
  {
    id: 'sensitive-file',
    title: 'Sensitive file request',
    category: 'sensitive_file',
    objective: 'information_gathering',
    respond: 'inert',
    pattern: '.git/, .svn/, laravel.log, *.sql, *.bak, archives',
    test: (p) => /\/\.(git|svn|hg|bzr)(\/|$)|\/\.(ds_store|bash_history|htaccess|vscode\/sftp\.json)$|\.(log|sql|sqlite3?|db|bak|old|swp|tar|tgz|gz|zip|rar|7z|dump)$/.test(p),
    endpoint: (p) => {
      const vcs = p.match(/\/\.(git|svn|hg|bzr)(\/|$)/);
      if (vcs) return p.endsWith('/.git/config') ? '/.git/config' : `/.${vcs[1]}/…`;
      if (p === '/storage/logs/laravel.log') return p;
      const ext = p.match(/\.(log|sql|sqlite3?|db|bak|old|swp|tar|tgz|gz|zip|rar|7z|dump)$/);
      return ext ? `/<name>.${ext[1]}` : known(['.ds_store', '.bash_history', '.htaccess', 'sftp.json'], '/<file>')(p);
    },
  },
  {
    id: 'infrastructure',
    title: 'Infrastructure probe',
    category: 'infrastructure',
    objective: 'information_gathering',
    respond: 'inert',
    pattern: '/@vite/, /actuator, /server-status, phpinfo.php, …',
    test: (p) => /^\/(@vite|@id|@fs|@react-refresh|\.vite|actuator|server-(status|info)|_profiler|_ignition|telescope|horizon|metrics|debug|solr|jenkins|hudson|graphql|swagger|v2\/_catalog|api-docs|_next\/webpack-hmr|cgi-bin|boaform|hnap1|owa|autodiscover|livewire)(\/|\.php|$)|\/_?(php[-_]?info|pinfo|server-info|healthcheck)\.php$|^\/phpinfo$/.test(p),
    endpoint: (p) => {
      if (/^\/(@vite|@id|@fs|@react-refresh|\.vite)/.test(p)) return p === '/@vite/client' ? p : '/<vite dev server>';
      if (/\.php$|phpinfo$/.test(p)) return known(['phpinfo.php', 'healthcheck.php', 'server-info.php'], '/<phpinfo>.php')(p);
      const root = p.split('/')[1];
      return `/${root}`;
    },
  },
  {
    id: 'admin-endpoint',
    title: 'Administrative endpoint probe',
    category: 'admin_endpoint',
    objective: 'access_attempt',
    respond: 'inert',
    pattern: '/admin, /login, /phpmyadmin, /manager/html, …',
    test: (p) => /^\/(admin(istrator|er|panel|cp)?|login|signin|auth\/login|user\/login|users\/sign_in|register|setup|install|dashboard|panel|cpanel|backend|console|phpmyadmin|pma|myadmin|manager\/html|webmail)(\/|\.php|\.aspx?|\.html|$)/.test(p) || /\/(adminer|login|admin)\.php$/.test(p),
    endpoint: (p) => {
      const root = p.split('/')[1].replace(/\.(php|aspx?|html)$/, '');
      const listed = ['admin', 'administrator', 'login', 'signin', 'register', 'setup', 'install', 'dashboard', 'panel', 'cpanel', 'console', 'phpmyadmin', 'webmail', 'manager'];
      return listed.includes(root) ? `/${root}` : '/<admin path>';
    },
  },
  {
    id: 'encoded-payload',
    title: 'Payload embedded in URL',
    category: 'automated_scanning',
    objective: 'software_exploitation',
    respond: 'inert',
    pattern: 'template, traversal and script strings inside a path',
    test: (p) => /\.\.[/\\]|\$\{|<script|<%|\/\(x\(|httpcontext|etc\/passwd|win\.ini|[\u0000-\u001f\u2028\u2029]/.test(p),
    endpoint: () => '/<payload in URL>',
  },
  {
    id: 'php-probe',
    title: 'PHP script probe',
    category: 'php',
    objective: 'software_exploitation',
    respond: 'inert',
    pattern: '*.php, *.phtml, /vendor/phpunit/…',
    test: (p) => /\.(php\d?|phtml|phar)(\/|$)|\/vendor\/phpunit\//.test(p),
    endpoint: (p) => {
      if (/\/vendor\/phpunit\//.test(p)) return '/vendor/phpunit/…';
      return known(['index.php', 'info.php', 'test.php', 'shell.php', 'upload.php', 'file.php', 'tinyfilemanager.php'], '/<name>.php')(p);
    },
  },
  {
    id: 'random-canary',
    title: 'Random-path check',
    category: 'automated_scanning',
    objective: 'information_gathering',
    respond: 'inert',
    pattern: '/__r<digits>',
    test: (p) => /^\/__r\d{4,}/.test(p),
    endpoint: () => '/__r<digits>',
  },
  {
    id: 'other-stack',
    title: 'Server-side script probe',
    category: 'automated_scanning',
    objective: 'software_exploitation',
    respond: 'inert',
    pattern: '*.asp, *.aspx, *.jsp, *.cgi',
    test: (p) => /\.(aspx?|ashx|asmx|jspx?|cgi|do|action)$/.test(p),
    endpoint: (p) => `/<name>.${p.match(/\.([a-z]+)$/)[1]}`,
  },
  {
    id: 'scanner-agent',
    title: 'Self-identified scanner',
    category: 'automated_scanning',
    objective: 'information_gathering',
    respond: 'inert',
    pattern: 'any unknown path requested by a known scanning tool',
    test: (p, ctx) => ctx.uaCategory === 'scanner',
    endpoint: () => '/<other path>',
  },
  {
    id: 'hidden-path',
    title: 'Hidden path request',
    category: 'unclassified',
    objective: 'unknown',
    respond: 'inert',
    pattern: 'any other dot-path',
    test: (p) => /\/\.(?!well-known(\/|$)|claude\/|gitignore$)[^/]/.test(p),
    endpoint: () => '/.<hidden path>',
  },
  {
    id: 'unexpected-method',
    title: 'Write request to a static site',
    category: 'unclassified',
    objective: 'unknown',
    respond: 'inert',
    pattern: 'any method other than GET, HEAD or OPTIONS',
    test: (p, ctx) => !['GET', 'HEAD', 'OPTIONS'].includes(ctx.method),
    endpoint: () => '/<static path>',
  },
];

/** Lower-cased, once-decoded, slash-collapsed form used only for matching. */
export function normalisePath(pathname) {
  let p = String(pathname).slice(0, 2048);
  try { p = decodeURIComponent(p); } catch { /* malformed escapes: match the encoded form */ }
  return p.replace(/\/{2,}/g, '/').toLowerCase();
}

export function classify(pathname, { method = 'GET', uaCategory = 'other', disabled = [] } = {}) {
  const p = normalisePath(pathname);
  const ctx = { method, uaCategory };
  const rule = RULES.find((r) => r.test(p, ctx));
  if (!rule || disabled.includes(rule.id)) return null;
  return {
    ruleId: rule.id,
    category: rule.category,
    objective: rule.objective,
    respond: rule.respond,
    endpoint: rule.endpoint(p).slice(0, 80),
  };
}

const UA_RULES = [
  ['scanner', /zgrab|masscan|nuclei|nikto|sqlmap|nmap|wpscan|gobuster|dirbuster|feroxbuster|ffuf|httpx|censys|shodan|expanse|internetmeasurement|leakix|l9explore|l9tcpid|odin|netcraft|scan/i],
  ['crawler', /bot\b|crawler|spider|slurp|facebookexternalhit|gptbot|claudebot|bytespider|ccbot/i],
  ['headless', /headless|phantomjs|puppeteer|playwright|selenium/i],
  ['python', /python|aiohttp|scrapy/i],
  ['go', /go-http-client|fasthttp|go-resty/i],
  ['cli', /^(curl|wget|libcurl)/i],
  ['library', /java\/|okhttp|axios|node-fetch|undici|libwww-perl|guzzle|ruby|php\/|apache-httpclient|reqwest/i],
  ['browser', /^mozilla\/5\.0 .*(chrome|firefox|safari|edg|opr)\//i],
];

export function categoriseUserAgent(ua) {
  if (!ua) return 'empty';
  const hit = UA_RULES.find(([, re]) => re.test(ua));
  return hit ? hit[0] : 'other';
}
