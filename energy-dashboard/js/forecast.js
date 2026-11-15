/* ==========================================================
   Energy dashboard — Section 2: Forecast Performance
   ========================================================== */
window.EnergyDashboard = window.EnergyDashboard || {};

(function (ED) {
  'use strict';

  const { COLORS, draw } = ED.charts;
  const { num, isNum, mean, mwh, signedMwh, pct, weightedMean } = ED.fmt;

  function setKpi(id, value, note) {
    const valueNode = document.querySelector(`#${id} .kpi__value`);
    const noteNode = document.querySelector(`#${id} .kpi__note`);

    if (valueNode) valueNode.textContent = value;
    if (noteNode && note !== undefined) noteNode.textContent = note;
  }

  /* Daily Gold metrics recombined by observation count, not a flat average
     of daily figures, so a sparse day does not carry equal weight. */
  function renderKpis(performance) {
    const mape = weightedMean(performance, 'mape_pct', 'observation_count');
    const mae = weightedMean(performance, 'mae_mwh', 'observation_count');
    const bias = weightedMean(performance, 'forecast_bias_mwh', 'observation_count');

    /* RMSE recombines through the mean of squared error, not the mean of RMSEs. */
    const squared = performance
      .filter((row) => isNum(row.rmse_mwh) && isNum(row.observation_count))
      .map((row) => ({
        value: Math.pow(Number(row.rmse_mwh), 2),
        observation_count: Number(row.observation_count)
      }));
    const rmse = squared.length
      ? Math.sqrt(weightedMean(squared, 'value', 'observation_count'))
      : null;

    const days = performance.length;

    setKpi('kpi-mape', pct(mape), `${days} day${days === 1 ? '' : 's'} of forecasts`);
    setKpi('kpi-mae', mwh(mae));
    setKpi('kpi-rmse', mwh(rmse));
    setKpi(
      'kpi-bias',
      signedMwh(bias),
      bias === null
        ? ''
        : bias > 0
          ? 'Actual demand tended to exceed the forecast'
          : bias < 0
            ? 'Actual demand tended to fall below the forecast'
            : 'No net bias'
    );
  }

  function renderActualVsForecast(hourly) {
    if (!hourly.length) {
      draw('chart-actual-forecast', []);
      return;
    }

    const periods = hourly.map((row) => row.period);

    draw('chart-actual-forecast', [
      {
        x: periods,
        y: hourly.map((row) => num(row.demand_mwh)),
        name: 'Actual demand',
        type: 'scatter',
        mode: 'lines',
        line: { color: COLORS.brand, width: 2 },
        hovertemplate: 'Actual %{y:,.0f} MWh<extra></extra>'
      },
      {
        x: periods,
        y: hourly.map((row) => num(row.forecast_demand_mwh)),
        name: 'Day-ahead forecast',
        type: 'scatter',
        mode: 'lines',
        line: { color: COLORS.accent, width: 2, dash: 'dot' },
        hovertemplate: 'Forecast %{y:,.0f} MWh<extra></extra>'
      }
    ], {
      showlegend: true,
      yaxis: { gridcolor: COLORS.grid, zeroline: false, title: { text: 'MWh', font: { size: 11 } } },
      xaxis: { gridcolor: COLORS.grid, zeroline: false, tickformat: '%b %-d' }
    });
  }

  /* Mean absolute error per hour of day: when in the day forecasts slip. */
  function errorByHour(hourly) {
    const buckets = Array.from({ length: 24 }, () => []);

    hourly.forEach((row) => {
      const actual = num(row.demand_mwh);
      const forecast = num(row.forecast_demand_mwh);

      if (actual === null || forecast === null) return;

      const hour = new Date(row.period).getUTCHours();
      if (!Number.isNaN(hour)) buckets[hour].push(Math.abs(actual - forecast));
    });

    return buckets.map((values) => (values.length ? mean(values) : null));
  }

  function renderErrorByHour(hourly) {
    const values = errorByHour(hourly);

    if (!values.some((value) => value !== null)) {
      draw('chart-error-hour', []);
      return;
    }

    draw('chart-error-hour', [
      {
        x: values.map((_, hour) => hour),
        y: values,
        type: 'bar',
        marker: { color: COLORS.brand, opacity: 0.85 },
        hovertemplate: '%{x}:00 UTC · %{y:,.0f} MWh average error<extra></extra>'
      }
    ], {
      hovermode: 'closest',
      xaxis: {
        gridcolor: COLORS.grid,
        zeroline: false,
        title: { text: 'Hour of day (UTC)', font: { size: 11 } },
        dtick: 3
      },
      yaxis: {
        gridcolor: COLORS.grid,
        zeroline: false,
        title: { text: 'Mean absolute error (MWh)', font: { size: 11 } }
      }
    });
  }

  function renderAccuracyByRegion(performance, selected) {
    const ranked = ED.regional.rank(
      performance,
      (rows) => weightedMean(rows, 'mape_pct', 'observation_count'),
      true
    );

    ED.regional.horizontalBars('chart-region-accuracy', ranked, selected, {
      hoverSuffix: '%',
      textFormatter: (value) => value.toFixed(2) + '%',
      axisTitle: 'MAPE (%) — lower is more accurate'
    });
  }

  function render(context) {
    const { data, state } = context;

    const performance = ED.filters.selection(data.forecast_performance, 'date');
    const hourly = ED.filters.selection(data.demand_hourly, 'period');
    const allPerformance = ED.filters.inRange(data.forecast_performance, 'date');

    renderKpis(performance);
    const windowLabel = document.getElementById('forecast-window');
    if (windowLabel) windowLabel.textContent = ED.fmt.coverage(performance, 'date');

    renderActualVsForecast(hourly);
    renderErrorByHour(hourly);
    renderAccuracyByRegion(allPerformance, state.respondent);
  }

  ED.forecast = { render, errorByHour };
})(window.EnergyDashboard);
