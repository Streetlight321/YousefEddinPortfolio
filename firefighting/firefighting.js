/* ==========================================================
   Firefighter pay dashboard — draws the figures exported by
   cost_of_living/dashboard.py (data/dashboard-data.js).
   ========================================================== */
(function () {
  'use strict';

  const CONFIG = {
    responsive: true,
    displaylogo: false,
    modeBarButtonsToRemove: ['select2d', 'lasso2d', 'autoScale2d', 'toggleSpikelines'],
    toImageButtonOptions: { format: 'png', scale: 2 }
  };

  /* Card copy for each map view, keyed by the trace name the export gives it. */
  const MAP_COPY = {
    'Adjusted pay': ['Where pay goes furthest', 'Median salary adjusted to national-average prices.'],
    'Happiness': ['Where people are happiest', 'Total Happiness Score, 0–100.'],
    'Overall score': ['Best overall', 'Adjusted pay and happiness, each scaled 0–1, then weighted.']
  };
  const COUNTY_MAP_COPY = {
    'Adjusted pay': ['Where pay goes furthest, by county', "County pay adjusted by the state's cost of living. Grey counties don't have enough data."],
    'Raw pay': ['Paycheck by county', 'Median pay before any cost of living adjustment. Grey counties don\'t have enough data.'],
    'vs local jobs': ['Pay compared with local jobs', 'Firefighting pay divided by the median pay of all workers in the county. 1.5× means 50% more.']
  };

  const $ = (id) => document.getElementById(id);

  function fill(data) {
    const w = data.happinessWeight;
    const values = {
      built: new Date(data.built + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }),
      nStates: String(data.nStates),
      nCounties: data.nCounties !== undefined ? data.nCounties.toLocaleString('en-US') : undefined,
      nCountiesTotal: data.nCountiesTotal !== undefined ? data.nCountiesTotal.toLocaleString('en-US') : undefined,
      countyMinWorkers: data.countyMinWorkers !== undefined ? String(data.countyMinWorkers) : undefined,
      countyMaxCv: data.countyMaxCv !== undefined ? Math.round(data.countyMaxCv * 100) + '%' : undefined,
      happinessWeight: String(w),
      payWeight: String(Math.round((1 - w) * 100) / 100)
    };
    document.querySelectorAll('[data-fill]').forEach((el) => {
      const v = values[el.dataset.fill];
      if (v !== undefined) el.textContent = v;
    });
    $('ff-built').hidden = false;
  }

  function renderKpis(kpis) {
    const grid = $('ff-kpis');
    kpis.forEach((k) => {
      const card = document.createElement('div');
      card.className = 'kpi';
      [['kpi__label', k.label], ['kpi__value', k.value], ['kpi__note', k.note]].forEach(([cls, text]) => {
        const p = document.createElement('p');
        p.className = cls;
        p.textContent = text;
        card.appendChild(p);
      });
      grid.appendChild(card);
    });
  }

  function draw(id, fig) {
    return Plotly.newPlot(id, fig.data, fig.layout, CONFIG);
  }

  /* alwaysOn: leading traces that stay visible under every view (the county map's grey layer). */
  function initMapToggle({ chart, group: groupId, title, hint, views, copyMap, alwaysOn = 0 }) {
    const group = $(groupId);
    const buttons = views.map((name, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toggle__btn';
      btn.textContent = name;
      btn.addEventListener('click', () => select(i));
      group.appendChild(btn);
      return btn;
    });

    function select(i) {
      buttons.forEach((b, j) => {
        b.classList.toggle('is-active', i === j);
        b.setAttribute('aria-pressed', String(i === j));
      });
      const visible = Array(alwaysOn).fill(true).concat(views.map((_, j) => j === i));
      Plotly.restyle(chart, { visible });
      const copy = copyMap[views[i]];
      if (copy) {
        $(title).textContent = copy[0];
        $(hint).textContent = copy[1];
      }
    }

    select(0);
  }

  /* ---------- Raw data table ---------- */
  const usd = (v) => (v === null || v === undefined ? '—' : '$' + Math.round(v).toLocaleString('en-US'));
  const STATE_COLUMNS = [
    { key: 'rank', label: 'Rank', fmt: String },
    { key: 'state', label: 'State', fmt: String },
    { key: 'mean', label: 'Mean salary', fmt: usd },
    { key: 'median', label: 'Median salary', fmt: usd },
    { key: 'cli', label: 'Cost of living', fmt: (v) => v.toFixed(1) },
    { key: 'happiness', label: 'Happiness', fmt: (v) => v.toFixed(1) },
    { key: 'adjusted', label: 'Adjusted salary', fmt: usd },
    { key: 'score', label: 'Overall score', fmt: (v) => v.toFixed(1) }
  ];
  const COUNTY_COLUMNS = [
    { key: 'rank', label: 'Rank', fmt: String },
    { key: 'county', label: 'County', fmt: String },
    { key: 'state', label: 'State', fmt: String },
    { key: 'median_earnings_firefighting', label: 'Firefighting pay', fmt: usd },
    { key: 'firefighting_moe', label: '± MOE', fmt: usd },
    { key: 'firefighting_workers', label: 'Workers', fmt: (v) => v.toLocaleString('en-US') },
    { key: 'median_earnings_all', label: 'All local workers', fmt: usd },
    { key: 'cli', label: 'State cost of living', fmt: (v) => v.toFixed(1) },
    { key: 'adjusted', label: 'Adjusted pay', fmt: usd },
    { key: 'pay_vs_local', label: 'vs local', fmt: (v) => v.toFixed(2) + '×' }
  ];
  const TEXT_KEYS = new Set(['state', 'county']);

  /* rows arrive best-first, so their order is the rank. rowHeader is the column rendered as the row's <th>. */
  function renderTable({ rows, table: tableId, details, columns, rowHeader }) {
    rows = rows.map((r, i) => Object.assign({ rank: i + 1 }, r));
    const table = $(tableId);
    const headRow = table.tHead.rows[0];
    const body = table.tBodies[0];
    const sort = { key: 'rank', dir: 1 };

    const ths = columns.map((col) => {
      const th = document.createElement('th');
      th.scope = 'col';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ff-table__sort';
      btn.textContent = col.label;
      btn.addEventListener('click', () => {
        // Text sorts A→Z first; numbers sort high→low first, except rank.
        const first = TEXT_KEYS.has(col.key) || col.key === 'rank' ? 1 : -1;
        sort.dir = sort.key === col.key ? -sort.dir : first;
        sort.key = col.key;
        draw();
      });
      th.appendChild(btn);
      headRow.appendChild(th);
      return th;
    });

    function draw() {
      const k = sort.key;
      // Missing values (null) always sink to the bottom.
      const sorted = rows.slice().sort((a, b) => {
        if (a[k] === null || b[k] === null) return (a[k] === null) - (b[k] === null);
        return (typeof a[k] === 'string' ? a[k].localeCompare(b[k]) : a[k] - b[k]) * sort.dir;
      });
      body.replaceChildren(...sorted.map((r) => {
        const tr = document.createElement('tr');
        columns.forEach((col) => {
          const cell = document.createElement(col.key === rowHeader ? 'th' : 'td');
          if (col.key === rowHeader) cell.scope = 'row';
          cell.textContent = col.fmt(r[col.key]);
          tr.appendChild(cell);
        });
        return tr;
      }));
      ths.forEach((th, i) => {
        if (columns[i].key === k) th.setAttribute('aria-sort', sort.dir === 1 ? 'ascending' : 'descending');
        else th.removeAttribute('aria-sort');
      });
    }

    draw();
    $(details).hidden = false;
  }

  function boot() {
    const data = window.FirefightingData;
    if (!data || typeof Plotly === 'undefined') {
      $('ff-error').hidden = false;
      return;
    }

    fill(data);
    renderKpis(data.kpis);
    if (data.table) {
      renderTable({ rows: data.table, table: 'ff-table', details: 'ff-data', columns: STATE_COLUMNS, rowHeader: 'state' });
    }
    if (data.countyTable) {
      renderTable({ rows: data.countyTable, table: 'ff-county-table', details: 'ff-county-data',
                    columns: COUNTY_COLUMNS, rowHeader: 'county' });
    }
    $('ff-body').hidden = false;  // charts must be visible before Plotly measures them

    const figs = data.figures;
    draw('chart-map', figs.map).then(() => initMapToggle({
      chart: 'chart-map', group: 'ff-map-toggle', title: 'ff-map-title', hint: 'ff-map-hint',
      views: data.mapViews, copyMap: MAP_COPY
    }));
    ['cli', 'top10', 'happiness', 'score', 'adjusted'].forEach((key) => draw('chart-' + key, figs[key]));

    if (figs.countyMap) {
      draw('chart-countyMap', figs.countyMap).then(() => initMapToggle({
        chart: 'chart-countyMap', group: 'ff-county-map-toggle', title: 'ff-county-map-title',
        hint: 'ff-county-map-hint', views: data.countyMapViews, copyMap: COUNTY_MAP_COPY, alwaysOn: 1
      }));
      ['countySpread', 'topCounties', 'countyVsLocal'].forEach((key) => draw('chart-' + key, figs[key]));
    } else {
      $('counties').hidden = true;  // older data file without county figures
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
