# ThreatWatch

A passive honeypot built into this portfolio, and a public dashboard of what it records.

- Dashboard: `/threatwatch/`
- Case study: `/threatwatch/how-it-works`
- Admin: `/threatwatch/admin/`

Contents: [Architecture](#architecture) · [Files](#files) · [Setup](#setup-and-deployment) · [Endpoints and classification](#endpoints-and-classification) · [Decoys](#decoys) · [Database](#database) · [Dashboard and API](#dashboard-and-api) · [Admin](#admin) · [Privacy and security](#privacy-and-security) · [Testing](#testing) · [Costs](#operating-costs) · [Limitations](#known-limitations) · [Turning it off](#disable-or-remove) · [Ideas](#future-improvements)

## Architecture

```
Request
  └─ Cloudflare Pages: _routes.json
       ├─ real page or asset ───────────────► static file (the honeypot never runs)
       └─ anything else ─► functions/_middleware.js
                             ├─ no rule matches ─► normal site behaviour
                             └─ rule matches ─► decoy or 404, sent straight away
                                                  └─ afterwards: hash address, sanitise
                                                       └─ tw_ingest() ─► Supabase Postgres
                                                                              │
Browser ◄─ dashboard (static) ◄─ /api/threatwatch/summary (60 s cache) ◄─ tw_public_summary()
Browser ◄─ admin page (static) ◄─ /api/threatwatch/admin/* ◄─ tw_admin_*() under Row Level Security
```

| Layer | Technology |
|---|---|
| Hosting and edge code | Cloudflare Pages and Pages Functions |
| Database and admin sign-in | Supabase (Postgres, Auth) |
| Front end | Static HTML, CSS and JavaScript modules. No build step, no libraries |
| Map | Natural Earth outlines (public domain), Equal Earth projection |

Main decisions:

- **Real pages skip the honeypot.** They are listed in `_routes.json`, so they stay static, free and fast.
- **The browser never talks to Supabase.** It only sees the summary API, so no Supabase key is sent to it.
- **Polling, not Supabase Realtime.** Realtime would need a public key and a readable table. The dashboard refreshes every minute.
- **No scheduler.** The first event of each UTC day also deletes expired rows.

## Files

| Path | Purpose |
|---|---|
| `_routes.json` | Which paths may run Functions |
| `_headers` | Content Security Policy for `/threatwatch/*` |
| `functions/_middleware.js` | The honeypot |
| `functions/_lib/rules.js` | Detection rules, categories, public labels |
| `functions/_lib/decoys.js` | Fake files and response headers |
| `functions/_lib/ingest.js` | Hashing, sanitising, logging, runtime switches |
| `functions/_lib/supabase.js`, `http.js` | Small helpers |
| `functions/api/threatwatch/summary.js` | Public statistics |
| `functions/api/threatwatch/admin/[action].js` | Admin API |
| `supabase/migrations/20261228000000_threatwatch.sql` | Schema, policies, functions |
| `threatwatch/` | Dashboard, case study, admin page |
| `tools/threatwatch/` | Scripts that build the map and the baseline |
| `tests/threatwatch/` | Unit tests, smoke test, development seed data |

## Setup and deployment

Until step 2 is done the honeypot steps aside: the site behaves as before, and the dashboard says it is not connected.

### 1. Supabase

1. Create a project. A separate one is best, so the key stored in Cloudflare cannot reach other data. The free plan allows two active projects. Leave the Data API on.
2. Run `supabase/migrations/20261228000000_threatwatch.sql` in the SQL editor.
3. Under Authentication, turn off new sign-ups and add one user for yourself with a strong, unique password.
4. Make that user an admin:

   ```sql
   insert into threatwatch.admins (user_id)
   select id from auth.users where email = 'you@example.com';
   ```

### 2. Cloudflare Pages

Under Settings, Variables and secrets, add these to both Preview and Production. Store the secret key and hash key as secrets.

| Variable | Value |
|---|---|
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | `sb_secret_<...>` (server only) |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_<...>` (used for admin sign-in) |
| `THREATWATCH_HASH_KEY` | Output of `openssl rand -hex 32` |
| `THREATWATCH_ENABLED` | Optional. `false` turns the honeypot off |

The older `service_role` and `anon` keys also work, but Supabase is retiring them in early 2027.

Under Settings, Runtime, check that Functions **fail open**. If the free daily quota ever runs out, pages keep working.

New variables apply from the next deployment.

### 3. Deploy

1. Push a branch. Cloudflare builds a preview.
2. Run `node tests/threatwatch/smoke.mjs https://<branch>.<project>.pages.dev`.
3. Merge to `main`.
4. Clear your own test events so that the public numbers start clean:

   ```sql
   delete from threatwatch.events;
   delete from threatwatch.daily_counters;
   update threatwatch.settings set monitoring_since = now();
   ```

### Local development

This needs Node. Put the variables above in `.dev.vars` (git ignores it), then run `npx wrangler pages dev .`

To see full charts, load `tests/threatwatch/seed.sql` into a **development** database and add `THREATWATCH_INCLUDE_TEST=true`. Seed rows are marked `is_test`, and the page shows a banner while they are included. Never set that variable in Cloudflare.

### Adding pages to the site

A new page works without any change here. Listing it in `_routes.json` keeps it free of Function calls. The unit tests fail if a rule would hide a real file.

## Endpoints and classification

Rules are tried in order and the first match wins. Paths are decoded once, lower-cased, and have repeated slashes collapsed before matching.

| Rule | Matches | Category | Inferred aim | Response |
|---|---|---|---|---|
| `env-file` | `/.env`, `/.env.*`, `/<dir>/.env`, `/<random>.env` | Environment File Discovery | Credentials | Decoy |
| `cloud-credentials` | `secrets.json`, `credentials.json`, service-account keys | Credential Harvesting | Credentials | Decoy |
| `key-material` | `.aws/`, `.ssh/`, `.netrc`, `id_rsa`, `*.pem` | Credential Harvesting | Credentials | 404 |
| `firebase-config` | `firebase-config.json`, `google-services.json` | Configuration File Discovery | Credentials | Decoy |
| `app-config-json` | `config.json`, `runtime-config.json`, `settings.json` | Configuration File Discovery | Credentials | Decoy |
| `compose-file` | `docker-compose*.yml`, `compose.yaml` | Configuration File Discovery | Credentials | Decoy |
| `wordpress` | `/wp-*`, `xmlrpc.php`, `xmlrpcs.php` | WordPress Vulnerability Scanning | Vulnerable software | 404 |
| `config-file` | `config.php`, `web.config`, `*.ini`, `database.yml` | Configuration File Discovery | Credentials | 404 |
| `sensitive-file` | `.git/`, `laravel.log`, `*.sql`, `*.bak`, archives | Sensitive File Discovery | Information | 404 |
| `infrastructure` | `/@vite/`, `/actuator`, `phpinfo.php`, `healthcheck.php` | Infrastructure Reconnaissance | Information | 404 |
| `admin-endpoint` | `/admin`, `/login`, `/phpmyadmin` | Administrative Endpoint Discovery | Login page | 404 |
| `encoded-payload` | Template, traversal or script text in a path | Automated Scanning | Vulnerable software | 404 |
| `php-probe` | Any other `*.php` | PHP Vulnerability Scanning | Vulnerable software | 404 |
| `random-canary` | `/__r<digits>` | Automated Scanning | Information | 404 |
| `other-stack` | `*.aspx`, `*.jsp`, `*.cgi` | Automated Scanning | Vulnerable software | 404 |
| `scanner-agent` | Unknown path from a user agent that names a scanner | Automated Scanning | Information | 404 |
| `hidden-path` | Any other dot-path, except `/.well-known/` | Unclassified Suspicious Activity | Unknown | 404 |
| `unexpected-method` | Any method except GET, HEAD and OPTIONS | Unclassified Suspicious Activity | Unknown | 404 |

**Category** describes what was requested. **Inferred aim** is a guess, stored separately and labelled as one on the dashboard. Neither says that anything was breached.

**Public labels.** Visitors choose the paths they request, so a raw path could put any text on the public page. Each rule turns the path into a listed name or a pattern such as `/<dir>/.env`. The raw path is only visible to admins.

To change a rule, edit `rules.js`, copy any new title to `threatwatch/js/labels.js`, and run the tests. To switch one off, use the admin page.

## Decoys

Decoys cover OpenAI, Anthropic, AWS, database, Supabase, Stripe, GitHub, JWT, SMTP, Redis and Firebase values. They are under 4 KB and sent with `no-store`, `noindex`, `nosniff` and a sandboxing CSP. Only GET and HEAD requests receive one.

- The code that builds them is never given the environment, so real secrets have no path into a response.
- Values are built at runtime from a fixed seed. No credential-shaped text is committed, so secret scanners have nothing to flag.
- Every issued-key value breaks its issuer's format. Examples: AWS key IDs contain digits that AWS does not use, GitHub tokens have an impossible checksum, and Supabase tokens expired in 2020.
- Hostnames use `.internal`, which is reserved for private networks.

## Database

The tables live in the private `threatwatch` schema, which the Data API does not expose.

| Table | Contents |
|---|---|
| `events` | One sanitised row per recorded request |
| `daily_counters` | Recorded and over-limit totals for each UTC day. Kept after events expire |
| `ingest_errors` | Events lost to failed writes, reported by the next successful write |
| `settings` | One row: enabled, disabled rules, retention, limits, public delay |
| `admins` | User IDs allowed into the admin page |

`events` columns: `id`, `event_id`, `occurred_at`, `path`, `endpoint` (public label), `method`, `user_agent`, `ua_category`, `country`, `region`, `source_id` (hash), `rule_id`, `category`, `objective`, `status`, `interaction`, `is_test`. Check constraints limit every text field. Indexes cover time, and time combined with source, category, country and endpoint.

The only entry points are functions in `public`:

| Function | Role allowed |
|---|---|
| `tw_ingest`, `tw_config`, `tw_public_summary` | `service_role` (the server's secret key) |
| `tw_admin_check`, `tw_admin_overview`, `tw_admin_events`, `tw_admin_update_settings`, `tw_admin_prune` | `authenticated`, and then only rows the policies allow |
| None | `anon` |

**Row Level Security** is on for every table. Policies let `authenticated` users read events, counters, errors and settings, update settings, and delete events and errors, but only if `threatwatch.is_admin()` finds them in `admins`. Column grants limit settings changes to three fields. Nobody can insert or edit events except through `tw_ingest`.

**Limits and retention** (in `threatwatch.settings`):

| Setting | Default |
|---|---|
| `retention_days` | 180 (7 to 730) |
| `daily_event_cap` | 3,000 |
| `source_minute_cap` | 60 |
| `public_delay_minutes` | 5 |

Requests over a cap are counted in `daily_counters.suppressed`, and the dashboard says so. The admin page changes retention. Change the others with SQL.

**Migrations.** Add later changes as new files in `supabase/migrations/`. Do not edit the first one after it has run.

## Dashboard and API

`GET /api/threatwatch/summary` accepts `range` (`24h`, `7d`, `30d`, `all`, `custom` with `from` and `to`), `category`, `endpoint` and `country`. Each is validated. Results are cached for a minute, and the last good copy is served for up to a day if the database fails.

- The filters apply to every number and chart. "Past 24 hours", "7 days" and "30 days" ignore the date range but follow the other filters.
- Times are bucketed in UTC. Averages start from when monitoring began, so earlier days are not counted as zero.
- "All time" means everything within the retention period.
- "Honeypot interactions" are requests that received a decoy.
- "Unique sources" are distinct hashes, not people.
- Tor is listed beside countries but not counted as one.

**Baseline.** `threatwatch/data/baseline.json` summarises two Cloudflare "top paths" exports from December 2026. They hold request counts for each day's busiest paths, not individual events, so they are shown in their own section and never enter the database. To rebuild it: `node tools/threatwatch/build-baseline.mjs top-paths_*.csv`

## Admin

Sign-in uses Supabase Auth. The session token is kept in an HttpOnly, Secure, SameSite=Strict cookie that lasts an hour, and every query runs as that user, so Postgres decides what is allowed.

You can search and filter events, export up to 10,000 rows as CSV, check storage and errors, switch rules on and off, set retention, delete expired events, and pause the honeypot.

## Privacy and security

| Risk | Protection |
|---|---|
| Storing personal data | Addresses are hashed with HMAC-SHA-256 and dropped. IPv6 is cut to its /64 first. Query strings, bodies, cookies and other headers are never read |
| Reversing a hash | Needs `THREATWATCH_HASH_KEY`. Anyone who has it could test addresses, so treat it as a password. Changing it unlinks past and future visits |
| SQL injection | Every value is a function parameter. No SQL is built from strings |
| Cross-site scripting | Pages write text with `textContent` only, and a strict CSP allows no inline script |
| Log and CSV injection | Only printable ASCII is stored. CSV cells that look like formulas are defused |
| Path traversal | Requests never touch a file system. Paths are only compared with patterns |
| Database flooding | Limits per source and per day, plus an in-memory limit before the database |
| Cross-site admin actions | SameSite cookie, Origin check, JSON only |
| Honeypot failure | Logging runs after the response. Real pages never pass through it |

The honeypot never contacts a visitor, runs submitted code, or imitates a login form. Country and region come from Cloudflare.

## Testing

```sh
node --test tests/threatwatch/*.test.mjs                    # rules, decoys, sanitising, labels
node tests/threatwatch/smoke.mjs http://127.0.0.1:8788      # a running site
```

The smoke test records real events, so only run it against your own site.

## Operating costs

Expected cost: nothing. Free limits as of December 2026:

| Resource | Free limit | Use here |
|---|---|---|
| Pages Functions | 100,000 requests a day, shared with Workers | The two exports show 422 and 860 requests a day to the whole site. Each open dashboard adds one a minute |
| Static files | Unlimited | All pages |
| Supabase database | 500 MB | About 580 bytes per event including indexes. 500 events a day for 180 days is about 50 MB. Hitting the daily cap every day for 180 days would be about 300 MB |

Supabase pauses free projects that see no activity for a while. Scanner traffic should prevent that.

Query time, measured on a laptop with 540,000 events (the daily cap reached every day for 180 days): under 0.6 s for ranges up to 30 days, and 2.6 s for "All time". Expect the free Supabase tier to be slower. Each result is then cached for a minute.

## Known limitations

- It only sees requests that reach the site. Cloudflare may block some first.
- Paths listed in `_routes.json` are not inspected, so `/blog/posts/.env` or a POST to `/` goes unrecorded.
- Pausing from the admin page takes up to a minute to reach every server.
- In-memory limits apply to each Cloudflare server separately. The database limits are the real ceiling.
- Counts of lost and over-limit events wait in memory until the next successful write, so a long outage may be undercounted.
- Every scanner gets the same decoys, and this repository is public, so a careful operator could recognise them.
- Nothing reports whether a decoy value is ever tried.
- A person could type `/admin` or `/login`. Those events do not prove automation.
- User agents are easy to fake.
- Unknown paths that match no rule still return the homepage with a 200, as they did before. Adding a `404.html` would change that.

## Disable or remove

**Pause:** untick "Honeypot enabled" on the admin page, or run `update threatwatch.settings set enabled = false;`

**Turn off without the database:** set `THREATWATCH_ENABLED=false` in Cloudflare and redeploy.

**Remove:**

1. Delete `functions/`, `_routes.json`, `_headers`, `threatwatch/`, `supabase/`, `tests/threatwatch/`, `tools/threatwatch/` and this file.
2. Delete the ThreatWatch card in `projects.html` and `.card__preview` in `styles.css`.
3. Remove the variables from Cloudflare.
4. Delete the Supabase project. If it is shared, run:

   ```sql
   drop schema threatwatch cascade;
   drop function public.tw_config, public.tw_ingest, public.tw_public_summary, public.tw_admin_check,
     public.tw_admin_overview, public.tw_admin_events, public.tw_admin_update_settings, public.tw_admin_prune;
   ```

## Future improvements

- Vary decoys per source, to see whether a scanner returns for the same file.
- Add a daily rollup table so that trends outlive retention.
- Send a weekly summary when a new category or endpoint appears.
- Group sources by network operator, using Cloudflare's ASN data.
