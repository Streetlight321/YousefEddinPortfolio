/* Display text for the keys the API returns.
   tests/threatwatch/labels.test.mjs keeps this in step with the rule engine. */

export const CATEGORIES = {
  environment_file: {
    name: 'Environment File Discovery',
    about: 'Requests for .env files and their backups. Frameworks keep passwords and API keys in them, so scanners try the name in dozens of folders.',
  },
  credential_harvesting: {
    name: 'Credential Harvesting',
    about: 'Requests for files whose only purpose is to hold secrets, such as credentials.json, cloud service accounts and private keys.',
  },
  configuration_file: {
    name: 'Configuration File Discovery',
    about: 'Requests for application settings, such as config.json, config.php and docker-compose.yml. These sometimes contain secrets.',
  },
  wordpress: {
    name: 'WordPress Vulnerability Scanning',
    about: 'Requests for WordPress folders, plugins and login pages. This site has never run WordPress.',
  },
  php: {
    name: 'PHP Vulnerability Scanning',
    about: 'Requests for PHP scripts that do not exist here. Many match names used by web shells left on sites that were already compromised.',
  },
  infrastructure: {
    name: 'Infrastructure Reconnaissance',
    about: 'Requests that would reveal what a server runs, such as phpinfo pages, development servers and status endpoints.',
  },
  admin_endpoint: {
    name: 'Administrative Endpoint Discovery',
    about: 'Requests for login pages and control panels. A curious person could type one of these too.',
  },
  sensitive_file: {
    name: 'Sensitive File Discovery',
    about: 'Requests for version-control folders, logs, database dumps and archives left in a public folder by mistake.',
  },
  automated_scanning: {
    name: 'Automated Scanning',
    about: 'Requests recognised as tooling by their shape: random test paths, code embedded in the URL, or a user agent that names a scanner.',
  },
  unclassified: {
    name: 'Unclassified Suspicious Activity',
    about: 'Unusual requests that fit no other rule, such as unknown hidden files or attempts to send data to a static page.',
  },
};

export const OBJECTIVES = {
  credential_access: 'Likely looking for credentials',
  software_exploitation: 'Likely looking for vulnerable software',
  information_gathering: 'Likely gathering information',
  access_attempt: 'Likely looking for a login page',
  unknown: 'Purpose unclear',
};

export const RULE_TITLES = {
  'env-file': 'Environment file request',
  'cloud-credentials': 'Credential file request',
  'key-material': 'Key material request',
  'firebase-config': 'Firebase configuration request',
  'app-config-json': 'Application configuration request',
  'compose-file': 'Docker Compose file request',
  wordpress: 'WordPress path probe',
  'config-file': 'Configuration file request',
  'sensitive-file': 'Sensitive file request',
  infrastructure: 'Infrastructure probe',
  'admin-endpoint': 'Administrative endpoint probe',
  'encoded-payload': 'Payload embedded in URL',
  'php-probe': 'PHP script probe',
  'random-canary': 'Random-path check',
  'other-stack': 'Server-side script probe',
  'scanner-agent': 'Self-identified scanner',
  'hidden-path': 'Hidden path request',
  'unexpected-method': 'Write request to a static site',
};

export const AGENTS = {
  scanner: 'Named scanning tool',
  crawler: 'Self-described crawler',
  headless: 'Headless browser',
  python: 'Python client',
  go: 'Go client',
  cli: 'curl or wget',
  library: 'Other HTTP library',
  browser: 'Browser-like',
  empty: 'No user agent',
  other: 'Other',
};

export const REPEAT_BANDS = ['1', '2–5', '6–20', '21–100', '100+'];
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
export function countryName(code) {
  if (!code) return 'Unknown';
  if (code === 'T1') return 'Tor network';
  try { return regionNames.of(code) ?? code; } catch { return code; }
}

export const fmt = (n) => Number(n ?? 0).toLocaleString('en-US');
export const pct = (n, total) => (total ? `${Math.round((n / total) * 100)}%` : '0%');
const plural = new Intl.PluralRules('en');
export const count = (n, one, many = `${one}s`) => `${fmt(n)} ${plural.select(n) === 'one' ? one : many}`;
