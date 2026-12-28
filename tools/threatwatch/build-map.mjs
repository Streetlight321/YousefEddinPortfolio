/* Builds threatwatch/data/world.json from Natural Earth (public domain).
     node tools/threatwatch/build-map.mjs ne_110m.json ne_50m.json
   Shapes come from the 110m file. Places too small for it (Singapore, Hong
   Kong, ...) become a point, taken from the 50m file. */
import { readFileSync, writeFileSync } from 'node:fs';

const [shapes, detail] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')).features);
const WIDTH = 960;

// Equal Earth projection, so area on the map is honest.
const [A1, A2, A3, A4] = [1.340264, -0.081106, 0.000893, 0.003796];
const M = Math.sqrt(3) / 2;
function equalEarth(lon, lat) {
  const t = Math.asin(M * Math.sin((lat * Math.PI) / 180));
  const t2 = t * t;
  const t6 = t2 ** 3;
  return [
    ((lon * Math.PI) / 180) * Math.cos(t) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))),
    -t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)),
  ];
}
const xMax = equalEarth(180, 0)[0];
const yTop = equalEarth(0, 84)[1];
const yBottom = equalEarth(0, -57)[1];
const k = WIDTH / (2 * xMax);
const project = ([lon, lat]) => {
  const [x, y] = equalEarth(lon, Math.max(-57, Math.min(84, lat)));
  return [(x + xMax) * k, (y - yTop) * k];
};
const fmt = (n) => String(Math.round(n * 10) / 10);

function ringPath(ring) {
  const out = [];
  let last = null;
  for (const point of ring) {
    const p = project(point);
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.7) continue;
    out.push(`${fmt(p[0])},${fmt(p[1])}`);
    last = p;
  }
  return out.length > 2 ? `M${out.join('L')}Z` : '';
}

const code = (f) => f.properties.ISO_A2_EH;
const countries = {};
for (const f of shapes) {
  if (f.properties.ADMIN === 'Antarctica') continue;
  const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const d = polygons.map((rings) => rings.map(ringPath).join('')).join('');
  const id = /^[A-Z]{2}$/.test(code(f)) ? code(f) : `-${f.properties.ADM0_A3}`;
  countries[id] = { n: f.properties.NAME_LONG, d };
}
for (const f of detail) {
  const id = code(f);
  if (!/^[A-Z]{2}$/.test(id) || countries[id] || id === 'AQ') continue;
  const [x, y] = project([f.properties.LABEL_X, f.properties.LABEL_Y]);
  countries[id] = { n: f.properties.NAME_LONG, c: [Number(fmt(x)), Number(fmt(y))] };
}

const out = { width: WIDTH, height: Math.ceil((yBottom - yTop) * k), countries };
writeFileSync(new URL('../../threatwatch/data/world.json', import.meta.url), JSON.stringify(out));
console.log(Object.keys(countries).length, 'countries', JSON.stringify(out).length, 'bytes');
