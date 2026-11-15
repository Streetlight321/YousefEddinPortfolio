/* ==========================================================
   Energy dashboard — Section 1: Demand Overview
   ========================================================== */
window.EnergyDashboard = window.EnergyDashboard || {};

(function (ED) {
  'use strict';

  const { COLORS, draw } = ED.charts;
  const { num, isNum, mean, mwh, compact, hourLabel } = ED.fmt;

  function setKpi(id, value, note) {
    const valueNode = document.querySelector(`#${id} .kpi__value`);
    const noteNode = document.querySelector(`#${id} .kpi__note`);

    if (valueNode) valueNode.textContent = value;
    if (noteNode && note !== undefined) noteNode.textContent = note;
  }

  /* Average demand for each hour of the day, in UTC (EIA periods are UTC). */
  function loadProfile(rows) {
    const buckets = Array.from({ length: 24 }, () => []);

    rows.forEach((row) => {
      const value = num(row.demand_mwh);
      if (value === null) return;

      const hour = new Date(row.period).getUTCHours();
      if (!Number.isNaN(hour)) buckets[hour].push(value);
    });

    return buckets.map((values) => (values.length ? mean(values) : null));
  }

  function renderKpis(hourly) {
    const values = hourly.map((row) => num(row.demand_mwh)).filter(isNum);
    const profile = loadProfile(hourly);

    const average = values.length ? mean(values) : null;
    const peak = values.length ? Math.max.apply(null, values) : null;

    const latestRow = hourly.length ? hourly[hourly.length - 1] : null;
    const latest = latestRow ? num(latestRow.demand_mwh) : null;

    let peakHour = null;
    let peakHourValue = -Infinity;

    profile.forEach((value, hour) => {
      if (value !== null && value > peakHourValue) {
        peakHourValue = value;
        peakHour = hour;
      }
    });

    setKpi('kpi-avg-demand', mwh(average), `${values.length} hourly observations`);
    setKpi('kpi-peak-demand', mwh(peak));
    setKpi(
      'kpi-latest-demand',
      mwh(latest),
      latestRow
        ? new Date(latestRow.period).toLocaleString('en-US', {
            month: 'short', day: 'numeric', hour: 'numeric', timeZone: 'UTC'
          }) + ' UTC'
        : 'No observation'
    );
    setKpi(
      'kpi-peak-hour',
      peakHour === null ? '—' : hourLabel(peakHour),
      peakHour === null ? '' : `Averages ${mwh(peakHourValue)}`
    );
  }

  /* Daily average with the day's min–max band behind it. */
  function renderTimeSeries(daily) {
    if (!daily.length) {
      draw('chart-demand-time', []);
      return;
    }

    const dates = daily.map((row) => row.date);
    const traces = [
      {
        x: dates,
        y: daily.map((row) => num(row.peak_demand_mwh)),
        name: 'Daily peak',
        type: 'scatter',
        mode: 'lines',
        showlegend: false,
        line: { width: 0, color: COLORS.brand },
        hovertemplate: 'Peak %{y:,.0f} MWh<extra></extra>'
      },
      {
        x: dates,
        y: daily.map((row) => num(row.min_demand_mwh)),
        name: 'Daily min–max range',
        type: 'scatter',
        mode: 'lines',
        fill: 'tonexty',
        fillcolor: 'rgba(108, 99, 255, 0.12)',
        line: { width: 0, color: COLORS.brand },
        hovertemplate: 'Minimum %{y:,.0f} MWh<extra></extra>'
      },
      {
        x: dates,
        y: daily.map((row) => num(row.avg_demand_mwh)),
        name: 'Daily average',
        type: 'scatter',
        mode: 'lines',
        line: { color: COLORS.brand, width: 2.4, shape: 'spline', smoothing: 0.4 },
        hovertemplate: 'Average %{y:,.0f} MWh<extra></extra>'
      }
    ];

    draw('chart-demand-time', traces, {
      showlegend: true,
      yaxis: { gridcolor: COLORS.grid, zeroline: false, title: { text: 'MWh', font: { size: 11 } } },
      xaxis: { gridcolor: COLORS.grid, zeroline: false, tickformat: '%b %-d' }
    });
  }

  function renderProfile(hourly) {
    const profile = loadProfile(hourly);
    const hours = profile.map((_, hour) => hour);

    if (!profile.some((value) => value !== null)) {
      draw('chart-load-profile', []);
      return;
    }

    draw('chart-load-profile', [
      {
        x: hours,
        y: profile,
        type: 'scatter',
        mode: 'lines+markers',
        line: { color: COLORS.highlight, width: 2.6, shape: 'spline', smoothing: 0.5 },
        marker: { size: 5, color: COLORS.highlight },
        hovertemplate: '%{x}:00 UTC · %{y:,.0f} MWh<extra></extra>'
      }
    ], {
      xaxis: {
        gridcolor: COLORS.grid,
        zeroline: false,
        title: { text: 'Hour of day (UTC)', font: { size: 11 } },
        dtick: 3,
        range: [-0.5, 23.5]
      },
      yaxis: { gridcolor: COLORS.grid, zeroline: false, title: { text: 'Average MWh', font: { size: 11 } } }
    });
  }

  /* Top 10 regions, average or peak, with the selected region highlighted. */
  function renderTopRegions(daily, metric, selected) {
    const totals = {};

    daily.forEach((row) => {
      const code = row.respondent;
      const avg = num(row.avg_demand_mwh);
      const peak = num(row.peak_demand_mwh);

      totals[code] = totals[code] || {
        name: row.respondent_name || code, values: [], peak: null
      };

      if (avg !== null) totals[code].values.push(avg);
      if (peak !== null) {
        totals[code].peak = totals[code].peak === null ? peak : Math.max(totals[code].peak, peak);
      }
    });

    const ranked = Object.keys(totals)
      .map((code) => ({
        respondent: code,
        name: totals[code].name,
        value: metric === 'peak' ? totals[code].peak : mean(totals[code].values)
      }))
      .filter((row) => row.value !== null)
      .sort((a, b) => b.value - a.value)
      .slice(0, 10)
      .reverse();

    ED.regional.horizontalBars('chart-top-regions', ranked, selected, {
      hoverSuffix: ' MWh',
      textFormatter: (value) => compact(value)
    });
  }

  function render(context) {
    const { data, state } = context;

    const hourly = ED.filters.selection(data.demand_hourly, 'period');
    const daily = ED.filters.selection(data.demand_daily, 'date');
    const allDaily = ED.filters.inRange(data.demand_daily, 'date');

    renderKpis(hourly);
    const windowLabel = document.getElementById('demand-window');
    if (windowLabel) windowLabel.textContent = ED.fmt.coverage(hourly, 'period');

    renderTimeSeries(daily);
    renderProfile(hourly);
    renderTopRegions(allDaily, context.topRegionMetric, state.respondent);
  }

  ED.demand = { render, loadProfile, renderTopRegions };
})(window.EnergyDashboard);
