/* ==========================================================
   Energy dashboard — Section 4: Regional Comparison
   Also owns the shared horizontal-bar helper the other
   sections reuse for their ranking charts.
   ========================================================== */
window.EnergyDashboard = window.EnergyDashboard || {};

(function (ED) {
  'use strict';

  const { COLORS, draw } = ED.charts;
  const { num, mean, compact, weightedMean } = ED.fmt;

  const LIMIT = 10;

  /* One ranking chart. `rows` are ordered worst-to-best for Plotly, which
     draws the first category at the bottom. The selected region is tinted
     and also flagged in its hover text, so colour is never the only cue. */
  function horizontalBars(id, rows, selected, options) {
    const opts = options || {};

    if (!rows.length) {
      draw(id, []);
      return;
    }

    const colors = rows.map((row) =>
      row.respondent === selected ? COLORS.accent : COLORS.brand
    );

    const labels = rows.map((row) => row.respondent);
    const text = rows.map((row) =>
      (opts.textFormatter || compact)(row.value)
    );
    const hover = rows.map((row) => {
      const name = row.name || row.respondent;
      const mark = row.respondent === selected ? ' · selected' : '';
      return `${name}${mark}`;
    });

    draw(id, [
      {
        type: 'bar',
        orientation: 'h',
        x: rows.map((row) => row.value),
        y: labels,
        marker: { color: colors, line: { width: 0 } },
        text: text,
        textposition: 'auto',
        insidetextfont: { color: '#ffffff', size: 11 },
        outsidetextfont: { color: COLORS.muted, size: 11 },
        customdata: hover,
        hovertemplate: `%{customdata}<br>%{x:,.2f}${opts.hoverSuffix || ''}<extra></extra>`
      }
    ], {
      hovermode: 'closest',
      margin: { l: 74, r: 26, t: 8, b: 34 },
      xaxis: Object.assign(
        { gridcolor: COLORS.grid, zeroline: false },
        opts.axisTitle ? { title: { text: opts.axisTitle, font: { size: 11 } } } : {}
      ),
      yaxis: {
        gridcolor: 'rgba(0,0,0,0)',
        zeroline: false,
        automargin: true,
        tickfont: { size: 11 }
      }
    });
  }

  /* Collapse per-region rows into one ranked value each. */
  function rank(rows, reducer, ascending) {
    const groups = {};

    rows.forEach((row) => {
      const code = row.respondent;
      groups[code] = groups[code] || { name: row.respondent_name || code, rows: [] };
      groups[code].rows.push(row);
    });

    return Object.keys(groups)
      .map((code) => ({
        respondent: code,
        name: groups[code].name,
        value: reducer(groups[code].rows)
      }))
      .filter((row) => row.value !== null && !Number.isNaN(row.value))
      .sort((a, b) => (ascending ? a.value - b.value : b.value - a.value))
      .slice(0, LIMIT)
      .reverse();
  }

  function render(context) {
    const { data, state } = context;

    const daily = ED.filters.inRange(data.demand_daily, 'date');
    const performance = ED.filters.inRange(data.forecast_performance, 'date');

    horizontalBars(
      'chart-region-avg',
      rank(daily, (rows) => mean(rows.map((row) => num(row.avg_demand_mwh))), false),
      state.respondent,
      { hoverSuffix: ' MWh', textFormatter: compact, axisTitle: 'Average demand (MWh)' }
    );

    horizontalBars(
      'chart-region-peak',
      rank(daily, (rows) => {
        const peaks = rows.map((row) => num(row.peak_demand_mwh)).filter((v) => v !== null);
        return peaks.length ? Math.max.apply(null, peaks) : null;
      }, false),
      state.respondent,
      { hoverSuffix: ' MWh', textFormatter: compact, axisTitle: 'Peak demand (MWh)' }
    );

    /* Ascending: the lowest MAPE is the most accurate, drawn at the top. */
    horizontalBars(
      'chart-region-mape',
      rank(
        performance,
        (rows) => weightedMean(rows, 'mape_pct', 'observation_count'),
        true
      ),
      state.respondent,
      { hoverSuffix: '%', textFormatter: (v) => v.toFixed(2) + '%', axisTitle: 'MAPE (%) — lower is more accurate' }
    );

    horizontalBars(
      'chart-region-error',
      rank(
        performance,
        (rows) => weightedMean(rows, 'mae_mwh', 'observation_count'),
        false
      ),
      state.respondent,
      { hoverSuffix: ' MWh', textFormatter: compact, axisTitle: 'Mean absolute error (MWh)' }
    );
  }

  ED.regional = { render, horizontalBars, rank };
})(window.EnergyDashboard);
