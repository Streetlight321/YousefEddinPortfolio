/* Admin page. It holds no credentials: the session is an HttpOnly cookie and
   the server decides what each request may see. */
import { $, h } from './dom.js';
import { table } from './charts.js';
import { fmt, count } from './labels.js';

const API = '/api/threatwatch/admin/';
let overview = null;
let rows = [];

async function call(action, { body, params } = {}) {
  const res = await fetch(`${API}${action}${params ? `?${params}` : ''}`, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error === 'not_configured' ? 'The database is not connected on this deployment.' : data.error ?? 'Request failed.'), { status: res.status });
  return data;
}

function message(text, kind = 'warn') {
  $('#a-message').className = `tw-notice tw-notice--${kind}`;
  $('#a-message').textContent = text ?? '';
  $('#a-message').hidden = !text;
}
function show(signedIn) {
  $('#a-login').hidden = signedIn;
  $('#a-app').hidden = !signedIn;
  $('#a-logout').hidden = !signedIn;
}
/** Run an action, and fall back to the sign-in form if the session ended. */
async function guard(fn) {
  message();
  try {
    await fn();
  } catch (err) {
    if (err.status === 401) show(false);
    message(err.message);
  }
}

const bytes = (n) => `${(n / 1048576).toFixed(1)} MB`;
const when = (t) => (t ? new Date(t).toLocaleString() : 'None');
const fact = (label, value) => [h('dt', { text: label }), h('dd', { text: value })];

function renderOverview() {
  const { settings, usage, days, errors, rules, env_switch: envSwitch } = overview;
  const form = $('#a-settings');
  form.enabled.checked = settings.enabled;
  form.retention_days.value = settings.retention_days;
  $('#a-usage').replaceChildren(
    ...fact('Stored events', fmt(usage.events)),
    ...(usage.test_events ? fact('Test events', fmt(usage.test_events)) : []),
    ...fact('Oldest event', when(usage.oldest)),
    ...fact('Events table', bytes(usage.events_bytes)),
    ...fact('Whole database', `${bytes(usage.database_bytes)} of 500 MB on the free plan`),
    ...fact('Daily write limit', count(settings.daily_event_cap, 'event')),
    ...fact('Per-source limit', `${count(settings.source_minute_cap, 'event')} a minute`),
    ...fact('Public delay', count(settings.public_delay_minutes, 'minute')),
    ...fact('Kill switch', envSwitch ? 'Off' : 'On: THREATWATCH_ENABLED is false'),
  );
  $('#a-days').replaceChildren(days.length ? table(['Day (UTC)', 'Recorded', 'Over limit'], days.map((d) => [d.day, d.recorded, d.suppressed])) : h('p', { class: 'tw-note', text: 'Nothing recorded yet.' }));
  $('#a-errors').replaceChildren(errors.length
    ? table(['Reported', 'Lost events', 'Reason'], errors.map((e) => [when(e.occurred_at), e.failures, e.reason]))
    : h('p', { class: 'tw-note', text: 'No failed writes in the last 30 days.' }));
  $('#a-rules').replaceChildren(h('div', { class: 'tw-table-wrap' }, h('table', { class: 'tw-table' },
    h('thead', {}, h('tr', {}, ['On', 'Rule', 'Matches', 'Category', 'Response'].map((t) => h('th', { scope: 'col', text: t })))),
    h('tbody', {}, rules.map((r) => h('tr', {},
      h('td', {}, h('input', { type: 'checkbox', 'data-rule': r.id, 'aria-label': `Enable ${r.title}`, checked: !settings.disabled_rules.includes(r.id), onchange: saveRules })),
      h('td', { text: r.title }), h('td', { class: 'tw-mono', text: r.pattern }),
      h('td', { text: overview.categories[r.category] }), h('td', { text: r.respond === 'inert' ? '404' : 'Decoy' })))))));
}

const saveSettings = (body) => guard(async () => {
  overview.settings = await call('settings', { body });
  renderOverview();
  message('Saved.', 'info');
});
const saveRules = () => saveSettings({
  disabled_rules: [...document.querySelectorAll('[data-rule]')].filter((b) => !b.checked).map((b) => b.dataset.rule),
});

function filterParams() {
  const params = new URLSearchParams();
  for (const [key, value] of new FormData($('#a-filters'))) if (value) params.set(key, value);
  return params;
}
async function loadEvents(more = false) {
  const params = filterParams();
  $('#a-export').href = `${API}export?${params}`;
  if (more) params.set('before', rows.at(-1).id);
  const page = await call('events', { params });
  rows = more ? [...rows, ...page] : page;
  $('#a-more').hidden = page.length < 50;
  $('#a-events').replaceChildren(rows.length
    ? table(['Time', 'Request', 'Category', 'Response', 'Location', 'User agent', 'Source'], rows.map((e) => [
      when(e.occurred_at) + (e.is_test ? ' (test)' : ''), `${e.method} ${e.path}`, overview.categories[e.category],
      `${e.status} ${e.interaction === 'decoy_served' ? 'decoy' : 'logged'}`, [e.region, e.country].filter(Boolean).join(', ') || 'Unknown',
      e.user_agent || 'None', e.source_id]))
    : h('p', { class: 'tw-note', text: 'No events match.' }));
}

async function open() {
  overview = await call('overview');
  $('#a-filters').category.replaceChildren(h('option', { value: '', text: 'All categories' }),
    ...Object.entries(overview.categories).map(([value, text]) => h('option', { value, text })));
  renderOverview();
  show(true);
  await loadEvents();
}

$('#a-login').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  guard(async () => {
    await call('login', { body: { email: form.email.value, password: form.password.value } });
    form.reset();
    await open();
  });
});
$('#a-logout').addEventListener('click', () => guard(async () => { await call('logout', { body: {} }); show(false); }));
$('#a-settings').addEventListener('submit', (e) => {
  e.preventDefault();
  saveSettings({ enabled: e.target.enabled.checked, retention_days: Number(e.target.retention_days.value) });
});
$('#a-prune').addEventListener('click', () => guard(async () => {
  const { deleted } = await call('prune', { body: {} });
  await open();
  message(`Deleted ${count(deleted, 'event')}.`, 'info');
}));
$('#a-filters').addEventListener('submit', (e) => { e.preventDefault(); guard(() => loadEvents()); });
$('#a-more').addEventListener('click', () => guard(() => loadEvents(true)));

open().catch((err) => { show(false); if (err.status !== 401) message(err.message); });
