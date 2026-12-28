import test from 'node:test';
import assert from 'node:assert/strict';
import { addressKey, buildEvent, clean, pseudonymise } from '../../functions/_lib/ingest.js';
import { parseQuery } from '../../functions/api/threatwatch/summary.js';
import { csvCell } from '../../functions/api/threatwatch/admin/[action].js';

test('source identifiers are keyed, stable, and group an IPv6 /64', async () => {
  const a = await pseudonymise('203.0.113.7', 'k1');
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.equal(a, await pseudonymise('203.0.113.7', 'k1'));
  assert.notEqual(a, await pseudonymise('203.0.113.7', 'k2'));
  assert.equal(addressKey('2001:db8::1'), addressKey('2001:0db8:0:0:ffff::9'));
  assert.notEqual(addressKey('2001:db8::1'), addressKey('2001:db8:0:1::1'));
});

test('events contain no address, query, cookie or auth data, and no control characters', () => {
  const request = new Request('https://x.test/.env%0a%1b?token=QUERYSECRET', {
    headers: { 'User-Agent': 'curl/8 <script>', Authorization: 'Bearer AUTHSECRET', Cookie: 'c=COOKIESECRET', 'CF-Connecting-IP': '203.0.113.7' },
  });
  const event = buildEvent(request, { ruleId: 'env-file' }, { sourceId: 'x', status: 200, interaction: 'decoy_served' });
  assert.doesNotMatch(JSON.stringify(event), /SECRET|203\.0/);
  assert.equal(event.country, null); // no metadata means unknown, never a guess
  assert.equal(clean('a\r\n\u001b[31mb\u202e', 50), 'a[31mb');
  assert.equal(clean('x'.repeat(999), 200).length, 200);
  assert.equal(clean('São Paulo', 80), 'Sao Paulo');
});

test('summary parameters are validated', () => {
  const parse = (q) => parseQuery(new URLSearchParams(q), Date.UTC(2026, 11, 28));
  assert.ok(parse('range=7d').args.p_from);
  assert.equal(parse('range=all').args.p_from, null);
  assert.equal(parse('range=custom&from=2026-12-01&to=2026-12-02').args.p_to, '2026-12-03T00:00:00.000Z');
  for (const bad of ['range=1y', 'range=custom', 'range=custom&from=2026-02-31&to=2026-03-01',
    'range=custom&from=2026-12-02&to=2026-12-01', 'category=x', 'country=usa', "endpoint=/';drop table", 'category=__proto__']) {
    assert.ok(parse(bad).error, bad);
  }
});

test('CSV cells cannot become formulas or break out of quotes', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('a,b'), '"a,b"');
});
