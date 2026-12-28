/* ThreatWatch public dashboard: state, fetching and layout. */
import { $, h, hideTip } from './dom.js';
import { bars, bucketLabel, columns, donut, heatmap, table, timeline, worldMap } from './charts.js';
import { AGENTS, CATEGORIES, OBJECTIVES, REPEAT_BANDS, RULE_TITLES, WEEKDAYS, count, countryName, fmt, pct } from './labels.js';

const REFRESH_MS = 60_000;
const RANGES = ['24h', '7d', '30d', 'all', 'custom'];
const FILTERS = ['category', 'endpoint', 'country'];

const state = { range: '7d', from: '', to: '', category: '', endpoint: '', country: '' };
let data = null;
let world = null;
let inFlight = null;
let auto = true;
const openTables = new Set();

/* ---------- State and URL ---------- */
function readUrl() {
  const q = new URLSearchParams(location.search);
  if (RANGES.includes(q.get('range'))) state.range = q.get('range');
  for (const key of ['from', 'to', ...FILTERS]) state[key] = q.get(key) ?? '';
  fillCustomDates();
}
/** "Custom" starts as the last seven days, so choosing it always shows something. */
function fillCustomDates() {
  if (state.range !== 'custom') return;
  const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  state.from ||= day(-6);
  state.to ||= day(0);
}
function query() {
  const q = new URLSearchParams({ range: state.range });
  if (state.range === 'custom') { q.set('from', state.from); q.set('to', state.to); }
  for (const key of FILTERS) if (state[key]) q.set(key, state[key]);
  return q;
}
function update(patch) {
  Object.assign(state, patch);
  fillCustomDates();
  syncControls();
  history.replaceState(null, '', `?${query()}`);
  load();
}
const filtered = () => FILTERS.some((key) => state[key]);

/* ---------- Loading ---------- */
async function load({ quiet = false } = {}) {
  inFlight?.abort();
  const controller = inFlight = new AbortController();
  if (!quiet) document.body.classList.add('is-loading');
  try {
    const res = await fetch(`/api/threatwatch/summary?${query()}`, { signal: controller.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(body.message ?? body.error), { code: body.error ?? 'unavailable' });
    data = body;
    keepFocus(render);
  } catch (err) {
    if (err.name === 'AbortError') return;
    keepFocus(() => renderFailure(err));
  } finally {
    if (inFlight === controller) {
      document.body.classList.remove('is-loading');
      $('#tw-skeleton').hidden = true;
    }
  }
}

/** Drawing replaces nodes. Note which control had focus and give it back. */
function keepFocus(draw) {
  const el = document.activeElement;
  const box = el?.closest('[id^="c-"], #tw-empty, #tw-notices');
  const controls = () => [...box.querySelectorAll('button, [tabindex]')];
  const index = box ? controls().indexOf(el) : -1;
  draw();
  if (index < 0 || el.isConnected) return;
  const same = el.dataset.key ? controls().find((c) => c.dataset.key === el.dataset.key) : controls()[index];
  same?.focus({ preventScroll: true });
}

/* ---------- Status and notices ---------- */
function setStatus(kind, text) {
  $('#tw-status').className = `tw-status tw-status--${kind}`;
  $('#tw-status-text').textContent = text;
}
/** Each notice is [kind, title, text, button]. They are only replaced when they
    change, so a screen reader hears each one once and not every minute. */
let shown = '[]';
function setNotices(list) {
  const signature = JSON.stringify(list.map(([kind, title, text]) => [kind, title, text]));
  if (signature === shown) return;
  shown = signature;
  $('#tw-notices').replaceChildren(...list.map(([kind, title, text, button]) =>
    h('div', { class: `tw-notice tw-notice--${kind}` }, h('p', {}, h('strong', { text: title }), ` ${text}`), button)));
}
function panel(title, text, action) {
  $('#tw-empty').replaceChildren(h('h3', { text: title }), h('p', { text }), ...(action ? [action] : []));
  $('#tw-empty').hidden = false;
  $('#tw-body').hidden = true;
}
const resetButton = () => h('button', { type: 'button', class: 'tw-btn', onclick: () => update({ category: '', endpoint: '', country: '', range: 'all' }), text: 'Show everything' });
const retryButton = () => h('button', { type: 'button', class: 'tw-btn', onclick: () => load(), text: 'Try again' });

function renderFailure(err) {
  setNotices([]);
  if (err.code === 'not_configured') {
    setStatus('off', 'Not connected');
    panel('The honeypot is not connected yet', 'Its database has not been set up on this deployment, so there is nothing to show. The baseline below comes from the site’s earlier analytics.');
  } else if (err.code === 'bad_request') {
    panel('That filter does not work', err.message, resetButton());
  } else if (data) {
    setStatus('warn', 'Connection lost');
    setNotices([['warn', 'Could not refresh.', 'These are the last numbers that loaded.', retryButton()]]);
  } else {
    setStatus('warn', 'Unavailable');
    panel(err.code === 'rate_limited' ? 'Too many refreshes' : 'The dashboard data did not load',
      err.code === 'rate_limited' ? 'Wait a minute, then try again.' : 'The database did not answer. The honeypot keeps responding to scanners while it is down.', retryButton());
  }
}

/* ---------- Render ---------- */
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
function ago(t) {
  const mins = Math.round((new Date(t) - Date.now()) / 60_000);
  if (mins > -60) return relative.format(mins, 'minute');
  if (mins > -1440) return relative.format(Math.round(mins / 60), 'hour');
  return relative.format(Math.round(mins / 1440), 'day');
}
const longDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

function render() {
  hideTip();
  const { kpis } = data;
  $('#tw-updated').textContent = `Updated ${new Date(data.generated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  setStatus(data.enabled ? 'on' : 'off', data.enabled ? 'Monitoring' : 'Paused');
  fillOptions();

  setNotices([
    data.test_data && ['test', 'Development data.', 'This local copy includes generated test events. None of these numbers are real.'],
    data.stale && ['warn', 'Showing a saved copy.', `The database is not answering. These numbers are from ${ago(data.generated_at)}.`],
    !data.enabled && ['warn', 'Collection is paused.', 'Existing data is still shown.'],
    data.suppressed > 0 && ['info', `${count(data.suppressed, 'more request')} not itemised.`, 'Write limits were reached in this period, so these are counted but missing from the charts.'],
  ].filter(Boolean));

  if (!data.ever_recorded) {
    return panel('Listening. Nothing recorded yet', `The honeypot has been active since ${longDate.format(new Date(data.monitoring_since))} and is checking incoming requests. Events appear here about ${count(data.delay_minutes, 'minute')} after they happen.`);
  }
  if (!kpis.total) {
    return panel('No matching requests', filtered() ? 'Nothing in this period matches these filters.' : 'Nothing suspicious was recorded in this period.', resetButton());
  }
  $('#tw-empty').hidden = true;
  $('#tw-body').hidden = false;
  renderKpis();
  renderCharts();
  renderFeed();
}

function renderKpis() {
  const { kpis } = data;
  const text = (id, value) => { $(id).textContent = value; };
  text('#k-total', fmt(kpis.total));
  text('#k-range', `${longDate.format(new Date(data.range.from))} to ${longDate.format(new Date(data.range.to))}`);
  text('#k-decoys', fmt(kpis.decoys));
  text('#k-decoys-note', `${pct(kpis.decoys, kpis.total)} received a decoy file`);
  text('#k-sources', fmt(kpis.sources));
  text('#k-countries', fmt(kpis.countries));
  text('#k-avg', fmt(kpis.daily_avg));
  text('#k-24h', fmt(kpis.last_24h));
  text('#k-7d', fmt(kpis.last_7d));
  text('#k-30d', fmt(kpis.last_30d));
  text('#k-endpoint', data.endpoints[0].key);
  text('#k-endpoint-note', count(data.endpoints[0].n, 'request'));
  text('#k-category', CATEGORIES[data.categories[0].key].name);
  text('#k-category-note', `${pct(data.categories[0].n, kpis.total)} of requests`);
}

/* Each entry draws into #c-<id>; `rows` feeds its table view. */
const CHARTS = {
  timeline: {
    draw: (el) => timeline(el, data.timeline, data.range.bucket),
    head: ['Time', 'All', 'Likely credential-seeking', 'Environment files'],
    rows: () => data.timeline.map((d) => [bucketLabel(d.t, data.range.bucket), d.total, d.cred, d.env]),
  },
  categories: {
    draw: (el) => bars(el, data.categories.map((d) => ({ ...d, ...CATEGORIES[d.key] })), {
      total: data.kpis.total, active: state.category, onPick: (key) => update({ category: key ?? '' }) }),
    head: ['Category', 'Requests', 'Share'],
    rows: () => data.categories.map((d) => [CATEGORIES[d.key].name, d.n, pct(d.n, data.kpis.total)]),
  },
  endpoints: {
    draw: (el) => bars(el, data.endpoints.slice(0, 10), {
      total: data.kpis.total, mono: true, active: state.endpoint, onPick: (key) => update({ endpoint: key ?? '' }) }),
    head: ['Endpoint pattern', 'Requests', 'Share'],
    rows: () => data.endpoints.map((d) => [d.key, d.n, pct(d.n, data.kpis.total)]),
  },
  map: {
    draw: (el) => world && worldMap(el, world, data.countries, data.kpis.total, { active: state.country, onPick: (key) => update({ country: key ?? '' }) }),
    head: ['Country', 'Requests', 'Share'],
    rows: () => [...data.countries.map((d) => [countryName(d.key), d.n, pct(d.n, data.kpis.total)]),
      ...(data.country_unknown ? [['Unknown', data.country_unknown, pct(data.country_unknown, data.kpis.total)]] : [])],
  },
  heatmap: {
    draw: (el) => heatmap(el, data.heatmap),
    head: ['Day', 'Hour (UTC)', 'Requests'],
    rows: () => [...data.heatmap].sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([d, hour, n]) => [WEEKDAYS[d - 1], `${String(hour).padStart(2, '0')}:00`, n]),
  },
  methods: {
    draw: (el) => donut(el, data.methods, data.kpis.total),
    head: ['Method', 'Requests', 'Share'],
    rows: () => data.methods.map((d) => [d.key, d.n, pct(d.n, data.kpis.total)]),
  },
  agents: {
    draw: (el) => bars(el, data.agents.slice(0, 6).map((d) => ({ ...d, name: AGENTS[d.key] })), { total: data.kpis.total }),
    head: ['Client type', 'Requests', 'Share'],
    rows: () => data.agents.map((d) => [AGENTS[d.key], d.n, pct(d.n, data.kpis.total)]),
  },
  repeat: {
    draw: (el) => columns(el, REPEAT_BANDS, data.repeat, 'sources'),
    head: ['Requests per source', 'Sources'],
    rows: () => REPEAT_BANDS.map((band, i) => [band, data.repeat[i]]),
  },
};

function renderChart(id) {
  const el = $(`#c-${id}`);
  if (openTables.has(id)) el.replaceChildren(table(CHARTS[id].head, CHARTS[id].rows()));
  else CHARTS[id].draw(el);
}
function renderCharts() {
  Object.keys(CHARTS).forEach(renderChart);
  bars($('#c-countries'), data.countries.slice(0, 7).map((d) => ({ ...d, name: countryName(d.key) })), {
    total: data.kpis.total, active: state.country, onPick: (key) => update({ country: key ?? '' }) });
  $('#tw-unknown').textContent = data.country_unknown ? `${count(data.country_unknown, 'request')} had no country.` : '';
}

function renderFeed() {
  $('#tw-feed').replaceChildren(...data.feed.map((e) => h('li', { class: 'tw-feed__item' },
    h('span', { class: `tw-feed__mark${e.interaction === 'decoy_served' ? ' tw-feed__mark--decoy' : ''}`, 'aria-hidden': 'true' }),
    h('div', { class: 'tw-feed__main' },
      h('p', { class: 'tw-feed__title' }, RULE_TITLES[e.rule] ?? 'Suspicious request', h('code', { text: `${e.method} ${e.endpoint}` })),
      h('p', { class: 'tw-feed__meta', text: [CATEGORIES[e.category].name, OBJECTIVES[e.objective], countryName(e.country)].join(' · ') })),
    h('div', { class: 'tw-feed__side' },
      h('time', { datetime: e.t, text: ago(e.t) }),
      h('span', { text: e.interaction === 'decoy_served' ? 'Decoy served' : 'Logged, got a 404' })))));
}

/* ---------- Baseline ---------- */
function renderBaseline(baseline) {
  const max = Math.max(...baseline.windows.flatMap((w) => Object.values(w.categories)));
  $('#tw-baseline').replaceChildren(...baseline.windows.map((w) => {
    const items = Object.entries(w.categories).map(([key, n]) => ({ key, n, ...CATEGORIES[key] })).sort((a, b) => b.n - a.n);
    const box = h('div');
    bars(box, items, { total: w.suspicious });
    box.querySelectorAll('.tw-bars__fill').forEach((fill, i) => { fill.style.width = `${(items[i].n / max) * 100}%`; });
    return h('div', {},
      h('h4', { text: `24 hours to ${longDate.format(new Date(w.to))}` }),
      h('p', { class: 'tw-note', text: `${fmt(w.suspicious)} of the ${fmt(w.listed)} listed requests match a rule. The export left out ${fmt(w.unlisted)} more requests to less common paths.` }),
      box);
  }));
}

/* ---------- Controls ---------- */
function fillOptions() {
  const set = (id, all, options, current) => {
    const list = current && !options.some(([v]) => v === current) ? [[current, current], ...options] : options;
    $(id).replaceChildren(h('option', { value: '', text: all }), ...list.map(([value, text]) => h('option', { value, text })));
    $(id).value = current;
  };
  set('#f-endpoint', 'All endpoints', data.options.endpoints.map((e) => [e, e]), state.endpoint);
  set('#f-country', 'All countries', data.options.countries.map((c) => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1])), state.country);
}
function syncControls() {
  document.querySelectorAll('[data-range]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.range === state.range)));
  $('#tw-custom').hidden = state.range !== 'custom';
  $('#f-from').value = state.from;
  $('#f-to').value = state.to;
  for (const key of FILTERS) $(`#f-${key}`).value = state[key];
  $('#f-reset').hidden = !filtered();
}
function initControls() {
  $('#f-category').append(...Object.entries(CATEGORIES).map(([value, c]) => h('option', { value, text: c.name })));
  document.querySelectorAll('[data-range]').forEach((b) => b.addEventListener('click', () => update({ range: b.dataset.range })));
  for (const key of ['from', 'to', ...FILTERS]) $(`#f-${key}`).addEventListener('change', (e) => update({ [key]: e.target.value }));
  $('#f-reset').addEventListener('click', () => update({ category: '', endpoint: '', country: '' }));
  $('#tw-refresh').addEventListener('click', () => load());
  $('#tw-auto').addEventListener('change', (e) => { auto = e.target.checked; });
  document.querySelectorAll('[data-table]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.table;
    if (!openTables.delete(id)) openTables.add(id);
    b.setAttribute('aria-pressed', String(openTables.has(id)));
    b.textContent = openTables.has(id) ? 'Chart' : 'Table';
    renderChart(id);
  }));
  $('#tw-glossary').append(...Object.values(CATEGORIES).flatMap((c) => [h('dt', { text: c.name }), h('dd', { text: c.about })]));
}

/* ---------- Boot ---------- */
readUrl();
initControls();
syncControls();
load();

const getJson = (path) => fetch(path).then((r) => (r.ok ? r.json() : Promise.reject(new Error(path))));
getJson('data/world.json').then((w) => { world = w; if (data?.kpis.total) renderChart('map'); })
  .catch(() => { $('#c-map').textContent = 'The map did not load. The country list has the same data.'; });
getJson('data/baseline.json').then(renderBaseline).catch(() => { $('#baseline').hidden = true; });

setInterval(() => { if (auto && !document.hidden) load({ quiet: true }); }, REFRESH_MS);
let width = innerWidth;
let resizeTimer;
addEventListener('resize', () => {
  if (innerWidth === width) return; // mobile browsers fire this when the toolbar hides
  width = innerWidth;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (data?.kpis.total) renderCharts(); }, 150);
});
