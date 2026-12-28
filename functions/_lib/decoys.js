/* ==========================================================
   Synthetic configuration files.

   Nothing here reads `env`, and no function takes it as an argument, so real
   secrets have no route into a response.

   Values are built at runtime from a fixed seed. No credential-shaped string is
   committed, which keeps secret scanners quiet about this repository.

   Every value also breaks its issuer's own format, so it could not have been
   issued by the real service. The flaw is noted beside each generator and
   checked in tests/threatwatch/decoys.test.mjs.
   ========================================================== */

const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const ALNUM = LOWER.toUpperCase() + LOWER + DIGITS;

/** Small deterministic PRNG (mulberry32). Not for security: these are props. */
function makeRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildValues() {
  const rand = makeRandom(0x7ea7c4);
  const pick = (alphabet, n) => Array.from({ length: n }, () => alphabet[Math.floor(rand() * alphabet.length)]).join('');
  const b64url = (obj) => btoa(JSON.stringify(obj)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  // Project refs are 20 letters. These are 16, so no such project can exist.
  const ref = pick(LOWER, 16);
  const jwt = (role) => [
    b64url({ alg: 'HS256', typ: 'JWT' }),
    b64url({ iss: 'supabase', ref, role, iat: 1577836800, exp: 1577836801 }), // expired in 2020
    pick(ALNUM, 40), // an HS256 signature is 43 characters
  ].join('.');

  return {
    // Real keys carry a fixed marker in the middle. This one has none.
    openai: ['sk', 'proj', pick(ALNUM, 48)].join('-'),
    // Real keys are longer and end in "AA".
    anthropic: ['sk', 'ant', 'api03', pick(ALNUM, 60) + '7x'].join('-'),
    // Key IDs are base32, which has no 0, 1, 8 or 9.
    awsId: 'AK' + 'IA' + '0189' + pick('0189' + LOWER.toUpperCase(), 12),
    // Real secrets are 40 characters.
    awsSecret: pick(ALNUM, 37),
    dbPassword: pick(ALNUM, 20),
    supabaseUrl: `https://${ref}.supabase.co`,
    supabaseAnon: jwt('anon'),
    supabaseService: jwt('service_role'),
    // Stripe bodies are alphanumeric, never underscored.
    stripeSecret: ['sk', 'live', pick(ALNUM, 12), pick(ALNUM, 11)].join('_'),
    stripeWebhook: 'whsec' + '_' + pick(ALNUM, 14) + '_' + pick(ALNUM, 13),
    // Tokens end in a base62 checksum; 'zzzzzz' is larger than any CRC32.
    github: 'gh' + 'p_' + pick(ALNUM, 30) + 'zzzzzz',
    jwtSecret: pick('abcdef' + DIGITS, 64),
    smtpPassword: pick(ALNUM, 18),
    redisPassword: pick(ALNUM, 24),
    // Google keys are 39 characters. This is 35.
    firebaseKey: 'AI' + 'za' + pick(ALNUM, 31),
    // Project IDs must start with a letter.
    firebaseProject: '0-web-prod-' + pick(DIGITS, 5),
    firebaseSender: '0' + pick(DIGITS, 11),
  };
}

let cached;
export const decoyValues = () => (cached ??= buildValues());

// `.internal` is reserved for private use and never resolves publicly.
const DB_HOST = 'db-primary.prod.internal';
const REDIS_HOST = 'cache-01.prod.internal';
const SMTP_HOST = 'smtp.prod.internal';

function firebase(v) {
  return {
    apiKey: v.firebaseKey,
    authDomain: `${v.firebaseProject}.firebaseapp.com`,
    projectId: v.firebaseProject,
    storageBucket: `${v.firebaseProject}.appspot.com`,
    messagingSenderId: v.firebaseSender,
    appId: `1:${v.firebaseSender}:web:0`,
  };
}

const BUILDERS = {
  env: (v) => ['text/plain; charset=utf-8', `APP_NAME=web-platform
APP_ENV=production
APP_DEBUG=false

DB_CONNECTION=pgsql
DB_HOST=${DB_HOST}
DB_PORT=5432
DB_DATABASE=app_production
DB_USERNAME=app_service
DB_PASSWORD=${v.dbPassword}
DATABASE_URL=postgresql://app_service:${v.dbPassword}@${DB_HOST}:5432/app_production

REDIS_HOST=${REDIS_HOST}
REDIS_PORT=6379
REDIS_PASSWORD=${v.redisPassword}

OPENAI_API_KEY=${v.openai}
ANTHROPIC_API_KEY=${v.anthropic}

AWS_ACCESS_KEY_ID=${v.awsId}
AWS_SECRET_ACCESS_KEY=${v.awsSecret}
AWS_DEFAULT_REGION=us-east-1

SUPABASE_URL=${v.supabaseUrl}
SUPABASE_ANON_KEY=${v.supabaseAnon}
SUPABASE_SERVICE_ROLE_KEY=${v.supabaseService}

STRIPE_SECRET_KEY=${v.stripeSecret}
STRIPE_WEBHOOK_SECRET=${v.stripeWebhook}

GITHUB_TOKEN=${v.github}
JWT_SECRET=${v.jwtSecret}

MAIL_MAILER=smtp
MAIL_HOST=${SMTP_HOST}
MAIL_PORT=587
MAIL_USERNAME=mailer
MAIL_PASSWORD=${v.smtpPassword}

FIREBASE_API_KEY=${v.firebaseKey}
FIREBASE_PROJECT_ID=${v.firebaseProject}
FIREBASE_MESSAGING_SENDER_ID=${v.firebaseSender}
`],
  'secrets-json': (v) => json({
    environment: 'production',
    aws: { accessKeyId: v.awsId, secretAccessKey: v.awsSecret, region: 'us-east-1' },
    openai: { apiKey: v.openai },
    anthropic: { apiKey: v.anthropic },
    stripe: { secretKey: v.stripeSecret, webhookSecret: v.stripeWebhook },
    github: { token: v.github },
    database: { host: DB_HOST, port: 5432, user: 'app_service', password: v.dbPassword },
  }),
  'firebase-json': (v) => json(firebase(v)),
  'config-json': (v) => json({
    env: 'production',
    supabase: { url: v.supabaseUrl, anonKey: v.supabaseAnon },
    firebase: firebase(v),
    openai: { apiKey: v.openai },
    redis: { host: REDIS_HOST, port: 6379, password: v.redisPassword },
    jwtSecret: v.jwtSecret,
  }),
  'compose-yaml': (v) => ['text/plain; charset=utf-8', `services:
  web:
    image: registry.prod.internal/web-platform:latest
    environment:
      DATABASE_URL: postgresql://app_service:${v.dbPassword}@${DB_HOST}:5432/app_production
      REDIS_PASSWORD: ${v.redisPassword}
      JWT_SECRET: ${v.jwtSecret}
      STRIPE_SECRET_KEY: ${v.stripeSecret}
  db:
    image: postgres:16
    environment:
      POSTGRES_USER: app_service
      POSTGRES_PASSWORD: ${v.dbPassword}
  redis:
    image: redis:7
    command: redis-server --requirepass ${v.redisPassword}
`],
};

const json = (obj) => ['application/json; charset=utf-8', JSON.stringify(obj, null, 2) + '\n'];

const SAFE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Referrer-Policy': 'no-referrer',
};

export const isDecoy = (respond) => Object.hasOwn(BUILDERS, respond);

export function decoyResponse(respond, method = 'GET') {
  const [type, body] = BUILDERS[respond](decoyValues());
  return new Response(method === 'HEAD' ? null : body, {
    status: 200,
    headers: { 'Content-Type': type, ...SAFE_HEADERS },
  });
}

/** The answer to everything that is logged but gets no decoy. */
export function inertResponse(method = 'GET') {
  return new Response(method === 'HEAD' ? null : 'Not Found\n', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', ...SAFE_HEADERS },
  });
}
