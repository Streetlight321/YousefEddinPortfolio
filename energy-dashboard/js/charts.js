/* ==========================================================
   Energy dashboard — Plotly theme, formatters, small helpers
   ========================================================== */
window.EnergyDashboard = window.EnergyDashboard || {};

(function (ED) {
  'use strict';

  /* Site tokens, so charts inherit the portfolio palette. */
  const COLORS = {
    brand: '#6c63ff',
    accent: '#ff7ac0',
    highlight: '#5ed0bd',
    text: '#232336',
    muted: '#676788',
    grid: 'rgba(103, 103, 136, 0.16)',
    zero: 'rgba(35, 35, 54, 0.45)'
  };

  const FONT = {
    family: "'Poppins', 'Inter', system-ui, sans-serif",
    size: 12,
    color: COLORS.muted
  };

  const CONFIG = {
    responsive: true,
    displaylogo: false,
    modeBarButtonsToRemove: [
      'select2d', 'lasso2d', 'autoScale2d', 'toggleSpikelines',
      'hoverCompareCartesian', 'zoom2d', 'pan2d'
    ],
    toImageButtonOptions: { format: 'png', scale: 2 }
  };

  function baseLayout(overrides) {
    const layout = {
      font: FONT,
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      margin: { l: 62, r: 18, t: 14, b: 44 },
      hovermode: 'x unified',
      hoverlabel: {
        bgcolor: '#ffffff',
        bordercolor: COLORS.grid,
        font: { family: FONT.family, size: 12, color: COLORS.text }
      },
      xaxis: {
        gridcolor: COLORS.grid,
        zeroline: false,
        linecolor: COLORS.grid,
        automargin: true
      },
      yaxis: {
        gridcolor: COLORS.grid,
        zeroline: false,
        linecolor: COLORS.grid,
        automargin: true
      },
      legend: {
        orientation: 'h',
        y: -0.18,
        x: 0,
        font: { family: FONT.family, size: 12, color: COLORS.muted }
      },
      showlegend: false
    };

    const merged = Object.assign(layout, overrides || {});

    // Plotly walks every axis-shaped key, so an explicit `undefined` (from a
    // conditional override) throws rather than being ignored.
    Object.keys(merged).forEach((key) => {
      if (merged[key] === undefined) delete merged[key];
    });

    return merged;
  }

  /* One draw helper so every chart gets the same theme and config. */
  function draw(id, traces, layoutOverrides) {
    const node = document.getElementById(id);

    if (!node || typeof Plotly === 'undefined') return null;

    if (!traces.length) {
      node.innerHTML =
        '<p class="chart-empty">No data for the current selection.</p>';
      return null;
    }

    Plotly.react(node, traces, baseLayout(layoutOverrides), CONFIG);

    return node;
  }

  /* ---------- formatting ---------- */

  function compact(value) {
    if (value === null || value === undefined || Number.isNaN(value)) return '—';

    const abs = Math.abs(value);

    if (abs >= 1e6) return (value / 1e6).toFixed(1) + 'M';
    if (abs >= 1e4) return (value / 1e3).toFixed(1) + 'k';
    if (abs >= 1e3) return (value / 1e3).toFixed(2) + 'k';
    if (abs >= 10) return value.toFixed(0);

    return value.toFixed(1);
  }

  const mwh = (value) => (value === null || value === undefined || Number.isNaN(value))
    ? '—'
    : compact(value) + ' MWh';

  const signedMwh = (value) => {
    if (value === null || value === undefined || Number.isNaN(value)) return '—';
    return (value > 0 ? '+' : value < 0 ? '−' : '') + compact(Math.abs(value)) + ' MWh';
  };

  const pct = (value, digits) => (value === null || value === undefined || Number.isNaN(value))
    ? '—'
    : value.toFixed(digits === undefined ? 2 : digits) + '%';

  /* "Jan 4 – Jan 11, 2019" for whatever rows a section actually has, so two
     sections drawing on different exports never look contradictory. */
  function coverage(rows, field) {
    const times = rows
      .map((row) => new Date(row[field]).getTime())
      .filter((time) => !Number.isNaN(time));

    if (!times.length) return 'no observations';

    const opts = { month: 'short', day: 'numeric', timeZone: 'UTC' };
    const first = new Date(Math.min.apply(null, times));
    const last = new Date(Math.max.apply(null, times));
    const year = last.toLocaleDateString('en-US', { year: 'numeric', timeZone: 'UTC' });

    const start = first.toLocaleDateString('en-US', opts);
    const end = last.toLocaleDateString('en-US', opts);

    return start === end ? `${start}, ${year}` : `${start} – ${end}, ${year}`;
  }

  const hourLabel = (hour) => {
    const suffix = hour < 12 ? 'AM' : 'PM';
    const display = hour % 12 === 0 ? 12 : hour % 12;
    return `${display}:00 ${suffix} UTC`;
  };

  const isNum = (value) =>
    value !== null && value !== undefined && value !== '' && !Number.isNaN(Number(value));

  const num = (value) => (isNum(value) ? Number(value) : null);

  /* Mean of the numeric entries only; null when there are none. */
  function mean(values) {
    const usable = values.filter(isNum).map(Number);
    if (!usable.length) return null;
    return usable.reduce((a, b) => a + b, 0) / usable.length;
  }

  /* Weighted mean, used to recombine daily forecast metrics. */
  function weightedMean(rows, valueKey, weightKey) {
    let weighted = 0;
    let weight = 0;

    rows.forEach((row) => {
      const value = num(row[valueKey]);
      const rowWeight = num(row[weightKey]);

      if (value === null || !rowWeight) return;

      weighted += value * rowWeight;
      weight += rowWeight;
    });

    return weight ? weighted / weight : null;
  }

  ED.charts = { COLORS, FONT, CONFIG, baseLayout, draw };
  ED.fmt = { compact, mwh, signedMwh, pct, hourLabel, coverage, isNum, num, mean, weightedMean };
})(window.EnergyDashboard);
