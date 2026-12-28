/* Fills two passages with measured numbers. The page reads fine without them. */
import { $, h } from './dom.js';
import { CATEGORIES, count, fmt, pct } from './labels.js';

const getJson = (path) => fetch(path).then((r) => (r.ok ? r.json() : Promise.reject(new Error(path))));

getJson('data/baseline.json').then(({ windows }) => {
  const day = windows.reduce((a, b) => ((b.categories.environment_file ?? 0) > (a.categories.environment_file ?? 0) ? b : a));
  $('#how-env').textContent = `${fmt(day.categories.environment_file)} of the ${fmt(day.listed)}`;
}).catch(() => {});

getJson('/api/threatwatch/summary?range=all').then((d) => {
  if (!d.kpis.total || d.test_data) return;
  const top = d.categories[0];
  $('#how-findings').prepend(h('p', { text:
    `So far the honeypot has recorded ${count(d.kpis.total, 'suspicious request')} from ${count(d.kpis.sources, 'source')}. `
    + `The most common category is ${CATEGORIES[top.key].name}, at ${pct(top.n, d.kpis.total)}, and the most requested pattern is ${d.endpoints[0].key}.` }));
}).catch(() => {});
