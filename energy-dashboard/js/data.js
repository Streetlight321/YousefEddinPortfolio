/* ==========================================================
   Energy dashboard — data loading
   Fetches the static JSON exports. Real exports live in
   ./data/; the synthetic sample in ./data/sample/ is used
   automatically when a real export is not present.
   ========================================================== */
window.EnergyDashboard = window.EnergyDashboard || {};

(function (ED) {
  'use strict';

  const REAL_DIR = 'data/';
  const SAMPLE_DIR = 'data/sample/';

  const DATASETS = [
    'regional_summary',
    'demand_daily',
    'demand_hourly',
    'forecast_performance',
    'grid_balance'
  ];

  /* Fetch one JSON file and unwrap the { meta, rows } envelope.
     A bare array is accepted too, so a hand-made export still works. */
  async function fetchJson(url) {
    const response = await fetch(url, { cache: 'no-cache' });

    if (!response.ok) {
      throw new Error(`${url} responded ${response.status}`);
    }

    let payload;

    try {
      payload = await response.json();
    } catch (err) {
      throw new Error(`${url} is not valid JSON: ${err.message}`);
    }

    const rows = Array.isArray(payload) ? payload : payload.rows;

    if (!Array.isArray(rows)) {
      throw new Error(`${url} has no "rows" array`);
    }

    return {
      rows: rows,
      meta: (Array.isArray(payload) ? null : payload.meta) || { source: 'unknown' }
    };
  }

  function fetchFrom(directory) {
    return Promise.all(DATASETS.map((name) => fetchJson(`${directory}${name}.json`)));
  }

  /* All-or-nothing: a half-real, half-sample dashboard would put invented
     regions next to real ones, so one missing export sends everything to the
     sample set. */
  async function loadAll() {
    let loaded;
    let usedSample = false;

    try {
      loaded = await fetchFrom(REAL_DIR);
    } catch (realError) {
      console.info(
        `[energy-dashboard] real export unavailable (${realError.message}); using sample data`
      );

      loaded = await fetchFrom(SAMPLE_DIR);
      usedSample = true;
    }

    const data = {};
    const meta = {};

    DATASETS.forEach((name, index) => {
      data[name] = loaded[index].rows;
      meta[name] = loaded[index].meta;
    });

    const empty = DATASETS.filter((name) => data[name].length === 0);

    if (empty.length === DATASETS.length) {
      throw new Error('every dataset is empty');
    }

    return {
      data: data,
      meta: meta,
      isSample: usedSample || DATASETS.some((name) => meta[name].source === 'sample'),
      emptyDatasets: empty
    };
  }

  ED.data = { DATASETS, loadAll };
})(window.EnergyDashboard);
