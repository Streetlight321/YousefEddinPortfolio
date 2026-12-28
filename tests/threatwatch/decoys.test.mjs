import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { RULES } from '../../functions/_lib/rules.js';
import { decoyResponse, decoyValues, inertResponse, isDecoy } from '../../functions/_lib/decoys.js';

const kinds = [...new Set(RULES.map((r) => r.respond))].filter(isDecoy);

test('every decoy value breaks its issuer\'s format', () => {
  const v = decoyValues();
  assert.ok(!v.openai.includes('T3Blbk'));
  assert.ok(!v.anthropic.endsWith('AA') && v.anthropic.length < 90);
  assert.match(v.awsId, /[0189]/);
  assert.notEqual(v.awsSecret.length, 40);
  assert.match(v.stripeSecret.slice(8), /_/);
  assert.ok(v.github.endsWith('zzzzzz'));
  assert.notEqual(v.firebaseKey.length, 39);
  assert.match(v.firebaseProject, /^\d/);
  assert.equal(new URL(v.supabaseUrl).hostname.split('.')[0].length, 16);
  for (const token of [v.supabaseAnon, v.supabaseService]) {
    const [, payload, signature] = token.split('.');
    assert.ok(JSON.parse(atob(payload)).exp < Date.now() / 1000);
    assert.notEqual(signature.length, 43);
  }
});

test('decoys are small, stable, uncacheable and not indexable', async () => {
  assert.ok(kinds.length >= 5);
  for (const kind of kinds) {
    const res = decoyResponse(kind);
    const body = await res.text();
    assert.ok(body.length > 200 && body.length < 4096, kind);
    assert.equal(body, await decoyResponse(kind).text());
    assert.match(res.headers.get('Cache-Control'), /no-store/);
    assert.match(res.headers.get('X-Robots-Tag'), /noindex/);
    assert.doesNotMatch(body, /yousef/i);
    if (res.headers.get('Content-Type').includes('json')) JSON.parse(body);
  }
  assert.equal(await decoyResponse('env', 'HEAD').text(), '');
  assert.equal(inertResponse().status, 404);
});

test('no local secret appears in a decoy', async () => {
  const secrets = ['.dev.vars', 'Center360_Demos/.env']
    .map((f) => new URL(`../../${f}`, import.meta.url)).filter(existsSync)
    .flatMap((f) => readFileSync(f, 'utf8').split('\n'))
    .map((line) => line.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, ''))
    .filter((value) => value.length >= 12);
  for (const kind of kinds) {
    const body = await decoyResponse(kind).text();
    // Compare only; never print the value.
    assert.ok(!secrets.some((s) => body.includes(s)), `a local secret appeared in ${kind}`);
  }
});
