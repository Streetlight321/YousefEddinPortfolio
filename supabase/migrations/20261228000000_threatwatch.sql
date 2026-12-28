-- ThreatWatch schema.
-- Safe to run once in the Supabase SQL editor or with `supabase db push`.
--
-- Layout
--   threatwatch.*   private tables. The schema is not exposed by the Data API.
--   public.tw_*     the only entry points. Each is granted to exactly one role:
--                     service_role   tw_ingest, tw_config, tw_public_summary
--                     authenticated  tw_admin_*  (and only rows RLS allows)
--                     anon           nothing

begin;

create schema if not exists threatwatch;
revoke all on schema threatwatch from public;

-- ---------------------------------------------------------------- tables

create table threatwatch.events (
  id           bigint generated always as identity primary key,
  event_id     uuid        not null default gen_random_uuid(),
  occurred_at  timestamptz not null default now(),
  path         text        not null check (length(path) <= 200),
  endpoint     text        not null check (length(endpoint) <= 80),
  method       text        not null check (method in ('GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS','OTHER')),
  user_agent   text        not null default '' check (length(user_agent) <= 160),
  ua_category  text        not null check (ua_category in ('scanner','crawler','headless','python','go','cli','library','browser','empty','other')),
  country      text        check (country ~ '^[A-Z][A-Z0-9]$'),
  region       text        check (length(region) <= 80),
  source_id    text        not null check (source_id ~ '^[0-9a-f]{16}$'),
  rule_id      text        not null check (length(rule_id) <= 40),
  category     text        not null check (category in (
                 'credential_harvesting','environment_file','configuration_file','wordpress','php',
                 'infrastructure','admin_endpoint','sensitive_file','automated_scanning','unclassified')),
  objective    text        not null check (objective in (
                 'credential_access','software_exploitation','information_gathering','access_attempt','unknown')),
  status       smallint    not null check (status between 100 and 599),
  interaction  text        not null check (interaction in ('decoy_served','inert_response')),
  is_test      boolean     not null default false
);
comment on column threatwatch.events.path is 'Sanitised request path. Attacker-controlled: never publish. Use endpoint instead.';
comment on column threatwatch.events.source_id is 'Truncated HMAC of the source address. The address itself is never stored.';
comment on column threatwatch.events.is_test is 'Development seed rows. Excluded from every public number.';

create index events_time_idx     on threatwatch.events (occurred_at desc);
create index events_source_idx   on threatwatch.events (source_id, occurred_at desc);
create index events_category_idx on threatwatch.events (category, occurred_at desc);
create index events_country_idx  on threatwatch.events (country, occurred_at desc);
create index events_endpoint_idx on threatwatch.events (endpoint, occurred_at desc);

-- One row per UTC day. Outlives retention, and counts what the caps rejected.
create table threatwatch.daily_counters (
  day        date primary key,
  recorded   integer not null default 0,
  suppressed integer not null default 0
);

create table threatwatch.ingest_errors (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  failures    integer     not null,
  reason      text        not null check (length(reason) <= 80)
);

create table threatwatch.settings (
  singleton            boolean primary key default true check (singleton),
  enabled              boolean     not null default true,
  disabled_rules       text[]      not null default '{}',
  retention_days       integer     not null default 180  check (retention_days between 7 and 730),
  daily_event_cap      integer     not null default 3000 check (daily_event_cap between 100 and 50000),
  source_minute_cap    integer     not null default 60   check (source_minute_cap between 1 and 1000),
  public_delay_minutes integer     not null default 5    check (public_delay_minutes between 0 and 1440),
  monitoring_since     timestamptz not null default now()
);
insert into threatwatch.settings default values;

create table threatwatch.admins (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- access

alter table threatwatch.events         enable row level security;
alter table threatwatch.daily_counters enable row level security;
alter table threatwatch.ingest_errors  enable row level security;
alter table threatwatch.settings       enable row level security;
alter table threatwatch.admins         enable row level security;

-- Definer rights so the check can read the admin list, which has no policy.
create function threatwatch.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from threatwatch.admins where user_id = auth.uid()) $$;
revoke all on function threatwatch.is_admin() from public;

create policy admin_read   on threatwatch.events         for select to authenticated using ((select threatwatch.is_admin()));
create policy admin_delete on threatwatch.events         for delete to authenticated using ((select threatwatch.is_admin()));
create policy admin_read   on threatwatch.daily_counters for select to authenticated using ((select threatwatch.is_admin()));
create policy admin_read   on threatwatch.ingest_errors  for select to authenticated using ((select threatwatch.is_admin()));
create policy admin_delete on threatwatch.ingest_errors  for delete to authenticated using ((select threatwatch.is_admin()));
create policy admin_read   on threatwatch.settings       for select to authenticated using ((select threatwatch.is_admin()));
create policy admin_update on threatwatch.settings       for update to authenticated
  using ((select threatwatch.is_admin())) with check ((select threatwatch.is_admin()));

grant usage on schema threatwatch to service_role, authenticated;
grant execute on function threatwatch.is_admin() to authenticated;
grant select, insert, update, delete
  on threatwatch.events, threatwatch.daily_counters, threatwatch.ingest_errors to service_role;
grant select on threatwatch.settings to service_role;
grant select on threatwatch.events, threatwatch.daily_counters, threatwatch.ingest_errors, threatwatch.settings to authenticated;
grant delete on threatwatch.events, threatwatch.ingest_errors to authenticated;
grant update (enabled, disabled_rules, retention_days) on threatwatch.settings to authenticated;

-- ---------------------------------------------------------------- retention

create function threatwatch.prune() returns integer
language plpgsql set search_path = ''
as $$
declare
  removed integer;
begin
  delete from threatwatch.events
   where occurred_at < now() - make_interval(days => (select retention_days from threatwatch.settings));
  get diagnostics removed = row_count;
  delete from threatwatch.ingest_errors where occurred_at < now() - interval '30 days';
  return removed;
end $$;
revoke all on function threatwatch.prune() from public;
grant execute on function threatwatch.prune() to service_role, authenticated;

-- ---------------------------------------------------------------- write path

create function public.tw_config() returns jsonb
language sql stable set search_path = ''
as $$ select jsonb_build_object('enabled', enabled, 'disabled_rules', disabled_rules) from threatwatch.settings $$;

-- Returns 'recorded', 'suppressed' or 'disabled'.
create function public.tw_ingest(p_event jsonb, p_carry jsonb default '{}') returns text
language plpgsql set search_path = ''
as $$
declare
  cfg     threatwatch.settings;
  today   date := (now() at time zone 'utc')::date;
  used    integer;
  recent  integer;
  carried integer := least(greatest(coalesce((p_carry->>'suppressed')::integer, 0), 0), 100000);
  failed  integer := least(greatest(coalesce((p_carry->>'failures')::integer, 0), 0), 100000);
begin
  select * into cfg from threatwatch.settings;
  if not cfg.enabled then
    return 'disabled';
  end if;

  -- First event of the day also runs retention, so no scheduler is needed.
  insert into threatwatch.daily_counters (day) values (today) on conflict do nothing;
  if found then
    perform threatwatch.prune();
  end if;

  if failed > 0 then
    insert into threatwatch.ingest_errors (failures, reason)
    values (failed, left(coalesce(p_carry->>'reason', 'unknown'), 80));
  end if;

  -- Locks today's row, which serialises writers and makes the daily cap exact.
  update threatwatch.daily_counters set suppressed = suppressed + carried
   where day = today returning recorded into used;

  select count(*) into recent from threatwatch.events
   where source_id = p_event->>'source_id' and occurred_at > now() - interval '1 minute';

  if used >= cfg.daily_event_cap or recent >= cfg.source_minute_cap then
    update threatwatch.daily_counters set suppressed = suppressed + 1 where day = today;
    return 'suppressed';
  end if;

  insert into threatwatch.events
    (path, endpoint, method, user_agent, ua_category, country, region, source_id,
     rule_id, category, objective, status, interaction)
  values
    (p_event->>'path', p_event->>'endpoint', p_event->>'method', coalesce(p_event->>'user_agent', ''),
     p_event->>'ua_category', p_event->>'country', p_event->>'region', p_event->>'source_id',
     p_event->>'rule_id', p_event->>'category', p_event->>'objective',
     (p_event->>'status')::smallint, p_event->>'interaction');

  update threatwatch.daily_counters set recorded = recorded + 1 where day = today;
  return 'recorded';
end $$;

-- ---------------------------------------------------------------- public aggregates

-- Everything the public dashboard shows, in one call. Returns counts and safe
-- labels only: no path, user agent, region, source identifier or event ID.
create function public.tw_public_summary(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_category text default null,
  p_endpoint text default null,
  p_country text default null,
  p_include_test boolean default false
) returns jsonb
-- UTC is pinned because day buckets are stepped in the session time zone.
language plpgsql stable set search_path = '' set timezone = 'UTC'
as $$
declare
  cfg     threatwatch.settings;
  cutoff  timestamptz;   -- newest event the public may see
  oldest  timestamptz;   -- retention boundary
  first_t timestamptz;
  t0      timestamptz;
  t1      timestamptz;
  step    interval;
  result  jsonb;
begin
  select * into cfg from threatwatch.settings;
  cutoff := date_trunc('minute', now() - make_interval(mins => cfg.public_delay_minutes));
  oldest := now() - make_interval(days => cfg.retention_days);

  select min(occurred_at) into first_t from threatwatch.events
   where occurred_at >= oldest and occurred_at < cutoff and (p_include_test or not is_test);

  t1 := least(coalesce(p_to, cutoff), cutoff);
  t0 := greatest(coalesce(p_from, first_t, cfg.monitoring_since), oldest);
  -- Time before monitoring began is unknown, not zero.
  t0 := greatest(t0, least(coalesce(first_t, cfg.monitoring_since), cfg.monitoring_since));
  t0 := least(t0, t1);
  step := case when t1 - t0 <= interval '49 hours' then interval '1 hour' else interval '1 day' end;

  with dims as materialized (
    select e.id, e.occurred_at, e.endpoint, e.method, e.ua_category, e.country, e.source_id,
           e.rule_id, e.category, e.objective, e.interaction
      from threatwatch.events e
     -- Far enough back for both the chosen range and the 30-day total.
     where e.occurred_at >= greatest(oldest, least(t0, now() - interval '30 days')) and e.occurred_at < cutoff
       and (p_include_test or not e.is_test)
       and (p_category is null or e.category = p_category)
       and (p_endpoint is null or e.endpoint = p_endpoint)
       and (p_country  is null or e.country  = p_country)
  ),
  r as materialized (select * from dims where occurred_at >= t0 and occurred_at < t1),
  per_source as (select count(*) n from r group by source_id),
  buckets as (
    select b, b + step as b_end
      from generate_series(date_trunc(case when step = interval '1 hour' then 'hour' else 'day' end, t0, 'UTC'), t1, step) b
     where b < t1
  ),
  counts as (
    select date_trunc(case when step = interval '1 hour' then 'hour' else 'day' end, occurred_at, 'UTC') b,
           count(*) total,
           count(*) filter (where category = 'environment_file') env,
           count(*) filter (where objective = 'credential_access') cred
      from r group by 1
  )
  select jsonb_build_object(
    'generated_at', now(),
    'monitoring_since', cfg.monitoring_since,
    'enabled', cfg.enabled,
    'delay_minutes', cfg.public_delay_minutes,
    'retention_days', cfg.retention_days,
    'ever_recorded', first_t is not null,
    'test_data', p_include_test and exists (select 1 from threatwatch.events where is_test),
    'range', jsonb_build_object('from', t0, 'to', t1, 'bucket', case when step = interval '1 hour' then 'hour' else 'day' end),
    'suppressed', (select coalesce(sum(suppressed), 0) from threatwatch.daily_counters
                    where day >= (t0 at time zone 'utc')::date and day <= (t1 at time zone 'utc')::date),
    'kpis', jsonb_build_object(
      'total',      (select count(*) from r),
      'decoys',     (select count(*) from r where interaction = 'decoy_served'),
      'sources',    (select count(distinct source_id) from r),
      'countries',  (select count(distinct country) from r where country <> 'T1'), -- T1 is Tor
      'daily_avg',  (select round(count(*) / greatest(extract(epoch from t1 - t0) / 86400.0, 1), 1) from r),
      'last_24h',   (select count(*) from dims where occurred_at >= now() - interval '24 hours'),
      'last_7d',    (select count(*) from dims where occurred_at >= now() - interval '7 days'),
      'last_30d',   (select count(*) from dims where occurred_at >= now() - interval '30 days')),
    'timeline', (select coalesce(jsonb_agg(jsonb_build_object('t', buckets.b, 'total', coalesce(total, 0),
                   'env', coalesce(env, 0), 'cred', coalesce(cred, 0)) order by buckets.b), '[]')
                   from buckets left join counts on counts.b = buckets.b),
    'heatmap', (select coalesce(jsonb_agg(jsonb_build_array(d, h, n)), '[]') from (
                  select extract(isodow from occurred_at at time zone 'utc')::int d,
                         extract(hour from occurred_at at time zone 'utc')::int h, count(*) n
                    from r group by 1, 2) x),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('key', category, 'n', n) order by n desc, category), '[]')
                     from (select category, count(*) n from r group by 1) x),
    'endpoints',  (select coalesce(jsonb_agg(jsonb_build_object('key', endpoint, 'n', n) order by n desc, endpoint), '[]')
                     from (select endpoint, count(*) n from r group by 1 order by 2 desc, 1 limit 12) x),
    'countries',  (select coalesce(jsonb_agg(jsonb_build_object('key', country, 'n', n) order by n desc, country), '[]')
                     from (select country, count(*) n from r where country is not null group by 1) x),
    'country_unknown', (select count(*) from r where country is null),
    'methods',    (select coalesce(jsonb_agg(jsonb_build_object('key', method, 'n', n) order by n desc, method), '[]')
                     from (select method, count(*) n from r group by 1) x),
    'agents',     (select coalesce(jsonb_agg(jsonb_build_object('key', ua_category, 'n', n) order by n desc, ua_category), '[]')
                     from (select ua_category, count(*) n from r group by 1) x),
    'repeat',     (select jsonb_build_array(
                     count(*) filter (where n = 1), count(*) filter (where n between 2 and 5),
                     count(*) filter (where n between 6 and 20), count(*) filter (where n between 21 and 100),
                     count(*) filter (where n > 100)) from per_source),
    'feed', (select coalesce(jsonb_agg(jsonb_build_object('t', t, 'endpoint', endpoint, 'rule', rule_id,
                      'category', category, 'objective', objective, 'country', country, 'method', method,
                      'interaction', interaction) order by occurred_at desc, id desc), '[]')
               from (select id, occurred_at, date_trunc('minute', occurred_at) t, endpoint, rule_id, category, objective,
                            country, method, interaction from r order by occurred_at desc, id desc limit 25) x),
    'options', jsonb_build_object(
      'endpoints', (select coalesce(jsonb_agg(endpoint order by endpoint), '[]') from (
                      select endpoint from threatwatch.events e where occurred_at >= t0 and occurred_at < t1
                         and (p_include_test or not is_test) group by 1 order by count(*) desc limit 100) x),
      'countries', (select coalesce(jsonb_agg(country order by country), '[]') from (
                      select distinct country from threatwatch.events where occurred_at >= t0 and occurred_at < t1
                         and (p_include_test or not is_test) and country is not null) x))
  ) into result;
  return result;
end $$;

-- ---------------------------------------------------------------- admin

create function public.tw_admin_check() returns boolean
language sql stable set search_path = ''
as $$ select threatwatch.is_admin() $$;

create function threatwatch.require_admin() returns void
language plpgsql stable set search_path = ''
as $$
begin
  if not threatwatch.is_admin() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
end $$;
revoke all on function threatwatch.require_admin() from public;
grant execute on function threatwatch.require_admin() to authenticated;

create function public.tw_admin_events(
  p_category text default null, p_country text default null, p_interaction text default null,
  p_search text default null, p_from timestamptz default null, p_to timestamptz default null,
  p_before bigint default null, p_limit integer default 50
) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  needle text := '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform threatwatch.require_admin();
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc), '[]') from (
      select id, occurred_at, path, endpoint, method, user_agent, ua_category, country, region,
             source_id, rule_id, category, objective, status, interaction, is_test
        from threatwatch.events
       where (p_before is null or id < p_before)
         and (p_category is null or category = p_category)
         and (p_country is null or country = p_country)
         and (p_interaction is null or interaction = p_interaction)
         and (p_from is null or occurred_at >= p_from)
         and (p_to is null or occurred_at < p_to)
         and (p_search is null or path ilike needle or user_agent ilike needle or source_id = p_search)
       order by id desc limit least(greatest(p_limit, 1), 1000)) x);
end $$;

create function public.tw_admin_overview() returns jsonb
language plpgsql stable set search_path = ''
as $$
begin
  perform threatwatch.require_admin();
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'singleton' from threatwatch.settings s),
    'usage', jsonb_build_object(
      'events', (select count(*) from threatwatch.events),
      'test_events', (select count(*) from threatwatch.events where is_test),
      'oldest', (select min(occurred_at) from threatwatch.events),
      'events_bytes', pg_total_relation_size('threatwatch.events'),
      'database_bytes', pg_database_size(current_database())),
    'days', (select coalesce(jsonb_agg(to_jsonb(d) order by d.day desc), '[]')
               from (select * from threatwatch.daily_counters order by day desc limit 14) d),
    'errors', (select coalesce(jsonb_agg(to_jsonb(e) order by e.id desc), '[]')
                 from (select * from threatwatch.ingest_errors order by id desc limit 20) e));
end $$;

create function public.tw_admin_update_settings(
  p_enabled boolean default null, p_retention_days integer default null, p_disabled_rules text[] default null
) returns jsonb
language plpgsql set search_path = ''
as $$
begin
  perform threatwatch.require_admin();
  update threatwatch.settings set
    enabled        = coalesce(p_enabled, enabled),
    retention_days = coalesce(p_retention_days, retention_days),
    disabled_rules = coalesce(p_disabled_rules, disabled_rules)
  where singleton;
  return (select to_jsonb(s) - 'singleton' from threatwatch.settings s);
end $$;

create function public.tw_admin_prune() returns integer
language plpgsql set search_path = ''
as $$
begin
  perform threatwatch.require_admin();
  return threatwatch.prune();
end $$;

-- Supabase grants EXECUTE on new public functions to every API role by default,
-- so each role is revoked by name before the intended one is granted.
revoke all on function
  public.tw_config(), public.tw_ingest(jsonb, jsonb),
  public.tw_public_summary(timestamptz, timestamptz, text, text, text, boolean),
  public.tw_admin_check(), public.tw_admin_overview(), public.tw_admin_prune(),
  public.tw_admin_events(text, text, text, text, timestamptz, timestamptz, bigint, integer),
  public.tw_admin_update_settings(boolean, integer, text[])
from public, anon, authenticated, service_role;

grant execute on function
  public.tw_config(), public.tw_ingest(jsonb, jsonb),
  public.tw_public_summary(timestamptz, timestamptz, text, text, text, boolean)
to service_role;

grant execute on function
  public.tw_admin_check(), public.tw_admin_overview(), public.tw_admin_prune(),
  public.tw_admin_events(text, text, text, text, timestamptz, timestamptz, bigint, integer),
  public.tw_admin_update_settings(boolean, integer, text[])
to authenticated;

commit;
