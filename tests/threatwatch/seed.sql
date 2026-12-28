-- Development only. Every row has is_test = true, which keeps it out of all
-- public numbers unless THREATWATCH_INCLUDE_TEST=true is set (local use only).
-- Remove with: delete from threatwatch.events where is_test;
insert into threatwatch.events
  (occurred_at, path, endpoint, method, user_agent, ua_category, country, region, source_id, rule_id, category, objective, status, interaction, is_test)
select now() - (power(random(), 1.3) * 40) * interval '1 day', '/test' || k.endpoint, k.endpoint,
       (array['GET','GET','GET','GET','GET','GET','HEAD','POST'])[1 + floor(random() * 8)], 'seed',
       (array['browser','browser','python','go','cli','empty','scanner','library','other'])[1 + floor(random() * 9)],
       (array['US','US','US','NL','DE','SG','FR','RU','CN','IN','BR','HK','GB','T1',null])[1 + floor(random() * 15)], 'Test region',
       lpad(to_hex((power(random(), 3) * 220)::int), 16, '0'), k.rule, k.category, k.objective, k.status, k.interaction, true
  from generate_series(1, 2400) g
  cross join lateral (
    select * from (values
      ('/.env', 'env-file', 'environment_file', 'credential_access', 200, 'decoy_served', 26),
      ('/<dir>/.env', 'env-file', 'environment_file', 'credential_access', 200, 'decoy_served', 22),
      ('/.env.production', 'env-file', 'environment_file', 'credential_access', 200, 'decoy_served', 6),
      ('/secrets.json', 'cloud-credentials', 'credential_harvesting', 'credential_access', 200, 'decoy_served', 5),
      ('/config.json', 'app-config-json', 'configuration_file', 'credential_access', 200, 'decoy_served', 6),
      ('/wp-content/plugins/…', 'wordpress', 'wordpress', 'software_exploitation', 404, 'inert_response', 12),
      ('/<name>.php', 'php-probe', 'php', 'software_exploitation', 404, 'inert_response', 24),
      ('/.git/config', 'sensitive-file', 'sensitive_file', 'information_gathering', 404, 'inert_response', 4),
      ('/@vite/client', 'infrastructure', 'infrastructure', 'information_gathering', 404, 'inert_response', 5),
      ('/admin', 'admin-endpoint', 'admin_endpoint', 'access_attempt', 404, 'inert_response', 5)
    ) v(endpoint, rule, category, objective, status, interaction, weight)
    order by -ln(1 - random()) / (weight + g * 0) limit 1) k;
