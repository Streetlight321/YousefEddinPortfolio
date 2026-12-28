/* Summarises Cloudflare "top paths" exports into threatwatch/data/baseline.json.
     node tools/threatwatch/build-baseline.mjs top-paths_*.csv
   These are request counts per path, not honeypot events, so they stay in their
   own file and never touch the database. Each export lists only the busiest
   paths; the rest of that day's traffic is reported as `unlisted`. */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { classify } from '../../functions/_lib/rules.js';

const stamp = (s) => s.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:00Z');

function parseRow(line) {
  const m = line.match(/^(?:"((?:[^"]|"")*)"|([^,]*)),(\d+),([\d.]+)$/);
  return m && { path: (m[1] ?? m[2]).replace(/""/g, '"'), count: Number(m[3]), share: Number(m[4]) };
}

const windows = process.argv.slice(2).map((file) => {
  const [, from, to] = basename(file).match(/_(\d{8}T\d{4}Z)_(\d{8}T\d{4}Z)/);
  const rows = readFileSync(file, 'utf8').trim().split(/\r?\n/).slice(1).map(parseRow);
  if (rows.includes(null)) throw new Error(`Unreadable row in ${file}`);
  const total = Math.round(rows[0].count / rows[0].share);
  const listed = rows.reduce((n, r) => n + r.count, 0);
  const categories = {};
  for (const { path, count } of rows) {
    const hit = classify(path);
    if (hit) categories[hit.category] = (categories[hit.category] ?? 0) + count;
  }
  const suspicious = Object.values(categories).reduce((a, b) => a + b, 0);
  return { from: stamp(from), to: stamp(to), paths_listed: rows.length, total, listed, suspicious, unlisted: total - listed, categories };
}).sort((a, b) => a.from.localeCompare(b.from));

writeFileSync(new URL('../../threatwatch/data/baseline.json', import.meta.url), JSON.stringify({ source: 'Cloudflare analytics, top paths export', windows }, null, 2) + '\n');
console.log(JSON.stringify(windows, null, 1));
