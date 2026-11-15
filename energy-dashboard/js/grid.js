/* ==========================================================
   Energy dashboard — Section 3: Grid Balance
   Neutral language throughout: the difference between
   generation and demand is reported, never interpreted as
   surplus/deficit or import/export.
   ========================================================== */
window.EnergyDashboard = window.EnergyDashboard || {};

(function (ED) {
  'use strict';

  const { COLORS, draw } = ED.charts;
  const { num, mwh, signedMwh, mean } = ED.fmt;

  function setKpi(id, value, note) {
    const valueNode = document.querySelector(`#${id} .kpi__value`);
    const noteNode = document.querySelector(`#${id} .kpi__note`);

    if (valueNode) valueNode.textContent = value;
    if (noteNode && note !== undefined) noteNode.textContent = note;
  }

  function renderKpis(rows) {
    const demand = rows.map((row) => num(row.demand_mwh));
    const generation = rows.map((row) => num(row.net_generation_mwh));
    const interchange = rows.map((row) => num(row.total_interchange_mwh));
    const difference = rows.map((row) => num(row.generation_minus_demand_mwh));

    const missing = generation.filter((value) => value === null).length;

    setKpi('kpi-grid-demand', mwh(mean(demand)), 'Mean hourly demand');
    setKpi(
      'kpi-grid-generation',
      mwh(mean(generation)),
      missing ? `${missing} hour${missing === 1 ? '' : 's'} not published` : 'Mean hourly net generation'
    );
    setKpi('kpi-grid-interchange', signedMwh(mean(interchange)), 'Mean hourly total interchange');
    setKpi('kpi-grid-difference', signedMwh(mean(difference)), 'Mean net generation minus demand');
  }

  function renderBalance(rows, showInterchange) {
    if (!rows.length) {
      draw('chart-grid-balance', []);
      return;
    }

    const periods = rows.map((row) => row.period);

    const traces = [
      {
        x: periods,
        y: rows.map((row) => num(row.demand_mwh)),
        name: 'Demand',
        type: 'scatter',
        mode: 'lines',
        line: { color: COLORS.brand, width: 2 },
        hovertemplate: 'Demand %{y:,.0f} MWh<extra></extra>'
      },
      {
        x: periods,
        y: rows.map((row) => num(row.net_generation_mwh)),
        name: 'Net generation',
        type: 'scatter',
        mode: 'lines',
        line: { color: COLORS.highlight, width: 2 },
        connectgaps: false,
        hovertemplate: 'Net generation %{y:,.0f} MWh<extra></extra>'
      }
    ];

    if (showInterchange) {
      traces.push({
        x: periods,
        y: rows.map((row) => num(row.total_interchange_mwh)),
        name: 'Total interchange',
        type: 'scatter',
        mode: 'lines',
        line: { color: COLORS.muted, width: 1.6 },
        connectgaps: false,
        yaxis: 'y2',
        hovertemplate: 'Interchange %{y:,.0f} MWh<extra></extra>'
      });
    }

    const layout = {
      showlegend: true,
      yaxis: { gridcolor: COLORS.grid, zeroline: false, title: { text: 'MWh', font: { size: 11 } } },
      xaxis: { gridcolor: COLORS.grid, zeroline: false, tickformat: '%b %-d' },
      margin: { l: 62, r: showInterchange ? 62 : 18, t: 14, b: 44 }
    };

    if (showInterchange) {
      layout.yaxis2 = {
        overlaying: 'y',
        side: 'right',
        gridcolor: 'rgba(0,0,0,0)',
        zeroline: false,
        title: { text: 'Interchange (MWh)', font: { size: 11 } }
      };
    }

    draw('chart-grid-balance', traces, layout);
  }

  function renderDifference(rows) {
    if (!rows.length) {
      draw('chart-grid-difference', []);
      return;
    }

    draw('chart-grid-difference', [
      {
        x: rows.map((row) => row.period),
        y: rows.map((row) => num(row.generation_minus_demand_mwh)),
        name: 'Generation minus demand',
        type: 'scatter',
        mode: 'lines',
        line: { color: COLORS.brand, width: 1.8 },
        connectgaps: false,
        hovertemplate: '%{y:,.0f} MWh<extra></extra>'
      }
    ], {
      yaxis: {
        gridcolor: COLORS.grid,
        zeroline: true,
        zerolinecolor: COLORS.zero,
        zerolinewidth: 1.5,
        title: { text: 'Net generation − demand (MWh)', font: { size: 11 } }
      },
      xaxis: { gridcolor: COLORS.grid, zeroline: false, tickformat: '%b %-d' }
    });
  }

  function renderInterchange(rows) {
    if (!rows.length) {
      draw('chart-grid-interchange', []);
      return;
    }

    draw('chart-grid-interchange', [
      {
        x: rows.map((row) => row.period),
        y: rows.map((row) => num(row.total_interchange_mwh)),
        name: 'Total interchange',
        type: 'scatter',
        mode: 'lines',
        line: { color: COLORS.accent, width: 1.8 },
        connectgaps: false,
        hovertemplate: '%{y:,.0f} MWh<extra></extra>'
      }
    ], {
      yaxis: {
        gridcolor: COLORS.grid,
        zeroline: true,
        zerolinecolor: COLORS.zero,
        zerolinewidth: 1.5,
        title: { text: 'Total interchange (MWh)', font: { size: 11 } }
      },
      xaxis: { gridcolor: COLORS.grid, zeroline: false, tickformat: '%b %-d' }
    });
  }

  function render(context) {
    const rows = ED.filters.selection(context.data.grid_balance, 'period');

    renderKpis(rows);
    const windowLabel = document.getElementById('grid-window');
    if (windowLabel) windowLabel.textContent = ED.fmt.coverage(rows, 'period');

    renderBalance(rows, context.showInterchange);
    renderDifference(rows);
    renderInterchange(rows);
  }

  ED.grid = { render };
})(window.EnergyDashboard);
