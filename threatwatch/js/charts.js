/* Hand-built SVG and HTML charts. Each takes a container and plain data. */
import { attachTip, h, hideTip, s, showTip } from './dom.js';
import { WEEKDAYS, fmt, pct } from './labels.js';

export const COLOURS = { total: '#8078ff', cred: '#2fa592', env: '#c98a2b' };
export const RAMP = ['#34326b', '#4d49a3', '#6a63dc', '#958eff', '#c6c2ff'];
const EMPTY_CELL = '#1e1e37';

/** Smallest round axis maximum whose four gridlines are whole numbers. */
function niceMax(max) {
  const pow = 10 ** Math.floor(Math.log10(Math.max(max, 1)));
  return [1, 1.2, 1.6, 2, 2.4, 3.2, 4, 6, 8, 10, 12].map((m) => Math.round(m * pow)).find((v) => v >= max && v % 4 === 0);
}

const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const hourFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });
const clockFmt = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });
export const bucketLabel = (t, bucket) => (bucket === 'hour' ? `${hourFmt.format(new Date(t))} UTC` : dayFmt.format(new Date(t)));

const SERIES = [
  ['total', 'All suspicious requests'],
  ['cred', 'Likely credential-seeking'],
  ['env', 'Environment file requests'],
];

export function timeline(root, data, bucket) {
  const W = Math.max(root.clientWidth, 280);
  const H = 280;
  const m = { t: 14, r: 14, b: 28, l: 44 };
  const max = niceMax(Math.max(...data.map((d) => d.total), 1));
  const x = (i) => m.l + (data.length === 1 ? 0.5 : i / (data.length - 1)) * (W - m.l - m.r);
  const y = (v) => H - m.b - (v / max) * (H - m.t - m.b);

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'tw-svg', tabindex: 0, role: 'img',
    'aria-label': `Requests over time, ${data.length} points. Use the arrow keys to read values, or open the table.` });
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    svg.append(s('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: 'tw-grid' }),
      s('text', { x: m.l - 10, y: y(v) + 4, 'text-anchor': 'end', class: 'tw-axis', text: fmt(v) }));
  }
  const every = Math.ceil(data.length / Math.max(2, Math.floor(W / 95)));
  data.forEach((d, i) => {
    if (i % every || x(i) > W - 30) return;
    const label = bucket === 'hour' ? clockFmt.format(new Date(d.t)) : dayFmt.format(new Date(d.t));
    svg.append(s('text', { x: x(i), y: H - 8, 'text-anchor': i ? 'middle' : 'start', class: 'tw-axis', text: label }));
  });

  const line = (key) => data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join('');
  if (data.length > 1) {
    svg.append(s('path', { d: `${line('total')}L${x(data.length - 1)},${y(0)}L${x(0)},${y(0)}Z`, fill: COLOURS.total, opacity: 0.1 }));
  }
  for (const [key] of SERIES) {
    svg.append(data.length > 1
      ? s('path', { d: line(key), stroke: COLOURS[key], class: 'tw-line' })
      : s('circle', { cx: x(0), cy: y(data[0][key]), r: 4, fill: COLOURS[key], class: 'tw-dot' }));
  }

  const cross = s('g', { visibility: 'hidden' },
    s('line', { y1: m.t, y2: H - m.b, class: 'tw-cross' }),
    ...SERIES.map(([key]) => s('circle', { r: 4, fill: COLOURS[key], class: 'tw-dot' })));
  svg.append(cross);
  let at = data.length - 1;
  const point = (i, cx, cy) => {
    at = i;
    cross.setAttribute('visibility', 'visible');
    cross.firstChild.setAttribute('x1', x(i));
    cross.firstChild.setAttribute('x2', x(i));
    SERIES.forEach(([key], n) => {
      cross.childNodes[n + 1].setAttribute('cx', x(i));
      cross.childNodes[n + 1].setAttribute('cy', y(data[i][key]));
    });
    showTip(cx, cy, { title: bucketLabel(data[i].t, bucket), rows: SERIES.map(([key, name]) => [COLOURS[key], fmt(data[i][key]), name]) });
  };
  const leave = () => { cross.setAttribute('visibility', 'hidden'); hideTip(); };
  svg.addEventListener('pointermove', (e) => {
    const px = e.clientX - svg.getBoundingClientRect().left;
    const i = Math.round(((px - m.l) / (W - m.l - m.r)) * (data.length - 1));
    point(Math.max(0, Math.min(data.length - 1, i)), e.clientX, e.clientY);
  });
  svg.addEventListener('pointerleave', leave);
  svg.addEventListener('blur', leave);
  svg.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(data.length - 1, at + step));
    point(i, r.left + x(i), r.top + 40);
  });

  root.replaceChildren(
    h('ul', { class: 'tw-legend' }, SERIES.map(([key, name]) => h('li', {},
      s('svg', { width: 16, height: 4, 'aria-hidden': 'true' }, s('rect', { width: 16, height: 3, rx: 1.5, fill: COLOURS[key] })), name))),
    svg);
}

/** Ranked bars. With `onPick`, each row is a button that sets a filter. */
export function bars(root, items, { total, onPick, active, mono } = {}) {
  const max = Math.max(...items.map((d) => d.n), 1);
  root.replaceChildren(h('ul', { class: 'tw-bars' }, items.map((d) => {
    const fill = h('span', { class: 'tw-bars__fill' });
    fill.style.width = `${(d.n / max) * 100}%`;
    const row = h(onPick ? 'button' : 'div', {
      class: 'tw-bars__row', 'data-key': d.key, type: onPick ? 'button' : null, tabindex: onPick ? null : 0,
      'aria-pressed': onPick ? String(active === d.key) : null,
    },
    h('span', { class: `tw-bars__label${mono ? ' tw-mono' : ''}`, text: d.name ?? d.key }),
    h('span', { class: 'tw-bars__value', text: fmt(d.n) }),
    h('span', { class: 'tw-bars__track' }, fill));
    if (onPick) row.addEventListener('click', () => { hideTip(); onPick(active === d.key ? null : d.key); });
    attachTip(row, () => ({ title: d.name ?? d.key, rows: [[null, fmt(d.n), `${pct(d.n, total)} of requests shown`]], note: d.about }));
    return h('li', {}, row);
  })));
}

export function donut(root, items, total) {
  // Colour belongs to the method, so filtering never repaints one.
  const palette = { GET: COLOURS.total, POST: COLOURS.cred, HEAD: COLOURS.env, Other: '#77769b' };
  const rest = items.filter((d) => !palette[d.key]).reduce((n, d) => n + d.n, 0);
  const parts = [...items.filter((d) => palette[d.key]), ...(rest ? [{ key: 'Other', n: rest }] : [])].sort((a, b) => b.n - a.n);
  const R = 62;
  const C = 2 * Math.PI * R;
  const gap = parts.length > 1 ? 3 : 0;
  let offset = 0;
  const svg = s('svg', { viewBox: '0 0 160 160', class: 'tw-donut', role: 'img', 'aria-label': parts.map((p) => `${p.key} ${pct(p.n, total)}`).join(', ') });
  parts.forEach((p) => {
    const len = (p.n / total) * C;
    const arc = s('circle', { cx: 80, cy: 80, r: R, fill: 'none', stroke: palette[p.key], 'stroke-width': 16,
      'stroke-dasharray': `${Math.max(len - gap, 1.5)} ${C}`, 'stroke-dashoffset': -offset, transform: 'rotate(-90 80 80)' });
    attachTip(arc, () => ({ rows: [[palette[p.key], fmt(p.n), `${p.key}, ${pct(p.n, total)}`]] }));
    svg.append(arc);
    offset += len;
  });
  svg.append(s('text', { x: 80, y: 80, 'text-anchor': 'middle', class: 'tw-donut__value', text: pct(parts[0].n, total) }),
    s('text', { x: 80, y: 98, 'text-anchor': 'middle', class: 'tw-axis', text: parts[0].key }));
  root.replaceChildren(h('div', { class: 'tw-donut-wrap' }, svg,
    h('ul', { class: 'tw-legend tw-legend--stack' }, parts.map((p) => h('li', {},
      s('svg', { width: 10, height: 10, 'aria-hidden': 'true' }, s('rect', { width: 10, height: 10, rx: 3, fill: palette[p.key] })),
      p.key, h('span', { class: 'tw-legend__n', text: fmt(p.n) }))))));
}

/** Rounded top, square baseline. */
const column = (x, y, w, height) => {
  const r = Math.min(4, w / 2, height);
  return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + height}Z`;
};

export function columns(root, labels, values, unit) {
  const W = Math.max(root.clientWidth, 220);
  const H = 190;
  const max = Math.max(...values, 1);
  const band = W / values.length;
  const w = Math.min(24, band - 8);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'tw-svg', role: 'img',
    'aria-label': labels.map((l, i) => `${l}: ${values[i]}`).join(', ') });
  svg.append(s('line', { x1: 0, x2: W, y1: H - 26, y2: H - 26, class: 'tw-grid' }));
  values.forEach((v, i) => {
    const cx = band * i + band / 2;
    const height = (v / max) * (H - 56);
    const g = s('g', { class: 'tw-hit' },
      s('rect', { x: band * i, y: 0, width: band, height: H, fill: 'transparent' }),
      v > 0 && s('path', { d: column(cx - w / 2, H - 26 - height, w, height), fill: COLOURS.total }),
      s('text', { x: cx, y: H - 34 - height, 'text-anchor': 'middle', class: 'tw-value', text: fmt(v) }),
      s('text', { x: cx, y: H - 8, 'text-anchor': 'middle', class: 'tw-axis', text: labels[i] }));
    attachTip(g, () => ({ title: `${labels[i]} requests`, rows: [[COLOURS.total, fmt(v), unit]] }));
    svg.append(g);
  });
  root.replaceChildren(svg);
}

/** Weekday by hour, with totals for each hour above and each weekday beside. */
export function heatmap(root, cells) {
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const [d, hour, n] of cells) grid[d - 1][hour] = n;
  const byHour = Array.from({ length: 24 }, (_, i) => grid.reduce((n, row) => n + row[i], 0));
  const byDay = grid.map((row) => row.reduce((a, b) => a + b, 0));
  const max = Math.max(...grid.flat(), 1);
  const colour = scale(max, 1);

  const W = Math.max(root.clientWidth, 560);
  const left = 40;
  const right = 92;
  const top = 74;
  const cell = (W - left - right) / 24;
  const rowH = 24;
  const H = top + rowH * 7 + 26;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'tw-svg', role: 'img', 'aria-label': 'Requests by weekday and hour, UTC. Open the table for values.' });

  const maxHour = Math.max(...byHour, 1);
  byHour.forEach((n, i) => {
    const height = (n / maxHour) * 46;
    const g = s('g', { class: 'tw-hit' }, s('rect', { x: left + cell * i, y: 0, width: cell, height: top - 8, fill: 'transparent' }),
      n > 0 && s('path', { d: column(left + cell * i + 2, top - 10 - height, cell - 4, height), fill: COLOURS.total }));
    attachTip(g, () => ({ title: `${String(i).padStart(2, '0')}:00–${String(i).padStart(2, '0')}:59 UTC`, rows: [[COLOURS.total, fmt(n), 'all days']] }));
    svg.append(g);
    if (i % 3 === 0) svg.append(s('text', { x: left + cell * i + cell / 2, y: H - 8, 'text-anchor': 'middle', class: 'tw-axis', text: String(i).padStart(2, '0') }));
  });
  const maxDay = Math.max(...byDay, 1);
  grid.forEach((row, d) => {
    const y = top + rowH * d;
    svg.append(s('text', { x: left - 8, y: y + 16, 'text-anchor': 'end', class: 'tw-axis', text: WEEKDAYS[d] }));
    row.forEach((n, i) => {
      const r = s('rect', { x: left + cell * i + 1, y: y + 1, width: cell - 2, height: rowH - 2, rx: 3, fill: colour(n), class: 'tw-cell' });
      attachTip(r, () => ({ title: `${WEEKDAYS[d]} ${String(i).padStart(2, '0')}:00 UTC`, rows: [[colour(n), fmt(n), 'requests']] }));
      svg.append(r);
    });
    const w = (byDay[d] / maxDay) * (right - 50);
    if (w > 0) svg.append(s('rect', { x: W - right + 8, y: y + 6, width: Math.max(w, 2), height: 12, rx: 3, fill: COLOURS.total }));
    svg.append(s('text', { x: W - right + 14 + w, y: y + 16, class: 'tw-value', text: fmt(byDay[d]) }));
  });
  root.replaceChildren(h('div', { class: 'tw-scroll', tabindex: 0, role: 'group', 'aria-label': 'Activity heatmap' }, svg), rampLegend(max));
}

/** Five steps. The default square root keeps one busy country from flattening the rest. */
function scale(max, power = 0.5) {
  return (n) => (n ? RAMP[Math.min(RAMP.length - 1, Math.floor((n / max) ** power * RAMP.length))] : EMPTY_CELL);
}
function rampLegend(max) {
  return h('div', { class: 'tw-ramp' }, h('span', { text: '0' }),
    s('svg', { width: 126, height: 10, 'aria-hidden': 'true' }, [EMPTY_CELL, ...RAMP].map((c, i) => s('rect', { x: i * 21, width: 19, height: 10, rx: 3, fill: c }))),
    h('span', { text: `${fmt(max)} requests` }));
}

export function worldMap(root, world, items, total, { onPick, active }) {
  const counts = new Map(items.map((d) => [d.key, d.n]));
  const max = Math.max(...counts.values(), 1);
  const colour = scale(max);
  const svg = s('svg', { viewBox: `0 0 ${world.width} ${world.height}`, class: 'tw-map', role: 'img', 'aria-label': 'Requests by country of origin. The list beside the map has the same values.' });
  const points = s('g');
  for (const [code, shape] of Object.entries(world.countries)) {
    const n = counts.get(code) ?? 0;
    if (shape.c && !n) continue; // places too small to draw appear only when they have data
    const cls = `tw-land${n ? ' tw-land--hit' : ''}${active === code ? ' tw-land--active' : ''}`;
    const node = shape.c
      ? s('circle', { cx: shape.c[0], cy: shape.c[1], r: 5, fill: colour(n), class: cls })
      : s('path', { d: shape.d, fill: colour(n), class: cls });
    attachTip(node, () => ({ title: shape.n, rows: [[n ? colour(n) : null, fmt(n), n ? `${pct(n, total)} of requests shown` : 'requests']] }));
    if (n) node.addEventListener('click', () => { hideTip(); onPick(active === code ? null : code); });
    (shape.c ? points : svg).append(node);
  }
  svg.append(points);
  root.replaceChildren(svg, rampLegend(counts.size ? max : 0));
}

export function table(headers, rows) {
  return h('div', { class: 'tw-table-wrap', tabindex: 0, role: 'group', 'aria-label': 'Data table' }, h('table', { class: 'tw-table' },
    h('thead', {}, h('tr', {}, headers.map((t) => h('th', { scope: 'col', text: t })))),
    h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', { text: typeof c === 'number' ? fmt(c) : c })))))));
}
