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

  const $ = (id) => document.getElementById(id);

  function fill(data) {
    const w = data.happinessWeight;
    const values = {
      built: new Date(data.built + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }),
      nStates: String(data.nStates),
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

  function initMapToggle(views) {
    const group = $('ff-map-toggle');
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
      Plotly.restyle('chart-map', { visible: views.map((_, j) => j === i) });
      const copy = MAP_COPY[views[i]];
      if (copy) {
        $('ff-map-title').textContent = copy[0];
        $('ff-map-hint').textContent = copy[1];
      }
    }

    select(0);
  }

  function boot() {
    const data = window.FirefightingData;
    if (!data || typeof Plotly === 'undefined') {
      $('ff-error').hidden = false;
      return;
    }

    fill(data);
    renderKpis(data.kpis);
    $('ff-body').hidden = false;  // charts must be visible before Plotly measures them

    const figs = data.figures;
    draw('chart-map', figs.map).then(() => initMapToggle(data.mapViews));
    ['cli', 'top10', 'happiness', 'score', 'adjusted'].forEach((key) => draw('chart-' + key, figs[key]));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
