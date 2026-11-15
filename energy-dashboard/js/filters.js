/* ==========================================================
   Energy dashboard — filter state and row filtering
   Everything is filtered client-side from the single load.
   ========================================================== */
window.EnergyDashboard = window.EnergyDashboard || {};

(function (ED) {
  'use strict';

  const RANGES = [
    { id: '7', label: '7 days', days: 7 },
    { id: '30', label: '30 days', days: 30 },
    { id: '90', label: '90 days', days: 90 },
    { id: '365', label: '1 year', days: 365 },
    { id: 'all', label: 'All', days: null }
  ];

  const DEFAULT_RANGE = '30';

  const state = {
    respondent: null,
    range: DEFAULT_RANGE,
    latest: null   // newest timestamp in the data; ranges are relative to it
  };

  /* Regions, ordered by average demand so the default pick is the biggest. */
  function regions(data) {
    const names = {};
    const totals = {};

    (data.regional_summary || []).forEach((row) => {
      names[row.respondent] = row.respondent_name || row.respondent;
    });

    (data.demand_daily || []).forEach((row) => {
      const value = ED.fmt.num(row.avg_demand_mwh);
      if (value === null) return;

      totals[row.respondent] = totals[row.respondent] || { sum: 0, n: 0 };
      totals[row.respondent].sum += value;
      totals[row.respondent].n += 1;
      names[row.respondent] = names[row.respondent] || row.respondent_name || row.respondent;
    });

    return Object.keys(names)
      .map((code) => ({
        respondent: code,
        respondent_name: names[code],
        avg_demand_mwh: totals[code] ? totals[code].sum / totals[code].n : null
      }))
      .sort((a, b) => (b.avg_demand_mwh || 0) - (a.avg_demand_mwh || 0));
  }

  /* The newest timestamp present, so "last 30 days" means 30 days of data
     rather than 30 days from today (exports are not always current). */
  function latestTimestamp(data) {
    let latest = null;

    const consider = (value) => {
      if (!value) return;
      const time = new Date(value).getTime();
      if (!Number.isNaN(time) && (latest === null || time > latest)) latest = time;
    };

    (data.demand_hourly || []).forEach((row) => consider(row.period));
    (data.grid_balance || []).forEach((row) => consider(row.period));
    (data.demand_daily || []).forEach((row) => consider(row.date));

    return latest;
  }

  function rangeById(id) {
    return RANGES.find((range) => range.id === id) || RANGES[1];
  }

  function cutoff() {
    const range = rangeById(state.range);

    if (!range.days || state.latest === null) return null;

    return state.latest - range.days * 24 * 60 * 60 * 1000;
  }

  /* Filter rows on a date/timestamp field against the active range. */
  function inRange(rows, field) {
    const floor = cutoff();

    if (floor === null) return rows.slice();

    return rows.filter((row) => {
      const time = new Date(row[field]).getTime();
      return !Number.isNaN(time) && time >= floor;
    });
  }

  function forRegion(rows, code) {
    const respondent = code || state.respondent;
    return rows.filter((row) => row.respondent === respondent);
  }

  /* Region + range in one step: the combination every section needs. */
  function selection(rows, field, code) {
    return inRange(forRegion(rows, code), field);
  }

  function rangeLabel() {
    const range = rangeById(state.range);
    return range.days ? `Last ${range.label}` : 'All available data';
  }

  /* Shareable deep links: ?ba=DEMO-W&range=7 */
  function readUrl(available) {
    const params = new URLSearchParams(window.location.search);
    const ba = params.get('ba');
    const range = params.get('range');

    if (ba && available.some((region) => region.respondent === ba)) {
      state.respondent = ba;
    }

    if (range && RANGES.some((option) => option.id === range)) {
      state.range = range;
    }
  }

  function writeUrl() {
    const params = new URLSearchParams(window.location.search);
    params.set('ba', state.respondent);
    params.set('range', state.range);

    const query = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
    window.history.replaceState(null, '', query);
  }

  function init(data) {
    const available = regions(data);

    state.latest = latestTimestamp(data);
    state.respondent = available.length ? available[0].respondent : null;

    readUrl(available);

    return available;
  }

  ED.filters = {
    RANGES,
    state,
    init,
    regions,
    inRange,
    forRegion,
    selection,
    rangeLabel,
    rangeById,
    writeUrl
  };
})(window.EnergyDashboard);
