# Dashboard data

The dashboard reads five static JSON files. It looks in this directory first
and falls back to `sample/` when a file is missing or unreadable, so a real
export replaces the sample simply by landing here — no code change.

```text
energy-dashboard/data/
    <dataset>.json      real export (git-ignored by nothing; commit if you want it live)
    sample/<dataset>.json   synthetic fallback, committed
```

Nothing here is secret: these are aggregates from the Gold layer. The browser
never talks to Supabase, so no key is ever shipped to the client.

## Envelope

Every file has the same shape. A bare array is also accepted.

```json
{
  "meta": {
    "dataset": "demand_daily",
    "source": "gold_export",
    "generated_at": "2026-08-29T12:00:00Z",
    "row_count": 42
  },
  "rows": [ ... ]
}
```

`meta.source` drives the "sample data" banner: set it to anything other than
`"sample"` and the banner disappears.

## Datasets

### `regional_summary.json` — one row per balancing authority
| field | type | notes |
|---|---|---|
| `respondent` | string | region code, the join key everywhere |
| `respondent_name` | string | display name |
| `latest_period` | ISO timestamp | newest hour for this region |
| `latest_demand_mwh` | number \| null | value **at** `latest_period` |
| `latest_forecast_demand_mwh` | number \| null | |
| `latest_net_generation_mwh` | number \| null | |
| `latest_total_interchange_mwh` | number \| null | |
| `recent_forecast_mape_pct` | number \| null | |
| `recent_forecast_bias_mwh` | number \| null | signed |

Source: `gold_regional_summary`.

### `demand_daily.json` — one row per date + region
`date` (YYYY-MM-DD), `respondent`, `respondent_name`, `avg_demand_mwh`,
`peak_demand_mwh`, `min_demand_mwh`, `demand_stddev_mwh`, `observation_count`.

Source: `gold_demand_daily`. Powers the demand time series, the KPI cards and
the regional demand rankings.

### `demand_hourly.json` — one row per hour + region
`period` (ISO timestamp), `respondent`, `demand_mwh`, `forecast_demand_mwh`.

Source: `silver_demand`. Powers the 24-hour load profile, actual-vs-forecast
and the hourly error chart. This is the largest file; see *Size* below.

### `forecast_performance.json` — one row per date + region
`date`, `respondent`, `respondent_name`, `mae_mwh`, `rmse_mwh`, `mape_pct`,
`forecast_bias_mwh`, `max_abs_error_mwh`, `observation_count`.

Source: `gold_forecast_performance_daily`. `observation_count` is used as the
weight when daily metrics are recombined into a single KPI.

### `grid_balance.json` — one row per hour + region
`period`, `respondent`, `demand_mwh`, `net_generation_mwh`,
`total_interchange_mwh`, `generation_minus_demand_mwh`.

Source: `gold_grid_balance_hourly`. Nulls must stay null — the dashboard draws
gaps for hours the EIA never published and would otherwise plot them as zero.

## Producing a real export

From the pipeline repo (`energy_demand`):

```bash
uv run scripts/export_dashboard_json.py \
    --out ../YousefEddinPortfolio/energy-dashboard/data \
    --days 90
```

Reload the page: the sample banner disappears once `meta.source` is not
`"sample"`.

## Size

`demand_hourly.json` and `grid_balance.json` grow at roughly 250 KB per region
per 90 days. Keep the export to a rolling window (`--days`) rather than all
history. If those files ever get uncomfortable, split them per region
(`demand_hourly.<respondent>.json`) and load the selected one on demand —
`js/data.js` is the only file that would change.

## Regenerating the sample

```bash
cd sample && python3 generate_sample_data.py
```

The sample is deliberately synthetic: fictional `DEMO-*` region codes and
invented numbers, so it can never be mistaken for verified EIA values.
