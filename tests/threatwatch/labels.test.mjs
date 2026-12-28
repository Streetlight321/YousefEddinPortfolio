import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATEGORIES as ruleCategories, RULES } from '../../functions/_lib/rules.js';
import { AGENTS, CATEGORIES, OBJECTIVES, RULE_TITLES } from '../../threatwatch/js/labels.js';

test('the dashboard has display text for everything the engine can emit', () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(CATEGORIES).map(([k, v]) => [k, v.name]).sort()),
    Object.fromEntries(Object.entries(ruleCategories).sort()),
  );
  assert.deepEqual(Object.fromEntries(RULES.map((r) => [r.id, r.title])), RULE_TITLES);
  for (const rule of RULES) assert.ok(OBJECTIVES[rule.objective], rule.id);
  for (const key of ['scanner', 'crawler', 'headless', 'python', 'go', 'cli', 'library', 'browser', 'empty', 'other']) assert.ok(AGENTS[key]);
});

test('the case study states the right number of rules', () => {
  const page = readFileSync(new URL('../../threatwatch/how-it-works.html', import.meta.url), 'utf8');
  assert.ok(page.includes(`>${RULES.length} path rules<`));
});
